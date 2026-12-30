import { setDefaultCACertificates } from "node:tls";
// Disconnected Linux drill only. The controller owns ephemeral fixture credentials.
import { strict as assert } from "node:assert";
import { spawn, execFileSync } from "node:child_process";
import { chownSync, mkdtempSync, readFileSync, writeFileSync, copyFileSync } from "node:fs";
import { once } from "node:events";
import { randomBytes, X509Certificate } from "node:crypto";
import { get } from "node:https";
import { setTimeout as wait } from "node:timers/promises";
import { chromium } from "playwright-core";
import { issueFixtures } from "./certificates.mjs";

const origin = "https://127.0.0.1:8443";
const work = process.cwd();
const env = {
  PATH: process.env.PATH,
  HOME: "/tmp",
  JARVIS_PROFILE: "private",
  JARVIS_DATABASE: "jarvis_linux_test",
  APP_BASE_URL: origin,
  NODE_ENV: "production",
  NEXT_TELEMETRY_DISABLED: "1",
};
const secrets = JSON.parse(readFileSync(0, "utf8"));
const ca = mkdtempSync("/tmp/pki-"),
  dir = mkdtempSync("/tmp/service-");
process.chdir(ca);
issueFixtures();
process.chdir(work);
const file = (name) => readFileSync(ca + "/" + name);
setDefaultCACertificates([file("device-ca.crt").toString()]);
const fingerprint = (id) =>
  new X509Certificate(file(id + ".crt")).fingerprint256.replaceAll(":", "").toLowerCase();
const configs = {
  JARVIS_DATA_KEY: secrets.data,
  JARVIS_CONNECTOR_KEY: secrets.connector,
  "devices.json": JSON.stringify({
    [fingerprint("enrolled")]: "peer_demo",
    [fingerprint("other")]: "peer_demo",
  }),
};
for (const name of ["tls.key", "tls.crt", "device-ca.crt"])
  copyFileSync(ca + "/" + name, dir + "/" + name);
for (const [name, value] of Object.entries(configs))
  writeFileSync(dir + "/" + name, value, { mode: 0o400 });
for (const name of ["tls.key", "tls.crt", "device-ca.crt", ...Object.keys(configs)])
  chownSync(dir + "/" + name, 1, 1);
chownSync(dir, 1, 1);
function probe(id) {
  return new Promise((resolve, reject) => {
    get(
      origin + "/workspace",
      {
        agent: false,
        ca: file("device-ca.crt"),
        ...(id ? { cert: file(id + ".crt"), key: file(id + ".key") } : {}),
      },
      (res) => {
        res.resume();
        resolve(res.statusCode);
      },
    ).on("error", reject);
  });
}
let stage = "boot",
  server,
  browser;
async function start() {
  server = spawn(process.execPath, ["infra/start.mjs"], {
    uid: 1,
    gid: 1,
    env: { ...env, CREDENTIALS_DIRECTORY: dir },
    stdio: ["ignore", "ignore", "pipe"],
  });
  server.stderr.on("data", (chunk) => {
    const reason = chunk
      .toString()
      .match(
        /MODULE_NOT_FOUND|ERR_[A-Z_]+|security\.[a-z_]+|EACCES|ENOENT|TypeError|ReferenceError|SyntaxError|PrismaClient\w+/,
      );
    if (reason) console.error("server", reason[0]);
  });
  for (let i = 0; i < 400; i++) {
    if (server.exitCode !== null) throw Error();
    try {
      const status = await probe("other");
      assert.equal(status, 200);
      return;
    } catch (error) {
      if (error.code !== "ECONNREFUSED") throw error;
      await wait(300);
    }
  }
  throw Error();
}
async function stop() {
  if (server && server.exitCode === null && server.signalCode === null) {
    const done = once(server, "exit");
    server.kill("SIGTERM");
    await Promise.race([done, wait(3000)]);
    if (server.exitCode === null && server.signalCode === null) server.kill("SIGKILL");
  }
}
async function run() {
  await start();
  stage = "exclusive private listener";
  execFileSync(process.execPath, ["infra/smoke.mjs"], {
    uid: 1,
    gid: 1,
    env: { ...env, CREDENTIALS_DIRECTORY: dir },
    stdio: "ignore",
  });
  execFileSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `
    import assert from "node:assert/strict";
    import {acquireWebLock} from "./infra/web-lock.mjs";
    await assert.rejects(acquireWebLock(process.env.JARVIS_DATABASE,()=>process.exit(2)),/already active/);
  `,
    ],
    { uid: 1, gid: 1, env, stdio: "ignore" },
  );
  await assert.rejects(probe());
  stage = "chromium";
  const executablePath = execFileSync(
    "sh",
    ["-c", "find /ms-playwright -name chrome -type f | head -1"],
    { encoding: "utf8" },
  ).trim();
  browser = await chromium.launch({
    executablePath,
    env: { PATH: env.PATH, HOME: "/tmp" },
    args: ["--disable-dev-shm-usage"],
  });
  async function context(id) {
    return browser.newContext({
      clientCertificates: [{ origin, cert: file(id + ".crt"), key: file(id + ".key") }],
    });
  }
  const client = await context("enrolled");
  const page = await client.newPage();
  page.setDefaultTimeout(25000);
  stage = "TLS workspace";
  await page.goto(origin + "/workspace", { waitUntil: "domcontentloaded" });
  const login = async (password, expected) => {
    await page.getByLabel("Local username").fill("peer_demo");
    await page.getByLabel("App password").fill(password);
    const response = page.waitForResponse(
      (r) =>
        r.url().endsWith("/api/private") &&
        r.request().method() === "POST" &&
        r.request().postDataJSON().op === "login",
    );
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    const status = (await response).status();
    if (status !== expected) throw Error("HTTP " + status);
  };
  stage = "incorrect password";
  await login(randomBytes(32).toString("hex"), 401);
  stage = "password plus certificate";
  await login(secrets.password, 200);
  const signout = page.getByRole("button", { name: "Sign out" });
  await page.getByLabel("Account menu", { exact: true }).waitFor();
  const cookies = await client.cookies();
  const session = cookies.find((x) => x.name === "__Host-jarvis");
  assert(session?.secure && session.httpOnly && session.sameSite === "Strict");
  const read = (p) =>
    p.evaluate(
      async () =>
        (
          await fetch("/api/private", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ op: "read" }),
          })
        ).status,
    );
  stage = "certificate binding";
  const other = await context("other");
  await other.addCookies(cookies);
  const second = await other.newPage();
  await second.goto(origin + "/workspace", { waitUntil: "domcontentloaded" });
  assert.equal(await read(second), 401);
  assert.equal(await read(page), 200);
  stage = "offline recovery";
  const password = randomBytes(32).toString("hex");
  execFileSync(process.execPath, ["/check/peer.cjs", "recover"], {
    uid: 999,
    gid: 999,
    env,
    input: JSON.stringify({ ...secrets, password }),
    stdio: ["pipe", "ignore", "ignore"],
  });
  stage = "revoked session after offline recovery";
  assert.equal(await read(page), 401);
  await page.reload();
  stage = "reject former password";
  await login(secrets.password, 401);
  stage = "new password";
  await login(password, 200);
  await page.getByLabel("Account menu", { exact: true }).waitFor();
  stage = "restart session invalidation";
  await stop();
  await start();
  assert.equal(await read(page), 401);
  await page.reload();
  await login(password, 200);
  await page.getByLabel("Account menu", { exact: true }).waitFor();
  const revoked = await client.cookies();
  stage = "logout";
  await page.getByLabel("Account menu", { exact: true }).click();
  await signout.click();
  await page.getByLabel("Local username").waitFor();
  await client.addCookies(revoked);
  assert.equal(await read(page), 401);
  stage = "certificate removal";
  await stop();
  writeFileSync(dir + "/devices.json", JSON.stringify({ [fingerprint("other")]: "peer_demo" }));
  await start();
  assert.equal(await probe("enrolled"), 403);
  console.log(
    "Linux Chromium private TLS, MFA, bound session, recovery, replay denial, logout and certificate revocation passed",
  );
}
try {
  await run();
} catch (e) {
  console.error(
    "Private browser failed",
    stage,
    e.name,
    e.name === "AssertionError" && Number.isInteger(e.actual) && e.actual >= 100 && e.actual <= 599
      ? "HTTP " + e.actual
      : (e.message.match(/^HTTP \d{3}$|net::ERR_[A-Z_]+/)?.[0] ?? ""),
  );
  process.exitCode = 1;
} finally {
  await browser?.close();
  await stop();
}
