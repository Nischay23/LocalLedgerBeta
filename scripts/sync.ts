import { setTimeout as sleep } from "node:timers/promises";
import { connect } from "../src/server/db";
import { connectorKey } from "../src/server/crypto";
import { sweep } from "../src/server/scheduler";
import { writeFile } from "node:fs/promises";
import { privateMode } from "../src/server/private";

async function run() {
  const seconds = Number(process.env.JARVIS_POLL_SECONDS ?? 30);
  if (!Number.isInteger(seconds) || seconds < 5 || seconds > 300) throw Error();
  connectorKey();
  const db = connect(process.env.SYNC_DATABASE_URL, "sync");
  const once = process.argv.includes("--once");
  if (privateMode() && !once && seconds > 60)
    throw Error("Private heartbeat requires polling within one minute");
  const stop = new AbortController();
  for (const signal of ["SIGTERM", "SIGINT"]) process.once(signal, () => stop.abort());
  let failures = 0;
  try {
    do {
      try {
        const result = await sweep(db);
        console.log("Synthetic sync", result);
        if (result.failed) throw Error("Invalid encrypted job");
        if (privateMode() && !once)
          await writeFile("/run/jarvis-worker/heartbeat", "ok\n", { mode: 0o600 });
        if (result.paused) console.warn("security.sync_paused");
        failures = 0;
      } catch {
        if (once || failures >= 4) throw Error();
        console.error("Sync unavailable. Retrying.");
        failures = Math.min(failures + 1, 5);
      }
      if (once) break;
      await sleep(Math.min(300, seconds * 2 ** failures) * 1000, undefined, {
        signal: stop.signal,
      }).catch(() => {});
    } while (!stop.signal.aborted);
  } finally {
    await db.$disconnect();
  }
}
run().catch(() => {
  console.error("Check worker role, key, database and interval.");
  process.exitCode = 1;
});
