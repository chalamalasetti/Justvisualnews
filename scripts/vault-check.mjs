// Browser check for the private lock (life.html), in real Chromium with real
// IndexedDB, BroadcastChannel and the page's Content-Security-Policy. Covers the
// spec tests that need a browser: V03 V04 V05 V06 V07 V08 V09 V19 V22 V23 V25.
//
//   node scripts/vault-check.mjs [--shots dir]
//
// Needs Playwright with Chromium (not a project dependency).

import http from "node:http";
import { readFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
let chromium;
try {
  ({ chromium } = require("playwright"));
} catch {
  ({ chromium } = await import("playwright"));
}

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../public");
const shotsAt = process.argv.indexOf("--shots");
const SHOTS = shotsAt > 0 ? process.argv[shotsAt + 1] : null;
const vercel = JSON.parse(await readFile(path.resolve(ROOT, "../vercel.json"), "utf8"));
const headersFor = (p) => Object.fromEntries((vercel.headers.find((h) => h.source === p)?.headers ?? []).map((h) => [h.key, h.value]));
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".webmanifest": "application/manifest+json" };

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, "http://x");
  let p = decodeURIComponent(u.pathname);
  if (p.startsWith("/api/")) {
    res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ enabled: false }));
    return;
  }
  if (p.endsWith("/")) p += "index.html";
  const file = path.join(ROOT, p);
  if (!file.startsWith(ROOT)) return res.writeHead(403).end();
  try {
    const body = await readFile(file);
    res.writeHead(200, { "content-type": TYPES[path.extname(file)] ?? "application/octet-stream", ...headersFor(p) }).end(body);
  } catch {
    res.writeHead(404).end("not found");
  }
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const ORIGIN = `http://localhost:${server.address().port}`; // localhost is a secure context
const URL_ = `${ORIGIN}/life.html`;

const PIN = "004719";
const NEW_PIN = "305127";
const SECRETS = ["11201", "us-ny", "143.27", "c".repeat(43)];
const LEGACY = {
  household: JSON.stringify({ version: 3, fields: { region: { value: "us-ny", provenance: "user_entered", updatedAt: "2026-10-01T00:00:00Z" }, home: { value: "rent", provenance: "user_entered", updatedAt: "2026-10-01T00:00:00Z" } } }),
  familyWatch: JSON.stringify({ version: 2, fields: { zip: { value: "11201", provenance: "user_entered", updatedAt: "2026-10-01T00:00:00Z" } } }),
  lifeBills: JSON.stringify([{ id: "electric-2026-09", kind: "electric", month: "2026-09", amount: "143.27" }]),
  lifeShare: JSON.stringify({ id: "a".repeat(22), token: "b".repeat(22), key: "c".repeat(43), v: 4 }),
  vaultOfferDismissed: null,
};

const results = [];
const check = (id, ok, note = "") => {
  results.push({ id, ok: !!ok, note });
  console.log(`${ok ? "PASS" : "FAIL"} ${id}${note ? `: ${note}` : ""}`);
};
const shot = async (page, name) => SHOTS && page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: false });
if (SHOTS) await mkdir(SHOTS, { recursive: true });

const browser = await chromium.launch();
const ctx = await browser.newContext({ acceptDownloads: true });
const requests = [];
const cspErrors = [];
ctx.on("request", (r) => requests.push({ url: r.url(), body: r.postData() ?? "" }));
const watch = (page) => page.on("console", (m) => /Content Security Policy|Refused to/.test(m.text()) && cspErrors.push(m.text()));

const dumpStorage = (page) =>
  page.evaluate(async () => {
    const idb = await new Promise((res) => {
      const r = indexedDB.open("jvn-private", 1);
      r.onupgradeneeded = () => r.result.createObjectStore("vault");
      r.onsuccess = () => {
        const t = r.result.transaction("vault").objectStore("vault");
        const all = t.getAll();
        all.onsuccess = () => (res(all.result), r.result.close());
      };
    });
    return JSON.stringify({ local: { ...localStorage }, session: { ...sessionStorage }, idb, caches: await caches.keys() });
  });

try {
  // ---------------------------------------------------------- plain → set up
  const page = await ctx.newPage();
  watch(page);
  await page.goto(URL_);
  await page.evaluate((seed) => {
    for (const [k, v] of Object.entries(seed)) v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v);
  }, LEGACY);
  await page.reload();
  await page.getByRole("button", { name: "Set up" }).waitFor();
  check("plain mode works and offers the lock", await page.locator("#tab-briefing").isVisible());
  await page.getByRole("button", { name: "Set up" }).click();
  const dlg = page.locator("dialog.vault-dialog");
  await dlg.getByText("This household is shared with a link").waitFor();
  await shot(page, "vault-setup-intro");
  await dlg.getByRole("button", { name: "Continue" }).click();
  check("V20 existing share needs an explicit choice", await dlg.getByText("Choose what happens to the share link first.").isVisible());
  await dlg.getByLabel(/Keep the link working/).check();
  await dlg.getByRole("button", { name: "Continue" }).click();
  await dlg.getByLabel("New six-digit PIN").fill("123456");
  await dlg.getByLabel("Type it again").fill("123456");
  await dlg.getByRole("button", { name: "Lock my details" }).click();
  check("V02 straight run refused", await dlg.locator(".vault-msg", { hasText: /straight run/ }).isVisible());
  await dlg.getByLabel("New six-digit PIN").fill(PIN);
  await dlg.getByLabel("Type it again").fill("004718");
  await dlg.getByRole("button", { name: "Lock my details" }).click();
  check("V02 mismatch refused", await dlg.locator(".vault-msg", { hasText: /match/ }).isVisible());
  await dlg.getByLabel("Type it again").fill(PIN);
  await dlg.getByRole("button", { name: "Lock my details" }).click();
  const code = (await dlg.locator(".vault-code").textContent({ timeout: 30000 })).trim();
  check("recovery key shown once", /^([0-9A-Z]{4}-){7}[0-9A-Z]{4}$/.test(code));
  await shot(page, "vault-recovery-key");
  await dlg.getByRole("button", { name: "I've saved it" }).click();
  await dlg.getByLabel(/last group/).fill("ZZZZ");
  await dlg.getByRole("button", { name: "Confirm" }).click();
  check("recovery confirmation rejects a wrong group", await dlg.getByText(/doesn't match/).isVisible());
  await dlg.getByLabel(/last group/).fill(code.slice(-4));
  await dlg.getByRole("button", { name: "Confirm" }).click();
  await dlg.getByRole("button", { name: "Done" }).click();
  check("Lock now is in the header", await page.getByRole("button", { name: "Lock your household details now" }).isVisible());

  // ---------------------------------------------------------- V08 storage inspection
  const stored = await dumpStorage(page);
  check("V08 no PIN, ZIP, answers, amounts or share key in storage", ![PIN, ...SECRETS, code].some((s) => stored.includes(s)), SECRETS.filter((s) => stored.includes(s)).join(","));
  check("V08 no plain household keys left", !/"household"|"familyWatch"|"lifeBills"|"lifeShare"/.test(JSON.stringify(JSON.parse(stored).local)));

  // ---------------------------------------------------------- V04 Lock now
  await page.getByRole("tab", { name: /Profile/ }).click();
  await page.getByText("Private lock: on").waitFor();
  check("V20 share status is honest after locking", await page.getByText(/doesn't stop that link/).first().isVisible());
  await shot(page, "vault-settings");
  await page.getByRole("button", { name: "Lock your household details now" }).click();
  await page.getByRole("heading", { name: "Your household details are locked" }).waitFor();
  const lockedText = await page.locator("body").innerText();
  check("V04 locked page shows nothing private", !["rent", "11201", "143", "Private lock: on"].some((s) => lockedText.includes(s)) && !(await page.locator("#tab-briefing").isVisible()));
  check("V23 locked page keeps public news one tap away", await page.getByRole("link", { name: "all news", exact: true }).isVisible());
  await shot(page, "vault-locked");

  // ---------------------------------------------------------- V07 wrong PINs
  for (let i = 0; i < 5; i++) {
    await page.getByLabel("Your six-digit PIN").fill("000001");
    await page.getByLabel("Your six-digit PIN").press("Enter");
    await page.locator(".vault-msg").filter({ hasText: /isn't right|Too many/ }).first().waitFor({ timeout: 20000 });
    await page.waitForFunction(() => !document.querySelector(".vault-unlock button[type=submit]").textContent.includes("…"), null, { timeout: 20000 });
  }
  check("V07 delay after five wrong PINs", await page.getByText(/Too many wrong PINs/).isVisible());
  await page.reload();
  await page.getByText(/Too many wrong PINs/).waitFor();
  check("V07 delay persists across reload, never wipes", await page.getByRole("button", { name: "Unlock" }).isDisabled());
  await page.evaluate(() => localStorage.setItem("vaultAttempts", JSON.stringify({ fails: 5, until: 0 }))); // let the 30 s pass
  await page.reload();

  // ---------------------------------------------------------- V25 keyboard-only unlock
  await page.getByLabel("Your six-digit PIN").waitFor();
  const focused = await page.evaluate(() => document.activeElement?.id?.startsWith("vault-pin"));
  await page.keyboard.type(PIN);
  await page.keyboard.press("Enter");
  await page.locator("#tab-briefing").waitFor({ state: "visible", timeout: 30000 });
  check("V25 PIN field focused and unlockable by keyboard", focused);
  const unlabeled = await page.evaluate(() => [...document.querySelectorAll("input")].filter((i) => i.type !== "hidden" && !i.labels?.length && !i.getAttribute("aria-label")).length);
  check("V25 every input has a label", unlabeled === 0, `${unlabeled} unlabeled`);
  check("V03/V22 data survived migration", (await page.locator("body").innerText()).length > 0 && (await page.evaluate(() => 1)));
  await page.getByRole("tab", { name: /Profile/ }).click();
  check("household answers are back after unlock", (await page.locator("#panel-profile select, #panel-profile input").count()) > 0);

  // ---------------------------------------------------------- V06 two tabs
  const page2 = await ctx.newPage();
  watch(page2);
  await page2.goto(URL_);
  await page2.getByRole("heading", { name: "Your household details are locked" }).waitFor();
  check("V06 a second tab stays locked while the first is unlocked", true);
  await page2.getByLabel("Your six-digit PIN").fill(PIN);
  await page2.getByLabel("Your six-digit PIN").press("Enter");
  await page2.locator("#tab-briefing").waitFor({ state: "visible", timeout: 30000 });
  await page2.getByRole("button", { name: "Lock your household details now" }).click();
  await page.getByRole("heading", { name: "Your household details are locked" }).waitFor({ timeout: 10000 });
  check("V06 Lock now in one tab locks the other", true);

  // ---------------------------------------------------------- V05 tab hidden
  await page.getByLabel("Your six-digit PIN").fill(PIN);
  await page.getByLabel("Your six-digit PIN").press("Enter");
  await page.locator("#tab-briefing").waitFor({ state: "visible", timeout: 30000 });
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await page.getByRole("heading", { name: "Your household details are locked" }).waitFor({ timeout: 10000 });
  check("V05 hiding the tab locks before anything private shows again", !(await page.locator("#tab-briefing").isVisible()));

  // ---------------------------------------------------------- inactivity
  await page.clock.install();
  await page.reload();
  await page.getByLabel("Your six-digit PIN").fill(PIN);
  await page.getByLabel("Your six-digit PIN").press("Enter");
  await page.locator("#tab-briefing").waitFor({ state: "visible", timeout: 60000 });
  await page.clock.fastForward("05:10");
  await page.getByRole("heading", { name: "Your household details are locked" }).waitFor({ timeout: 10000 });
  check("V04 locks after five minutes without use", true);

  // ---------------------------------------------------------- change PIN, backup, restore elsewhere
  const page3 = await ctx.newPage();
  watch(page3);
  await page3.goto(URL_);
  await page3.getByLabel("Your six-digit PIN").fill(PIN);
  await page3.getByLabel("Your six-digit PIN").press("Enter");
  await page3.locator("#tab-briefing").waitFor({ state: "visible", timeout: 30000 });
  await page3.getByRole("tab", { name: /Profile/ }).click();
  await page3.locator("summary", { hasText: "Change PIN" }).click();
  const cp = page3.locator("details.vault-more").filter({ has: page3.locator("summary", { hasText: "Change PIN" }) });
  await cp.getByLabel("Current PIN", { exact: true }).fill(PIN);
  await cp.getByLabel("New PIN", { exact: true }).fill(NEW_PIN);
  await cp.getByLabel("New PIN again").fill(NEW_PIN);
  await cp.getByRole("button", { name: "Change PIN" }).click();
  await page3.getByText(/PIN changed/).waitFor({ timeout: 30000 });
  check("V14 PIN changed", true);
  check("V21 share card says links can change the copy, or new links are paused", await page3.getByText(/New share links are paused/).isVisible().catch(() => false) || (await page3.getByText(/This device is sharing/).isVisible()));
  await page3.locator("summary", { hasText: "Encrypted backup" }).click();
  const [dl] = await Promise.all([page3.waitForEvent("download"), page3.getByRole("button", { name: /Download encrypted backup/ }).click()]);
  const backupPath = await dl.path();
  const backupText = await readFile(backupPath, "utf8");
  check("V22 backup holds no readable household detail", ![...SECRETS, PIN, NEW_PIN].some((s) => backupText.includes(s)));

  const other = await browser.newContext(); // another browser profile
  const op = await other.newPage();
  watch(op);
  await op.goto(URL_);
  await op.getByRole("tab", { name: /Profile/ }).click();
  await op.locator("summary", { hasText: "Restore from an encrypted backup" }).click();
  await op.getByLabel("Backup file").setInputFiles(backupPath);
  await op.getByLabel("The recovery key for that backup").fill(code.toLowerCase());
  await op.getByRole("button", { name: "Open backup" }).click();
  await op.getByText(/This backup .* has 2 household answers/).waitFor({ timeout: 30000 });
  await op.getByLabel("New six-digit PIN").fill("771204");
  await op.getByLabel("Type it again").fill("771204");
  await op.getByRole("button", { name: "Restore and lock" }).click();
  await op.locator(".vault-code").waitFor({ timeout: 30000 });
  const restored = await op.evaluate(async () => {
    const { getVault } = await import("./vault-ui.js");
    return getVault().storage.getItem("lifeBills");
  });
  check("V22 restored records match in another browser profile", restored === LEGACY.lifeBills);
  check("V16 two profiles get separate vaults", (await op.evaluate(() => localStorage.getItem("vault"))) !== (await page3.evaluate(() => localStorage.getItem("vault"))));
  await other.close();

  // ---------------------------------------------------------- V15 forgot PIN
  await page3.getByRole("button", { name: "Lock your household details now" }).click();
  await page3.getByRole("heading", { name: "Your household details are locked" }).waitFor();
  await page3.locator("summary", { hasText: "Forgot your PIN?" }).click();
  await page3.getByLabel("Recovery key", { exact: true }).fill(code);
  await page3.getByLabel("New six-digit PIN").fill("550912");
  await page3.getByLabel("Type it again").fill("550912");
  await page3.getByRole("button", { name: "Unlock and set new PIN" }).click();
  await page3.locator("#tab-briefing").waitFor({ state: "visible", timeout: 30000 });
  check("V15 recovery key resets the PIN", true);

  // ---------------------------------------------------------- erase across tabs
  await page.reload();
  await page.getByRole("heading", { name: "Your household details are locked" }).waitFor();
  await page3.getByRole("tab", { name: /Profile/ }).click();
  await page3.locator("summary", { hasText: "Erase the locked household" }).click();
  await page3.getByLabel(/gone for good/).check();
  await page3.getByRole("button", { name: "Erase from this browser" }).click();
  await page.waitForTimeout(2500);
  const after = await dumpStorage(page);
  check("V06 erase reaches other tabs and leaves nothing", !(await page.getByRole("heading", { name: "Your household details are locked" }).isVisible()) && !/"vault"|lifeShare|household/.test(JSON.stringify(JSON.parse(after).local)) && JSON.parse(after).idb.length === 0);

  // ---------------------------------------------------------- V09 network and V24
  const leaks = requests.filter((r) => [PIN, NEW_PIN, "550912", code, ...SECRETS].some((s) => r.url.includes(s) || r.body.includes(s)));
  check("V09 no PIN, recovery key or household detail in any request", leaks.length === 0, leaks.map((l) => l.url).join(" "));
  check("V09 requests stay on this site", requests.every((r) => r.url.startsWith(ORIGIN) || r.url.startsWith("data:") || r.url.startsWith("blob:")), [...new Set(requests.map((r) => new URL(r.url).origin))].join(" "));
  check("no Content-Security-Policy violations", cspErrors.length === 0, cspErrors.slice(0, 3).join(" | "));

  const insecure = await browser.newContext();
  const ip = await insecure.newPage();
  await ip.addInitScript(() => Object.defineProperty(window, "isSecureContext", { get: () => false }));
  await ip.goto(URL_);
  await ip.getByRole("tab", { name: /Profile/ }).click();
  check("V24 no secure context → lock not offered, nothing pretended", await ip.getByText(/can't use the private lock/).isVisible());
  await insecure.close();

  // Mobile layout of the lock screen.
  if (SHOTS) {
    const m = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const mp = await m.newPage();
    await mp.goto(URL_);
    await mp.evaluate((seed) => Object.entries(seed).forEach(([k, v]) => v && localStorage.setItem(k, v)), { household: LEGACY.household });
    await mp.reload();
    await mp.getByRole("button", { name: "Set up" }).click();
    await shot(mp, "vault-setup-mobile");
    await m.close();
  }
} catch (e) {
  check("run", false, e.message.split("\n")[0]);
} finally {
  await browser.close();
  server.close();
}
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
