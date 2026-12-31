import next from "next";
import { acquireWebLock } from "./web-lock.mjs";
import { once } from "node:events";
import { edge } from "./edge.mjs";
import { readFileSync } from "node:fs";
import { join } from "node:path";

async function start() {
  const root = process.env.CREDENTIALS_DIRECTORY;
  const keys = ["JARVIS_DATA_KEY", "JARVIS_CONNECTOR_KEY"].map((n) =>
    readFileSync(join(root, n), "utf8").trim(),
  );
  if (keys[0] === keys[1] || keys.some((k) => !/^[a-f0-9]{64}$/.test(k) || /^(.)\1+$/.test(k)))
    throw Error();
  const hostname = "127.0.0.1";
  const port = Number(new URL(process.env.APP_BASE_URL).port || 443);
  const app = next({ dev: false, hostname, port });
  const handler = app.getRequestHandler();
  const serve = process.env.JARVIS_ASSET_SOCKET
    ? (await import("./../home/assets.mjs")).withAssets(handler, process.env.JARVIS_ASSET_SOCKET)
    : handler;
  const server = edge((req, res) => {
    if (release.ready()) return serve(req, res);
    res.writeHead(503, { "Cache-Control": "no-store", Connection: "close" });
    res.end();
  });
  const release = await acquireWebLock(process.env.JARVIS_DATABASE, (reason) => {
    console.error("security.web_lock_lost", reason);
    process.exit(1);
  });
  try {
    await app.prepare();
    server.listen(port, hostname);
    await once(server, "listening");
    process.once("SIGTERM", () =>
      server.close(async () => {
        try {
          await app.close();
        } finally {
          await release();
        }
      }),
    );
  } catch (error) {
    await release();
    throw error;
  }
}
start().catch(() => {
  console.error("security.start_failed");
  process.exitCode = 1;
});
