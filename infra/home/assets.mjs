import { createHash } from "node:crypto";
import { readdirSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { connect } from "node:net";
import { join } from "node:path";
import { brotliCompressSync, constants } from "node:zlib";

const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
export function precompress(root) {
  const chunks = join(root, "static", "chunks");
  const dir = join(root, "private-br");
  mkdirSync(dir);
  const manifest = {};
  for (const file of readdirSync(chunks, { withFileTypes: true })) {
    if (!file.isFile() || !/^[\w.-]+\.(js|css)$/.test(file.name)) continue;
    const source = readFileSync(join(chunks, file.name));
    if (source.length < 1024 || source.length > 4 * 1024 * 1024) continue;
    const bytes = brotliCompressSync(source, { params: { [constants.BROTLI_PARAM_QUALITY]: 6 } });
    const id = hash(bytes);
    writeFileSync(join(dir, id), bytes);
    manifest["/_next/static/chunks/" + file.name] = { id, size: bytes.length };
  }
  writeFileSync(join(dir, "manifest.json"), JSON.stringify(manifest));
}

// One bounded RESP2 bulk read or SET acknowledgement. Only build hashes and
// compressed JS/CSS bytes cross this socket. Cache failures fall back to disk.
function redis(socket, args, size) {
  return new Promise((resolve) => {
    const client = connect(socket);
    const head = Buffer.from("$" + size + "\r\n");
    const capacity = size + head.length + 2;
    const parts = [];
    let length = 0;
    function finish(result) {
      client.destroy();
      resolve(result);
    }
    const timer = setTimeout(() => finish(null), 120);
    client.once("close", () => {
      clearTimeout(timer);
      resolve(null);
    });
    client.once("error", () => finish(null));
    client.once("connect", () => {
      client.write(
        Buffer.concat([
          Buffer.from("*" + args.length + "\r\n"),
          ...args.flatMap((arg) => [
            Buffer.from("$" + arg.length + "\r\n"),
            Buffer.from(arg),
            Buffer.from("\r\n"),
          ]),
        ]),
      );
    });
    client.on("data", (part) => {
      length += part.length;
      if (length > capacity) return finish(null);
      parts.push(part);
      if (length < 5) return;
      const response = Buffer.concat(parts);
      if (!size || response.subarray(0, 5).toString() === "$-1\r\n" || response[0] !== 36)
        return finish(null);
      if (length === capacity)
        finish(
          response.subarray(0, head.length).equals(head)
            ? response.subarray(head.length, -2)
            : null,
        );
    });
  });
}

export function withAssets(next, socket, root = ".next") {
  const dir = join(root, "private-br");
  const manifest = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8"));
  return async (req, res) => {
    const entry = Object.hasOwn(manifest, req.url) && manifest[req.url];
    if (!entry || req.method !== "GET" || req.headers.range) return next(req, res);
    res.setHeader("Vary", "Accept-Encoding");
    const preference = req.headers["accept-encoding"]
      ?.split(",")
      .find((s) => /^\s*br\s*(?:;|$)/i.test(s));
    if (
      !preference ||
      !/^\s*br\s*(?:;\s*q\s*=\s*(?:1(?:\.0{0,3})?|0\.\d{1,3}))?\s*$/i.test(preference) ||
      /;\s*q\s*=\s*0\.0+\s*$/i.test(preference)
    )
      return next(req, res);
    const key = "br:" + entry.id;
    let bytes = await redis(socket, ["GET", key], entry.size).catch(() => null);
    // Never serve executable content on the authority of the cache.
    const hit = !!bytes && hash(bytes) === entry.id;
    if (!hit) {
      bytes = await readFile(join(dir, entry.id)).catch(() => null);
      if (!bytes || hash(bytes) !== entry.id) return next(req, res);
      void redis(socket, ["SET", key, bytes, "EX", "86400"], 0).catch(() => {});
    }
    res.writeHead(200, {
      "Content-Encoding": "br",
      "Content-Length": bytes.length,
      "Content-Type": req.url.endsWith(".css")
        ? "text/css; charset=utf-8"
        : "text/javascript; charset=utf-8",
      "Cache-Control": "private, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      "X-Frame-Options": "DENY",
      "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
      "X-Asset-Cache": hit ? "hit" : "miss",
    });
    res.end(bytes);
  };
}
