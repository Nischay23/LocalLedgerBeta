// Synthetic, unpublished Docker stack only. No production kit or caller-provided files.
import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import { setDefaultCACertificates } from "node:tls";
import { chromium } from "playwright-core";
import { desktopRequest, origin } from "../scripts/desktop-session.mjs";

let stage = "isolated client";
let browser;
try {
  assert.equal(process.platform, "linux");
  assert.equal(process.getuid(), 10001);
  const { ca, pfx, pin, password } = JSON.parse(readFileSync(0, "utf8"));
  const device = { ca, pfx: Buffer.from(pfx, "base64"), passphrase: pin };
  setDefaultCACertificates([ca]);
  stage = "device login";
  const cookie = await desktopRequest(device, password);
  stage = "bundled Chromium";
  const installed = globSync("/ms-playwright/chromium-*/chrome-linux*/chrome");
  assert.equal(installed.length, 1);
  browser = await chromium.launch({
    executablePath: installed[0],
    args: ["--disable-dev-shm-usage", "--disable-background-networking"],
  });
  const context = await browser.newContext({
    clientCertificates: [{ origin, pfx: device.pfx, passphrase: pin }],
    acceptDownloads: false,
    serviceWorkers: "block",
  });
  await context.route("**/*", (route) =>
    new URL(route.request().url()).origin === origin ? route.continue() : route.abort(),
  );
  await context.addInitScript(() => {
    window.jarvisDesktop = true;
  });
  const page = await context.newPage();
  let requests = 0,
    limited = false;
  page.on("response", (res) => {
    requests++;
    if (res.status() === 429) limited = true;
    if (res.url() === origin + "/api/private" && !res.ok())
      console.log(stage, "API status", res.status());
  });
  page.setDefaultTimeout(15000);
  const button = (name) => page.getByRole("button", { name, exact: true });
  const visit = async (path) => {
    const section = path === "/imports" ? ".toolbar" : ".rail nav";
    await page.locator(section + ' a[href="' + path + '"]').click();
    await page.waitForURL(origin + path);
    await page.locator(".workspace").waitFor();
  };
  const total = async (amount) => {
    await visit("/");
    assert.equal(
      (await page.locator(".snapshot strong").first().innerText()).replace(/[,\s₹]/g, ""),
      amount,
    );
  };
  stage = "unauthenticated desktop hint";
  await page.goto(origin + "/settings");
  await page.getByText("Workspace closed", { exact: true }).waitFor();
  assert.equal(await page.locator("#owner").count(), 0);
  await context.addCookies([cookie]);
  await page.reload();
  await page.locator("#owner").waitFor();
  stage = "empty private owner activation";
  await total("Unknown");
  stage = "protect setup from a test goal";
  await visit("/goals");
  await page.getByLabel("Target (₹)", { exact: true }).fill("5000");
  await page.getByLabel("Target date").fill("2030-01-01");
  page.once("dialog", async (dialog) => {
    await dialog.dismiss();
  });
  await button("Save goal").click();
  await page.getByText(/Nothing saved/).waitFor();
  await visit("/settings");
  await page.locator("#owner input[type=checkbox]").check();
  await button("Start personal records").click();
  await page.getByText(/Personal records · Offline Assistant/).waitFor();
  await page.reload();
  await page.getByText(/Personal records · Offline Assistant/).waitFor();
  assert.equal(await page.locator("#owner").count(), 0);
  console.log("Owner activation persisted. An unauthenticated desktop could not open settings.");
  stage = "owner controls and terminology";
  for (const path of [
    "/documents",
    "/imports",
    "/accounts",
    "/goals",
    "/transactions",
    "/portfolio",
    "/protection",
    "/plan",
    "/jarvis",
    "/settings",
    "/",
  ]) {
    stage = "owner presentation " + path;
    await visit(path);
    await page.locator(".load-preview").first().waitFor({ state: "detached" });
    assert.doesNotMatch(
      await page.locator("body").innerText(),
      /\b(?:test|synthetic|experimental|demo)\b/i,
      path,
    );
    if (path === "/documents") {
      await page.getByText(/PDF and image uploads are locked/).waitFor();
      assert.equal(await page.locator("input[type=file]").count(), 0);
    }
    if (path === "/imports")
      await page.locator('.rail nav a[href="/imports"][aria-current=page]').waitFor();
  }
  console.log("Owner copy, locked Documents and selected Imports verified.");
  stage = "broker CSV review";
  await page.getByRole("link", { name: "Import holdings", exact: true }).click();
  assert.equal(await page.locator(".broker form select").first().inputValue(), "BrokerCSV");
  await page.getByLabel("Account nickname").fill("Review broker");
  await page.getByLabel("Holdings date").fill("2025-01-31");
  await page.getByLabel("Holdings CSV", { exact: true }).setInputFiles({
    name: "synthetic.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(
      "ISIN,Stock name,Quantity,Closing price,Market value\nINEDEMO00003,Sample,3,10.125,30.38\nINEDEMO00011,Example,2,120,240",
    ),
  });
  await button("Preview holdings").click();
  assert(await button("Confirm holdings").isDisabled());
  await page.getByLabel(/I checked the date/).check();
  await button("Confirm holdings").click();
  await page.getByText(/Portfolio updated/).waitFor();
  stage = "verified holdings total";
  await total("270.38");
  console.log("Two synthetic holdings confirmed at INR 270.38.");
  for (const repeat of [false, true]) {
    stage = repeat ? "duplicate bank review" : "bank statement review";
    await visit("/imports");
    await page.getByLabel("Statement source").selectOption("BANKB");
    await page.getByLabel(/Read issuer layout/).check();
    await page.getByLabel(/Account alias/).fill("DAILY");
    stage = "selecting redacted CSV";
    await page.getByLabel("Redacted statement", { exact: true }).setInputFiles({
      name: "synthetic-bank.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(
        "Txn Date,Particulars,Ref No,Amount,Dr/Cr,Balance\n02-Jan-2025,POS CAFE,AA01,100.25,Dr,899.75",
      ),
    });
    await page.getByLabel("CSV contains transaction rows only").check();
    assert(await button("Preview statement").isDisabled());
    for (const [label, value] of [
      ["Period start", "2025-01-01"],
      ["Period end", "2025-01-31"],
      ["Opening balance", "1000.00"],
      ["Closing balance", "899.75"],
      ["Total debits", "100.25"],
      ["Total credits", "0"],
    ])
      await page.getByLabel(label, { exact: true }).fill(value);
    stage = "preview of owner totals";
    await button("Preview statement").click();
    await page.getByText(/Owner-supplied totals/).waitFor();
    assert(await button("Reconcile reviewed rows").isDisabled());
    await page.getByLabel(/I verified the account/).check();
    stage = "statement reconciliation";
    await button("Reconcile reviewed rows").click();
    await page.locator(".statement-preview").waitFor();
    stage = repeat ? "repeat confirmation" : "first confirmation";
    if (repeat) await page.getByText(/Already imported/).waitFor();
    await button("Confirm import").click();
    await page.getByText(repeat ? /Confirmed · 0 new row/ : /Confirmed · 1 new row/).waitFor();
    stage = "consolidated balance";
    await total("1170.13");
  }
  await page.getByLabel("Account menu", { exact: true }).click();
  await button("Close workspace").click();
  await page.getByText("Workspace closed", { exact: true }).waitFor();
  assert(!limited);
  console.log("Browser responses without rate limit", requests);
  console.log("Bank closing INR 899.75. Combined INR 1170.13 before and after a repeat.");
} catch (error) {
  const reason = String(error?.code ?? error?.name);
  console.error("Check line", error?.stack?.match(/owner-rehearsal\.mjs:(\d+)/)?.[1] ?? "unknown");
  console.error(
    "Owner rehearsal failed at " + stage,
    /^[A-Za-z_]{2,32}$/.test(reason) ? reason : "",
  );
  process.exitCode = 1;
} finally {
  await browser?.close();
}
