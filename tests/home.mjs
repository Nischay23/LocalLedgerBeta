// No secrets on the command line. Probe the OS loopback mapping with real TLS.
import { request, get } from "node:https";
import { brotliDecompressSync } from "node:zlib";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const { pin, phonePin, password, kit, tail, cache } = JSON.parse(readFileSync(0, "utf8"));
function asset(path, encoding) {
  return new Promise((resolve, reject) => {
    const r = get(
      {
        hostname: "127.0.0.1",
        servername: "localhost",
        port: 8443,
        agent: false,
        ca,
        minVersion: "TLSv1.3",
        pfx: readFileSync(kit + "/owner.p12"),
        passphrase: pin,
        path,
        headers: { host: "localhost:8443", "accept-encoding": encoding },
      },
      (res) => {
        const parts = [];
        res.on("data", (part) => parts.push(part));
        res.on("end", () =>
          resolve({ status: res.statusCode, headers: res.headers, bytes: Buffer.concat(parts) }),
        );
        res.on("error", reject);
      },
    );
    r.on("error", reject).setTimeout(10000, () => r.destroy(Error("Timeout")));
  });
}
const ca = readFileSync(kit + "/home.crt");
function call(host, body, cert = true, cookie = "", source = host) {
  return new Promise((resolve, reject) => {
    const r = request(
      {
        hostname: "127.0.0.1",
        port: 8443,
        servername: host,
        agent: false,
        minVersion: "TLSv1.3",
        ca,
        ...(cert
          ? {
              pfx: readFileSync(kit + (host === tail && phonePin ? "/phone.p12" : "/owner.p12")),
              passphrase: host === tail && phonePin ? phonePin : pin,
            }
          : {}),
        path: "/api/private",
        method: "POST",
        headers: {
          host: host + ":8443",
          origin: "https://" + source + ":8443",
          "content-type": "application/json",
          cookie,
        },
      },
      (res) => {
        res.resume();
        resolve({ status: res.statusCode, cookie: res.headers["set-cookie"]?.[0] });
      },
    );
    r.on("error", reject).setTimeout(10000, () => r.destroy(Error("Timeout")));
    r.end(JSON.stringify(body));
  });
}
try {
  await assert.rejects(call("localhost", { op: "logout" }, false));
  if (cache) {
    const shell = await asset("/portfolio", "identity");
    assert.equal(shell.status, 200);
    const css = shell.bytes.toString().match(/\/_next\/static\/chunks\/[\w.-]+\.css/)?.[0];
    assert(css);
    const original = await asset(css, "br;q=0, identity");
    assert.equal(original.status, 200);
    assert(!original.headers["content-encoding"]);
    const first = await asset(css, "br");
    assert.equal(first.headers["content-encoding"], "br");
    assert(first.bytes.length < original.bytes.length);
    assert(brotliDecompressSync(first.bytes).equals(original.bytes));
    await new Promise((resolve) => setTimeout(resolve, 250));
    const again = await asset(css, "gzip, br");
    assert.equal(again.headers["x-asset-cache"], "hit");
    assert(first.bytes.equals(again.bytes));
    console.log(
      "Verified static Brotli, identical decoded CSS and Redis hit",
      original.bytes.length,
      again.bytes.length,
    );
  }
  for (const host of ["localhost", ...(tail ? [tail] : [])]) {
    assert.equal(
      (await call(host, { op: "logout" }, true, "", "unrelated.example.ts.net")).status,
      403,
    );
    const login = await call(host, { op: "login", username: "owner", password });
    assert.equal(login.status, 200);
    for (const attr of ["httponly", "secure", "samesite=strict"])
      assert(login.cookie.toLowerCase().includes(attr));
    assert.equal(
      (await call(host, { op: "logout" }, true, login.cookie.split(";")[0])).status,
      200,
    );
  }
  console.log(
    "Loopback TLS, certificate enforcement, origin, owner login, secure cookie and logout passed",
  );
} catch (e) {
  console.error(
    "Local access test failed",
    e.code ?? "unknown",
    typeof e.actual === "number" ? e.actual : "",
  );
  process.exitCode = 1;
}
