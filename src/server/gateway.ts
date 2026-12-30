import { privateMode } from "./private";
import { z } from "zod";
import { setTimeout as delay } from "node:timers/promises";
import { lenses, questions, type Lens } from "@/modules/jarvis/research";
import type { Reply } from "@/modules/jarvis/respond";
import { readCompletion } from "./provider-stream";
import { createConnection } from "node:net";
import { once } from "node:events";

export const modes = z.enum(["offline", "local", "ollama", "cloud"]);
type Mode = z.infer<typeof modes>;
function config(mode: Mode) {
  if (privateMode() || mode === "offline" || mode === "cloud") return;
  const prefix = "JARVIS_" + mode.toUpperCase() + "_";
  const endpoint = process.env[prefix + "URL"],
    model = process.env[prefix + "MODEL"],
    token = process.env[prefix + "KEY"];
  if (!endpoint || !model || !/^[-\w.:/]{1,120}$/.test(model)) return;
  try {
    const url = new URL(endpoint);
    if (url.search || url.hash || url.username || url.password) return;
    if (url.protocol !== "http:" || url.hostname !== "127.0.0.1") return;
    return { url, model, token };
  } catch {
    return;
  }
}
export function providers() {
  return {
    ollama: !!config("ollama"),
    local: !!config("local"),
    cloud: null,
  };
}

type Options = {
  consent: boolean;
  destination?: string | undefined;
  signal?: AbortSignal | undefined;
  preview?: (lens: Lens) => void;
  generation?: (active: boolean) => void;
  transport?: typeof fetch;
};

// The CPU-only llama.cpp runner can choose two checks in one or two tokens.
// Build this lookup from the current topic. Never interpret model output as a tool name.
function pairChoices(allowed: Lens[]) {
  const choices = allowed.map((lens, i) => ({ id: String.fromCharCode(65 + i), lens }));
  const pairs = new Map<string, Lens[]>();
  for (const a of choices) {
    for (const b of choices) {
      if (a.lens !== b.lens) pairs.set(a.id + b.id, [a.lens, b.lens]);
    }
  }
  return {
    pairs,
    grammar: "root ::= " + Array.from(pairs.keys(), (key) => JSON.stringify(key)).join(" | "),
    menu: choices.map(({ id, lens }) => id + " " + questions[lens]).join("\n"),
  };
}

// One inference slot shared by both loopback protocols. Never cache a user's answer.
let localBusy = false;
export async function gateway(mode: Mode, topic: Reply["topic"], options: Options) {
  if (mode !== "ollama" && mode !== "local") return infer(mode, topic, options);
  if (localBusy) return;
  localBusy = true;
  try {
    return await infer(mode, topic, options);
  } finally {
    localBusy = false;
  }
}
async function infer(mode: Mode, topic: Reply["topic"], options: Options) {
  if (mode === "offline" || !lenses[topic].length) return;
  const provider = config(mode);
  if (!provider) return;
  const allowed = lenses[topic];
  const field = { type: "string", enum: allowed };
  const schema = {
    type: "object",
    properties: { first: field, second: field },
    required: ["first", "second"],
    additionalProperties: false,
  };
  const native = mode === "ollama";
  const compact =
    mode === "local" && process.env.JARVIS_LOCAL_PLAN === "pair" ? pairChoices(allowed) : null;
  if (compact && !compact.pairs.size) return;
  const messages = [
    {
      role: "system",
      content: compact
        ? "Choose two different checks for the topic, most useful first. Return only their two letters."
        : "Plan two distinct complementary checks to explain the topic. Prioritize the strongest explanation, then a useful follow-up. Return only JSON with first and second keys using the listed identifiers.",
    },
    {
      role: "user",
      content:
        topic + "\n" + (compact?.menu ?? allowed.map((k) => k + " = " + questions[k]).join("\n")),
    },
  ];
  const body = JSON.stringify({
    model: provider.model,
    messages,
    stream: true,
    ...(native
      ? {
          format: schema,
          keep_alive: "5m",
          options: { temperature: 0, num_predict: 64, num_ctx: 4096 },
        }
      : compact
        ? { temperature: 0, max_tokens: 4, grammar: compact.grammar }
        : {
            temperature: 0,
            max_tokens: 64,
            response_format: {
              type: "json_schema",
              json_schema: { name: "research", strict: true, schema },
            },
          }),
  });
  const timeout = Number(process.env.JARVIS_TIMEOUT_MS);
  const deadline = AbortSignal.timeout(
    Number.isInteger(timeout) && timeout >= 100 && timeout <= 60000 ? timeout : 20000,
  );
  const signal = options.signal ? AbortSignal.any([options.signal, deadline]) : deadline;
  const control = mode === "local" && process.env.JARVIS_LOCAL_CONTROL;
  if (control) {
    if (
      process.platform !== "win32" ||
      process.env.JARVIS_PROFILE !== "local" ||
      !/^fj-review-[a-f0-9-]{36}$/.test(control) ||
      !provider.token ||
      provider.url.href !== "http://127.0.0.1:18553/v1/chat/completions"
    )
      return;
    const lease = createConnection({ path: "\\\\.\\pipe\\" + control });
    lease.on("error", () => lease.destroy());
    try {
      const ready = await Promise.race([
        once(lease, "data", { signal }),
        once(lease, "close", { signal }),
      ]);
      if (ready[0]?.toString() !== "1") return;
      return await requestPlan();
    } catch {
      return;
    } finally {
      lease.destroy();
    }
  }
  return requestPlan();
  async function requestPlan() {
    const key = z.enum(allowed);
    const plan = z.strictObject({ first: key, second: key });
    for (let attempt = 0; attempt < 2; attempt++) {
      let retry = true;
      try {
        signal.throwIfAborted();
        const res = await (options.transport ?? fetch)(provider!.url, {
          method: "POST",
          redirect: "error",
          cache: "no-store",
          signal,
          headers: {
            "Content-Type": "application/json",
            ...(provider!.token ? { Authorization: "Bearer " + provider!.token } : {}),
          },
          body,
        });
        retry = false;
        if (!res.ok) {
          await res.body?.cancel();
          if (mode !== "cloud" && res.status === 429) return;
          if (![429, 502, 503, 504, 500].includes(res.status) || res.headers.has("retry-after"))
            return;
          retry = true;
          throw Error();
        }
        let shown = false;
        let generating = false;
        try {
          const content = await readCompletion(res, native, (text) => {
            if (!generating) {
              generating = true;
              options.generation?.(true);
            }
            if (compact || shown) return;
            const match = /^\s*\{\s*"first"\s*:\s*"([a-z]+)"\s*,/.exec(text);
            const lens = key.safeParse(match?.[1]);
            if (lens.success) {
              shown = true;
              options.preview?.(lens.data);
            }
          });
          signal.throwIfAborted();
          if (compact) {
            const pair = compact.pairs.get(content);
            if (pair?.[0]) options.preview?.(pair[0]);
            return pair;
          }
          const { first, second } = plan.parse(JSON.parse(content));
          return [...new Set<Lens>([first, second])];
        } finally {
          if (generating) options.generation?.(false);
        }
      } catch {
        if (!retry || signal.aborted || attempt) return;
        await delay(250, undefined, { signal }).catch(() => {});
      }
    }
  }
}
