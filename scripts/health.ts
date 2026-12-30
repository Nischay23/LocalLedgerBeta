import { issuer } from "../src/server/authority";
import { stat } from "node:fs/promises";
import { freshHeartbeat } from "../src/server/alerts";
import { privateMode } from "../src/server/private";
import { key, connectorKey } from "../src/server/crypto";
import { assertIsolation, database } from "../src/server/db";
async function health() {
  if (
    process.argv.includes("--scheduled") &&
    !freshHeartbeat((await stat("/run/jarvis-worker/heartbeat")).mtimeMs, Date.now())
  )
    throw Error();
  if (privateMode() && connectorKey().equals(key())) throw Error();
  const db = database();
  try {
    await db.$transaction(async (tx) => {
      await assertIsolation(tx);
      await tx.$queryRaw`SELECT set_config('jarvis.authority',${issuer()},true)`;
      const [row] = await tx.$queryRaw<{ ok: boolean }[]>`SELECT public.session_authorized() AS ok`;
      if (!row?.ok) throw Error();
    });
    console.log("Private database ready");
  } finally {
    await db.$disconnect();
  }
}
health().catch(() => {
  console.error("Private database unavailable or isolation disabled");
  process.exitCode = 1;
});
