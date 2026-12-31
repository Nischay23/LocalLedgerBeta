import { request } from "node:https";

export const origin = "https://localhost:8443";
// A real navigation proves Edge trusts the pinned server. The signed-out
// preview needs no scripts, fonts, data requests or speculative downloads.
export function allowedDesktopRequest(url, type, probing) {
  const target = new URL(url);
  return (
    target.origin === origin && (!probing || (type === "document" && target.href === origin + "/"))
  );
}
const name = "__Host-jarvis";

// Edge must independently trust the same leaf seen on the pinned local connection.
export function matchesLocalServer(state, expected) {
  const peer = state?.certificateSecurityState;
  return (
    state?.securityState === "secure" &&
    typeof expected === "string" &&
    expected.length > 0 &&
    Array.isArray(peer?.certificate) &&
    peer.certificate[0] === expected &&
    !peer.certificateNetworkError
  );
}

// Persist only two display choices, even if a page sends extra properties.
export function appearance(value) {
  return {
    theme: value?.theme === "light" ? "light" : "dark",
    rail: value?.rail === "compact" ? "compact" : "full",
  };
}

export function sessionCookie(headers) {
  if (!Array.isArray(headers) || headers.length !== 1) throw Error();
  const [pair, ...attributes] = headers[0].split(/;\s*/);
  const flags = attributes.map((a) => a.toLowerCase());
  const value = /^__Host-jarvis=([a-f0-9]{64})$/.exec(pair)?.[1];
  if (
    !value ||
    !["secure", "httponly", "samesite=strict", "path=/", "max-age=1800"].every((flag) =>
      flags.includes(flag),
    ) ||
    flags.some((flag) => flag.startsWith("domain="))
  )
    throw Error();
  // A fresh, host-only browser session. Server expiry and device binding still apply.
  return { name, value, url: origin + "/", secure: true, httpOnly: true, sameSite: "Strict" };
}

// Only the launcher sees the generated password. No proxy, redirects or configurable host.
export function desktopRequest({ pfx, passphrase, ca }, password, cookie) {
  const login = password !== undefined;
  if (login === !!cookie || (login && !/^[a-f0-9]{64}$/.test(password))) throw Error();
  // Prime the private API and check database isolation before submitting a password.
  const send = (preflight) =>
    new Promise((resolve, reject) => {
      const req = request(
        {
          hostname: "127.0.0.1",
          port: 8443,
          servername: "localhost",
          agent: false,
          minVersion: "TLSv1.3",
          rejectUnauthorized: true,
          ca,
          pfx,
          passphrase,
          path: "/api/private",
          method: preflight ? "HEAD" : "POST",
          headers: {
            host: "localhost:8443",
            origin,
            "content-type": "application/json",
            ...(cookie ? { cookie: name + "=" + cookie.value } : {}),
          },
        },
        (res) => {
          res.on("error", reject);
          res.resume();
          if (!res.socket.authorized) return reject(Error());
          if (preflight) {
            if (res.headers["set-cookie"]) return reject(Error());
            return resolve(res.statusCode);
          }
          if (res.statusCode !== 200) return reject(Error());
          try {
            resolve(login ? sessionCookie(res.headers["set-cookie"]) : undefined);
          } catch {
            reject(Error());
          }
        },
      );
      req
        .on("error", reject)
        .setTimeout(10000, () => req.destroy(Object.assign(Error(), { code: "ETIMEDOUT" })));
      if (preflight) {
        req.end();
        return;
      }
      req.end(
        JSON.stringify(login ? { op: "login", username: "owner", password } : { op: "logout" }),
      );
    });
  return login ? afterReadiness(send) : send(false);
}

export async function afterReadiness(send) {
  const status = await send(true);
  const ready = status === 503 ? await send(true) : status;
  // The previous pinned release exposes only POST and answers HEAD with 405.
  if (ready !== 204 && ready !== 405) throw Error("Private app unavailable");
  return send(false);
}
