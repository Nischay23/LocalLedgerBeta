// Docker Desktop forwards only Windows loopback. Never terminate TLS at the bridge.
import { createServer, connect } from "node:net";
import { readFileSync, existsSync } from "node:fs";
const identity = existsSync("/run/credentials/remote")
  ? "/run/credentials/remote"
  : "/run/credentials";
process.env.JARVIS_TLS_DIRECTORY = identity;
const tail = readFileSync(identity + "/host", "utf8").trim();
if (tail) process.env.JARVIS_TAIL_HOST = tail;
await import("../infra/start.mjs");
const bridge = createServer((client) => {
  const backend = connect(8443, "127.0.0.1");
  const end = () => {
    client.destroy();
    backend.destroy();
  };
  client.on("error", end).on("close", end);
  backend.on("error", end).on("close", end);
  client.pipe(backend).pipe(client);
});
bridge.maxConnections = 128;
bridge.listen(18443, "0.0.0.0");
bridge.unref();
process.once("SIGTERM", () => bridge.close());
