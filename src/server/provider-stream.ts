import { z } from "zod";

const message = z.object({
  content: z.string().nullish(),
  tool_calls: z.never().optional(),
  function_call: z.never().optional(),
  refusal: z.nullish(z.never()),
});
const completion = z.object({
  error: z.never().optional(),
  choices: z
    .array(
      z.object({
        delta: message.optional(),
        message: message.optional(),
        finish_reason: z.literal("stop").nullish(),
      }),
    )
    .length(1),
});
const ollama = z.object({
  error: z.never().optional(),
  message,
  done: z.boolean(),
  done_reason: z.literal("stop").optional(),
});

// Decode only text. Transport events have no access to the tool registry or UI.
export async function readCompletion(
  response: Response,
  native: boolean,
  onText: (text: string) => void,
) {
  const reader = response.body?.getReader();
  if (!reader) throw Error();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  const json = !native && response.headers.get("content-type")?.includes("application/json");
  let bytes = 0,
    pending = "",
    content = "",
    stopped = false,
    ended = false;
  function line(raw: string) {
    const data = raw.trim();
    if (!data || (!native && data.startsWith(":"))) return;
    if (ended) throw Error();
    if (!native && !json && !data.startsWith("data:")) throw Error();
    const body = native || json ? data : data.slice(5).trim();
    if (!native && !json && body === "[DONE]") {
      if (!stopped) throw Error();
      ended = true;
      return;
    }
    if (stopped) throw Error();
    const frame = JSON.parse(body);
    let part;
    if (native) {
      const item = ollama.parse(frame);
      part = item.message.content;
      ended = item.done;
    } else {
      const item = completion.parse(frame).choices[0]!;
      part = (json ? item.message : item.delta)?.content;
      stopped = item.finish_reason === "stop";
      ended = !!json && stopped;
    }
    if (part) {
      content += part;
      if (content.length > 512) throw Error();
      onText(content);
    }
  }
  try {
    while (!ended) {
      const { value, done } = await reader.read();
      if (done) {
        line(pending + decoder.decode());
        break;
      }
      bytes += value.byteLength;
      if (bytes > 65536) throw Error();
      pending += decoder.decode(value, { stream: true });
      if (!json) {
        const lines = pending.split("\n");
        pending = lines.pop()!;
        for (const row of lines) line(row);
      }
    }
    if (!ended || !content) throw Error();
    return content;
  } finally {
    await reader.cancel().catch(() => {});
  }
}
