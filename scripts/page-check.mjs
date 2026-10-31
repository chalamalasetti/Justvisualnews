// Weekly health check of every page on a phone and a desktop screen, run by
// .github/workflows/page-check.yml against the live site. For each page it looks for:
//   script errors, failed requests to our own site, sideways scrolling on the
//   page, and an empty page; and saves a screenshot of each for a quick look.
// Usage: node scripts/page-check.mjs [site] [out-dir]

import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright";

export const PAGES = ["", "about.html", "today.html", "week.html", "map.html", "play.html", "globe.html", "time.html", "reel.html", "tv.html", "local.html", "places.html", "life.html", "before.html", "calendar.html", "widget.html", "embed.html"];
export const SCREENS = {
  phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
  desktop: { viewport: { width: 1366, height: 900 } },
};

// Problems that come from the outside world rather than our code: a publisher's
// photo that's gone, analytics blocked, the browser's own noise.
const IGNORE = /(_vercel\/(insights|speed-insights)|favicon|ERR_BLOCKED_BY|net::ERR_ABORTED)/;

export async function checkPage(browser, site, page, screen) {
  const context = await browser.newContext(SCREENS[screen]);
  const tab = await context.newPage();
  const problems = [];
  const origin = new URL(site).origin;
  tab.on("pageerror", (e) => problems.push(`script error: ${e.message}`));
  tab.on("console", (m) => m.type() === "error" && !IGNORE.test(m.text()) && !/Failed to load resource/.test(m.text()) && problems.push(`console: ${m.text().slice(0, 200)}`));
  tab.on("response", (r) => {
    if (r.status() >= 400 && r.url().startsWith(origin) && !IGNORE.test(r.url())) problems.push(`HTTP ${r.status()}: ${r.url().slice(origin.length)}`);
  });
  const url = `${site.replace(/\/$/, "")}/${page}`;
  try {
    await tab.goto(url, { waitUntil: "networkidle", timeout: 45000 });
  } catch (e) {
    // Live pages (globe, TV) keep the network busy; give them a moment instead.
    if (!/Timeout/.test(e.message)) problems.push(`load failed: ${e.message.split("\n")[0]}`);
  }
  await tab.waitForTimeout(1500);
  const facts = await tab.evaluate(() => ({
    overflow: document.documentElement.scrollWidth - innerWidth,
    text: document.body?.innerText.trim().length ?? 0,
    images: document.images.length,
  }));
  if (facts.overflow > 2) problems.push(`scrolls sideways by ${facts.overflow}px`);
  if (facts.text < 20 && facts.images === 0) problems.push("page looks empty");
  const shot = await tab.screenshot({ fullPage: false });
  await context.close();
  return { page: page || "index.html", screen, problems, shot };
}

export async function run(site = "https://justvisualnews.vercel.app", outDir = "page-check") {
  await mkdir(outDir, { recursive: true });
  const browser = await chromium.launch();
  const results = [];
  for (const page of PAGES) {
    for (const screen of Object.keys(SCREENS)) {
      const r = await checkPage(browser, site, page, screen);
      await writeFile(path.join(outDir, `${r.page.replace(".html", "")}-${screen}.png`), r.shot);
      results.push(r);
      console.log(`${r.problems.length ? "FAIL" : "ok  "} ${r.page} (${screen})${r.problems.map((p) => `\n       ${p}`).join("")}`);
    }
  }
  await browser.close();
  const failed = results.filter((r) => r.problems.length);
  const summary = [
    `## Page check: ${results.length - failed.length} of ${results.length} passed`,
    "",
    "| Page | Phone | Desktop |",
    "| --- | --- | --- |",
    ...PAGES.map((p) => {
      const name = p || "index.html";
      const cell = (screen) => {
        const r = results.find((x) => x.page === name && x.screen === screen);
        return r.problems.length ? `❌ ${r.problems.join("; ").replace(/\|/g, "/")}` : "✅";
      };
      return `| ${name} | ${cell("phone")} | ${cell("desktop")} |`;
    }),
  ].join("\n");
  if (process.env.GITHUB_STEP_SUMMARY) await writeFile(process.env.GITHUB_STEP_SUMMARY, summary + "\n", { flag: "a" });
  return failed.length;
}

if (process.argv[1]?.endsWith("page-check.mjs")) {
  run(process.argv[2], process.argv[3]).then((failed) => process.exit(failed ? 1 : 0));
}
