import { statementRequestLimit } from "@/modules/imports/templates";
import { privateMode } from "@/server/private";
import { assertIsolation, database } from "@/server/db";
import { phoneCommand, phoneReview, inbox } from "@/server/phone";
import { importCommand, ingestion } from "@/server/imports";
import { policyDocument, reviewPolicy } from "@/server/planning";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  cookieName,
  bind,
  credentials,
  Denied,
  login,
  logout,
  sessionSeconds,
  Throttled,
} from "@/server/auth";
import {
  action,
  Missing,
  workspace,
  prepareChat,
  RevisionConflict,
  ledgerRequest,
  readLedgerPage,
} from "@/server/workspace";

export const runtime = "nodejs";
export async function HEAD(req: NextRequest) {
  const h = req.headers;
  if (
    !privateMode() ||
    !process.env.JARVIS_EDGE_PROOF ||
    h.get("x-jarvis-edge") !== process.env.JARVIS_EDGE_PROOF ||
    !h.get("x-jarvis-identity") ||
    !/^[a-f0-9]{64}$/.test(h.get("x-jarvis-device") ?? "") ||
    h.get("origin") !== process.env.APP_BASE_URL ||
    h.get("host") !== "localhost:8443" ||
    req.nextUrl.search ||
    h.has("cookie")
  )
    return new NextResponse(null, { status: 403 });
  try {
    await database().$transaction(assertIsolation);
    return new NextResponse(null, { status: 204, headers: { "Cache-Control": "no-store" } });
  } catch {
    return new NextResponse(null, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
const command = z.union([
  credentials.extend({ op: z.literal("login") }),
  z.strictObject({ op: z.literal("logout") }),
  action,
  ledgerRequest,
  importCommand,
  policyDocument,
  phoneCommand,
]);

function json(body: unknown, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store", Vary: "Cookie" },
  });
}

async function parse(req: NextRequest) {
  const reader = req.body?.getReader();
  if (!reader) return null;
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > (req.headers.get("x-jarvis-import") === "1" ? statementRequestLimit : 16384)) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
    const parsed = command.safeParse(
      JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks))),
    );
    if (
      size > 16384 &&
      (!parsed.success ||
        (!["preview", "confirm"].includes(parsed.data.op) &&
          !(
            size <= 98304 &&
            parsed.data.op === "planning" &&
            parsed.data.change.type === "broker"
          )))
    )
      return null;
    return parsed;
  } catch {
    return null;
  }
}

export async function POST(req: NextRequest) {
  try {
    const secure = privateMode();
    const tail = process.env.JARVIS_TAIL_HOST;
    const remote =
      secure &&
      process.env.APP_BASE_URL === "https://localhost:8443" &&
      tail &&
      /^[a-z0-9][a-z0-9-]{0,62}\.[a-z0-9][a-z0-9-]{0,62}\.ts\.net$/.test(tail) &&
      req.headers.get("host") === tail + ":8443";
    const origin = remote ? "https://" + tail + ":8443" : process.env.APP_BASE_URL;
    const device = secure ? (req.headers.get("x-jarvis-device") ?? "") : undefined;
    const identity = req.headers.get("x-jarvis-identity");
    if (
      secure &&
      (!origin?.startsWith("https://") ||
        !device ||
        !/^[a-f0-9]{64}$/.test(device) ||
        !identity ||
        !process.env.JARVIS_EDGE_PROOF ||
        req.headers.get("x-jarvis-edge") !== process.env.JARVIS_EDGE_PROOF)
    )
      return json({ error: "Forbidden" }, 403);
    if (
      !origin ||
      (!remote && !/^https?:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?$/.test(origin)) ||
      req.headers.get("origin") !== origin ||
      req.headers.get("host") !== new URL(origin).host ||
      (req.headers.has("sec-fetch-site") && req.headers.get("sec-fetch-site") !== "same-origin")
    )
      return json({ error: "Forbidden" }, 403);
    if (
      req.headers.has("content-encoding") ||
      req.nextUrl.search ||
      req.headers.get("content-type")?.split(";")[0] !== "application/json"
    )
      return json({ error: "Invalid request" }, 400);
    const input = await parse(req);
    if (!input?.success) return json({ error: "Invalid request" }, 400);
    const data = input.data;
    if (
      (req.headers.get("cookie") ?? "")
        .split(";")
        .filter((c) => c.trim().startsWith(cookieName + "=")).length > 1
    )
      return json({ error: "Invalid request" }, 400);
    if (secure && data.op === "login" && identity !== data.username) throw new Denied();
    const factor = device ? device + "/" + identity : undefined;
    const raw = req.cookies.get(cookieName)?.value;
    const current = raw && /^[a-f0-9]{64}$/.test(raw) ? bind(raw, factor) : undefined;
    if (
      data.op === "phoneSend" ||
      data.op === "phoneStart" ||
      data.op === "phoneCheck" ||
      data.op === "phoneCancel"
    ) {
      if (
        !remote ||
        !device ||
        req.headers.get("x-jarvis-phone") !== "1" ||
        (data.op === "phoneSend" && req.headers.has("cookie"))
      )
        throw new Denied();
      return json(await phoneReview(device, current, data));
    }
    if (secure)
      console.info(
        JSON.stringify({ event: "private.operation", operation: data.op, at: Date.now() }),
      );
    if (data.op === "login" || data.op === "logout") {
      const token = data.op === "login" ? await login(data, current, factor) : "";
      if (data.op === "logout") await logout(current);
      if (device && current) inbox.cancel(device, current);
      const response = json({ ok: true });
      response.cookies.set(cookieName, token, {
        path: "/",
        httpOnly: true,
        secure: true,
        sameSite: "strict",
        maxAge: token ? sessionSeconds : 0,
        priority: "high",
      });
      return response;
    }
    if (data.op === "ledgerPage") return json(await readLedgerPage(current, data));
    if (data.op === "policyPreview" || data.op === "policyFile") {
      const result = await reviewPolicy(current, data);
      return result ? json(result) : json({ error: "Policy unavailable" }, 404);
    }
    if (
      data.op === "preview" ||
      data.op === "confirm" ||
      data.op === "forgetOriginal" ||
      data.op === "statementStatus"
    ) {
      const result = await ingestion(current, data);
      return json(result, "error" in result ? 422 : 200);
    }
    if (data.op === "chat" && req.headers.get("accept") === "application/x-ndjson") {
      const finish = await prepareChat(current, data);
      const controller = new AbortController();
      const signal = AbortSignal.any([controller.signal, req.signal]);
      const encoder = new TextEncoder();
      const stream = new ReadableStream({
        async start(output) {
          const send = (frame: unknown) => {
            if (!signal.aborted) output.enqueue(encoder.encode(JSON.stringify(frame) + "\n"));
          };
          try {
            const view = await finish(
              (text) => send({ type: "preview", text }),
              signal,
              req.headers.get("x-jarvis-stream") === "2"
                ? (active) => send({ type: "generation", active })
                : undefined,
            );
            send({ type: "done", view });
          } catch (error) {
            send({
              type: "error",
              status: error instanceof Denied ? 401 : error instanceof Missing ? 404 : 503,
            });
          } finally {
            if (!controller.signal.aborted) output.close();
          }
        },
        cancel() {
          controller.abort();
        },
      });
      return new NextResponse(stream, {
        headers: {
          "Content-Type": "application/x-ndjson",
          "Cache-Control": "private, no-store, no-transform",
          Vary: "Cookie, Accept",
          "X-Accel-Buffering": "no",
        },
      });
    }
    return json(await workspace(current, data));
  } catch (error) {
    if (error instanceof Denied) return json({ error: "Authentication required" }, 401);
    if (error instanceof Throttled) return json({ error: "Please try again later" }, 429);
    if (error instanceof Missing) return json({ error: "Not found" }, 404);
    if (error instanceof RevisionConflict) return json({ error: "Review the latest version" }, 409);
    console.error("security.private_unavailable");
    return json({ error: "Workspace unavailable" }, 503);
  }
}
