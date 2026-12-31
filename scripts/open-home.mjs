// Windows unlocks the local kit. Never put secrets in a URL, a form or browser storage.
import { chromium } from "playwright-core";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { get } from "node:https";
import { channel } from "node:diagnostics_channel";

import {
  allowedDesktopRequest,
  appearance,
  desktopRequest,
  matchesLocalServer,
  origin,
} from "./desktop-session.mjs";

const preview = process.argv[2] === "check";
let browser;
let cookie;
let device;
let stage = "Windows kit";
let failureStatus = 0;
try {
  const credentials = JSON.parse(readFileSync(0, "utf8"));
  const { pin: passphrase } = credentials;
  const desktop = credentials.password !== undefined;
  const direct = desktop && credentials.native === true;
  const openHoldings = process.argv[2] === "holdings";
  if (openHoldings && !direct) throw Error();
  if (!/^[0-9a-f]{64}$/.test(passphrase) || process.env.NODE_TLS_REJECT_UNAUTHORIZED === "0")
    throw Error();
  const pfx = readFileSync(process.env.JARVIS_OWNER_CERT);
  const ca = readFileSync(process.env.NODE_EXTRA_CA_CERTS);
  device = { pfx, passphrase, ca };
  stage = "local HTTPS";
  // Independently preflight the enrolled server, using only the local authority.
  const serverCertificate = await new Promise((resolve, reject) => {
    const req = get(
      {
        hostname: "127.0.0.1",
        port: 8443,
        path: "/",
        servername: "localhost",
        headers: { host: "localhost:8443" },
        pfx,
        passphrase,
        ca,
        agent: false,
        minVersion: "TLSv1.3",
        rejectUnauthorized: true,
      },
      (res) => {
        res.resume();
        if (!res.socket.authorized || res.statusCode !== 200) return reject(Error());
        resolve(res.socket.getPeerCertificate().raw.toString("base64"));
      },
    );
    req.on("error", reject).setTimeout(10000, () => req.destroy(Error()));
  });
  stage = "Edge startup";
  browser = await chromium.launch({
    channel: "msedge",
    headless: preview,
    args: ["--disable-background-networking"],
  });
  const context = await browser.newContext({
    viewport: null,
    ignoreHTTPSErrors: false,
    // Native Edge uses the Windows client certificate directly. Playwright's
    // clientCertificates proxy substitutes a browser-facing TLS certificate.
    ...(direct ? {} : { clientCertificates: [{ origin, pfx, passphrase }] }),
    serviceWorkers: "block",
    acceptDownloads: false,
  });
  let probing = direct;
  await context.route("**/*", (route) => {
    const req = route.request();
    return allowedDesktopRequest(req.url(), req.resourceType(), probing)
      ? route.continue()
      : route.abort();
  });
  const page = await context.newPage();
  if (direct) {
    stage = "native Edge mutual TLS";
    const session = await context.newCDPSession(page);
    await session.send("Security.enable");
    const verified = new Promise((resolve) => {
      session.on("Security.visibleSecurityStateChanged", ({ visibleSecurityState: state }) => {
        if (matchesLocalServer(state, serverCertificate)) resolve(true);
      });
    });
    // No session or private data until Edge and the pinned local preflight agree.
    const probe = await page.goto(origin + "/", { waitUntil: "domcontentloaded", timeout: 15000 });
    if (
      probe?.status() !== 200 ||
      !(await Promise.race([
        verified,
        new Promise((resolve) => setTimeout(() => resolve(false), 3000)),
      ]))
    )
      throw Error();
    await session.detach();
    await page.goto("about:blank");
    probing = false;
    console.log("Edge confirmed a secure direct connection to the pinned local server.");
  }
  if (desktop) {
    stage = "owner session";
    const done = channel("http.client.response.finish");
    const start = channel("http.client.request.start");
    const originTime = performance.now();
    const started = ({ request }) => {
      if (request?.path !== "/api/private") return;
      stage = request.method === "HEAD" ? "checking readiness" : "submitting login";
      if (preview) console.log("Desktop", stage, Math.round(performance.now() - originTime), "ms");
    };
    const report = ({ request, response }) => {
      if (request?.path !== "/api/private") return;
      const check = request.method === "HEAD";
      stage = check ? "readiness" : "login response";
      if (Number.isInteger(response?.statusCode)) {
        failureStatus = response.statusCode >= 400 ? response.statusCode : 0;
        if (preview) console.log("Desktop", stage, response.statusCode);
      }
    };
    done.subscribe(report);
    start.subscribe(started);
    try {
      cookie = await desktopRequest(device, credentials.password);
    } finally {
      done.unsubscribe(report);
      start.unsubscribe(started);
      delete credentials.password;
    }
    stage = "browser session";
    await context.addCookies([cookie]);
    const file = join(dirname(process.env.JARVIS_OWNER_CERT), "..", "appearance.json");
    let preferences = appearance();
    if (!preview) {
      try {
        preferences = appearance(JSON.parse(readFileSync(file, "utf8")));
      } catch {
        // First launch or unreadable display preferences.
      }
      await context.exposeBinding("saveJarvisAppearance", ({ frame, page }, choices) => {
        if (frame !== page.mainFrame() || new URL(frame.url()).origin !== origin) return;
        try {
          writeFileSync(file, JSON.stringify(appearance(choices)), { mode: 0o600 });
        } catch {
          // A read-only profile can still change its appearance for this window.
        }
      });
    }
    await context.addInitScript(
      ({ origin, preferences, preview }) => {
        if (location.origin !== origin || window !== window.top) return;
        // Presentation hint only. No route grants access based on this value.
        window.jarvisDesktop = true;
        for (const [key, value] of Object.entries(preferences)) {
          if (!localStorage.getItem("jarvis-" + key)) localStorage.setItem("jarvis-" + key, value);
        }
        if (preview) return;
        function remember() {
          const { theme, rail } = document.documentElement.dataset;
          void window.saveJarvisAppearance({ theme, rail });
        }
        window.addEventListener("jarvis-theme", remember);
        window.addEventListener("railchange", remember);
      },
      { origin, preferences, preview },
    );
  }
  stage = "local navigation";
  page.on("response", (response) => {
    if (response.url() === origin + "/api/private" && !response.ok()) {
      failureStatus = response.status();
    }
  });
  const result = await page.goto(origin + (desktop ? "/" : "/portfolio"), {
    waitUntil: "domcontentloaded",
  });
  if (result?.status() !== 200) throw Error();
  if (desktop) {
    stage = "Overview";
    await page.locator(".workspace .snapshot").waitFor();
    if (await page.locator('input[type="password"]').count()) throw Error();
    console.log("Private Edge overview ready at " + origin + "/");
    if (openHoldings || (direct && preview)) {
      stage = "BrokerCSV holdings form";
      await page.getByRole("link", { name: "Import holdings", exact: true }).click();
      await page.waitForURL(origin + "/portfolio?import=holdings");
      const form = page.locator(".broker form");
      await form.getByLabel("Holdings CSV", { exact: true }).waitFor();
      if ((await form.locator("select").first().inputValue()) !== "BrokerCSV") throw Error();
      if (openHoldings) {
        await form.getByLabel("Account nickname").focus();
        await page.bringToFront();
      }
      console.log("BrokerCSV holdings form ready. No file selected or submitted.");
    }
    if (preview) {
      // Exercise the same links as the owner. Hard reloads refetch every chunk in routed Edge.
      await page.setViewportSize({ width: 1440, height: 900 });
      const navigate = async (path) => {
        const section = path === "/imports" ? ".toolbar" : ".rail nav";
        await page.locator(section + ' a[href="' + path + '"]').click();
        await page.waitForURL(origin + path);
      };
      stage = "personal setup status";
      await navigate("/settings");
      await page.locator(".workspace-mode").waitFor();
      if (await page.locator("#owner").count()) {
        const activate = page.getByRole("button", { name: "Start personal records", exact: true });
        if (await activate.count()) {
          const acknowledgement = page.locator('#owner input[type="checkbox"]');
          if (!(await acknowledgement.evaluate((box) => box.required && !box.checked)))
            throw Error();
          console.log("Personal setup offered. Acknowledgement is required and unselected.");
        } else {
          console.log("Personal setup unavailable for this workspace. Preserve its records.");
        }
      } else {
        await page.getByText("Personal records · Offline Assistant", { exact: true }).waitFor();
        console.log("Personal mode already active.");
      }
      for (const [route, selector] of [
        ["/portfolio", ".broker"],
        ["/imports", "#imports"],
      ]) {
        stage = route === "/portfolio" ? "Portfolio" : "Imports";
        await navigate(route);
        await page.locator(selector).waitFor();
      }
      stage = "session closure";
      await page.getByLabel("Account menu", { exact: true }).click();
      await page.getByRole("button", { name: "Close workspace", exact: true }).click();
      const closed = page.getByRole("heading", { name: "Workspace closed", exact: true });
      await closed.waitFor();
      // Replaying the original browser cookie must not restore a signed-out session.
      await context.addCookies([cookie]);
      await page.reload();
      await closed.waitFor();
      if (await page.locator('input[type="password"], .workspace').count()) throw Error();
      console.log("Portfolio, statements, close and locked reload passed");
    }
  } else {
    await page.getByRole("button", { name: "Sign in", exact: true }).waitFor();
    console.log("Private Edge sign-in ready at " + origin + "/portfolio");
  }
  if (!preview)
    await new Promise((resolve) => {
      page.once("close", resolve);
      browser.once("disconnected", resolve);
    });
} catch (error) {
  // Never print Playwright traces or server bodies. They can contain private content.
  const reason =
    error?.name === "TimeoutError"
      ? "timeout"
      : ["ECONNRESET", "ECONNREFUSED", "ETIMEDOUT", "EPIPE"].includes(error?.code)
        ? error.code
        : "failed";
  console.error(
    "Local Edge check " +
      reason +
      " at " +
      stage +
      (failureStatus ? " (HTTP " + failureStatus + ")" : ""),
  );
  process.exitCode = 1;
} finally {
  await browser?.close().catch(() => {});
  if (cookie) {
    try {
      await desktopRequest(device, undefined, cookie);
    } catch {
      console.error("Could not confirm session closure. Server expiry still applies.");
      process.exitCode = 1;
    }
  }
}
