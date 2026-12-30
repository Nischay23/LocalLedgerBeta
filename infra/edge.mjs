import { createServer } from "node:https";
import { createHash, randomBytes, constants } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

export function edge(handler) {
  const load = (name) =>
    readFileSync(join(process.env.JARVIS_TLS_DIRECTORY ?? process.env.CREDENTIALS_DIRECTORY, name));
  const users = JSON.parse(load("devices.json").toString("utf8"));
  if (
    !users ||
    Array.isArray(users) ||
    !Object.keys(users).length ||
    new Set(Object.values(users)).size !== 1 ||
    Object.entries(users).some(
      ([fp, user]) =>
        !(
          /^[a-f0-9]{64}$/.test(fp) &&
          typeof user === "string" &&
          /^[a-z][a-z0-9_]{2,31}$/.test(user)
        ),
    )
  )
    throw Error("Device registry");
  const origin = new URL(process.env.APP_BASE_URL);
  const tail = process.env.JARVIS_TAIL_HOST;
  if (
    tail !== undefined &&
    (origin.origin !== "https://localhost:8443" ||
      !/^[a-z0-9][a-z0-9-]{0,62}\.[a-z0-9][a-z0-9-]{0,62}\.ts\.net$/.test(tail))
  )
    throw Error("Invalid tailnet host");
  if (
    origin.origin !== process.env.APP_BASE_URL ||
    origin.protocol !== "https:" ||
    !["127.0.0.1", "localhost"].includes(origin.hostname) ||
    process.env.JARVIS_PROFILE !== "private"
  )
    throw Error("Invalid private profile");
  const proof = randomBytes(32).toString("hex");
  process.env.JARVIS_EDGE_PROOF = proof;
  const windows = new Map();
  const server = createServer(
    {
      key: load("tls.key"),
      cert: load("tls.crt"),
      ca: load("device-ca.crt"),
      minVersion: "TLSv1.3",
      requestCert: true,
      rejectUnauthorized: true,
      secureOptions: constants.SSL_OP_NO_TICKET,
      maxHeaderSize: 8192,
      headersTimeout: 8000,
      requestTimeout: 20000,
      keepAliveTimeout: 5000,
      handshakeTimeout: 8000,
    },
    async (req, res) => {
      const fp = createHash("sha256")
        .update(req.socket.getPeerCertificate()?.raw ?? Buffer.alloc(0))
        .digest("hex");
      const user = users[fp];
      const deny = (status) => {
        res.writeHead(status, { "Cache-Control": "no-store", Connection: "close" });
        res.end();
      };
      if (
        !req.socket.authorized ||
        !user ||
        (req.headers.host !== origin.host && (!tail || req.headers.host !== tail + ":8443")) ||
        !req.url.startsWith("/") ||
        req.url.startsWith("//")
      )
        return deny(403);
      if (
        !["GET", "HEAD", "POST"].includes(req.method) ||
        (req.method === "POST" && req.url !== "/api/private")
      )
        return deny(405);
      const now = Date.now();
      const rate = windows.get(fp) ?? { until: 0, count: 0 };
      if (rate.until <= now) {
        rate.until = now + 60000;
        rate.count = 0;
      }
      windows.set(fp, rate);
      if (++rate.count > 240) {
        console.warn("security.rate_limited");
        return deny(429);
      }
      // Keep in sync with statementRequestLimit. The app also counts streamed bytes by operation.
      const requestLimit =
        req.headers["x-jarvis-import"] === "1" ? 4 * Math.ceil(1048576 / 3) + 65536 : 98304;
      if (Number(req.headers["content-length"]) > requestLimit || req.headers["content-encoding"])
        return deny(413);
      for (const k of Object.keys(req.headers))
        if (
          (k.startsWith("x-jarvis-") && k !== "x-jarvis-import") ||
          k.startsWith("x-forwarded-") ||
          k === "forwarded" ||
          k.startsWith("x-middleware-")
        )
          delete req.headers[k];
      req.headers["x-jarvis-edge"] = proof;
      req.headers["x-jarvis-device"] = fp;
      if (req.socket.getPeerCertificate().subject?.CN === "phone")
        req.headers["x-jarvis-phone"] = "1";
      req.headers["x-jarvis-identity"] = user;
      res.setHeader("Strict-Transport-Security", "max-age=31536000");
      res.setHeader(
        "Content-Security-Policy",
        "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; form-action 'self'; base-uri 'none'; object-src 'none'",
      );
      res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
      res.once("finish", () => {
        if (req.method === "POST" || res.statusCode >= 400)
          console.info(
            JSON.stringify({ event: "private.request", status: res.statusCode, at: Date.now() }),
          );
      });
      try {
        await handler(req, res);
      } catch {
        console.error("security.handler_failed");
        if (!res.headersSent) deny(503);
        else res.destroy();
      }
    },
  );
  server.maxConnections = 128;
  server.maxRequestsPerSocket = 100;
  server.on("tlsClientError", () => console.warn("security.tls_rejected"));
  return server;
}
