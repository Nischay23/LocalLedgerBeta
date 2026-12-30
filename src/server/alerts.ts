import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { request } from "node:http";
import { setTimeout as delay } from "node:timers/promises";
import { z } from "zod";

const incident = z.strictObject({
  id: z.uuid(),
  at: z.int().positive(),
  kind: z.literal("service.failed"),
  service: z.enum([
    "jarvis-health.service",
    "jarvis-web.service",
    "jarvis-worker.service",
    "jarvis-backup.service",
    "jarvis-drill.service",
  ]),
});
function mac(key: Buffer, body: string) {
  if (key.length !== 32 || key.every((b) => b === key[0])) throw Error("Invalid alert key");
  return createHmac("sha256", key).update("jarvis-alert-v1\n").update(body).digest();
}
export function authenticate(body: string, signature: string, key: Buffer, now: number) {
  if (
    body.length > 512 ||
    !/^[a-f0-9]{64}$/.test(signature) ||
    !timingSafeEqual(mac(key, body), Buffer.from(signature, "hex"))
  )
    throw Error("Invalid alert");
  const event = incident.parse(JSON.parse(body));
  if (!Number.isSafeInteger(now) || Math.abs(now - event.at) > 60000) throw Error("Expired alert");
  return event;
}
export function freshHeartbeat(last: number, now: number) {
  return Number.isFinite(last) && last <= now && now - last <= 180000;
}
// Only connect to a local socket. A future external relay must deduplicate by id.
export async function notifyFailure(service: string, key: Buffer, socketPath: string) {
  const body = JSON.stringify(
    incident.parse({ id: randomUUID(), at: Date.now(), kind: "service.failed", service }),
  );
  const signature = mac(key, body).toString("hex");
  for (let i = 0; i < 3; i++) {
    const status = await new Promise<number>((resolve) => {
      const req = request(
        {
          socketPath,
          method: "POST",
          path: "/v1/incidents",
          agent: false,
          signal: AbortSignal.timeout(2500),
          headers: { "Content-Type": "application/json", "X-Assistant-Signature": signature },
        },
        (res) => {
          const result = res.statusCode ?? 0;
          res.destroy();
          resolve(result);
        },
      );
      req.on("error", () => resolve(0));
      req.end(body);
    });
    if (status === 204) return;
    if (status > 0 && status < 500 && status !== 429) break;
    if (i < 2) await delay(250 * 2 ** i);
  }
  throw Error("Local alert was not acknowledged");
}
