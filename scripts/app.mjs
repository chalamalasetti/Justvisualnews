// Runs Just Visual News on your own computer: serves public/, refreshes the
// news on start and every 30 minutes, and opens the app in your browser.
//
//   npm run app              # http://localhost:4321
//   PORT=8080 npm run app    # pick another port
//   npm run app -- --no-open # don't open a browser window

import http from "node:http";
import { readFile, stat } from "node:fs/promises";
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { aggregate } from "./aggregate.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../public");
const PORT = Number(process.env.PORT) || 4321;
const REFRESH_MS = 30 * 60 * 1000;

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".xml": "application/rss+xml; charset=utf-8",
};

// Page-specific headers from vercel.json with a plain path (the private page's
// Content-Security-Policy), so running it here behaves like the live site.
const EXTRA_HEADERS = Object.fromEntries(
  JSON.parse(await readFile(path.resolve(ROOT, "../vercel.json"), "utf8"))
    .headers.filter((h) => /^\/[\w.-]+\.html$/.test(h.source))
    .map((h) => [h.source, Object.fromEntries(h.headers.filter((x) => x.key !== "Cache-Control").map((x) => [x.key.toLowerCase(), x.value]))]),
);

const server = http.createServer(async (req, res) => {
  let urlPath;
  try {
    urlPath = decodeURIComponent(new URL(req.url, "http://x").pathname);
  } catch {
    res.writeHead(400).end();
    return;
  }
  const file = path.join(ROOT, urlPath.endsWith("/") ? urlPath + "index.html" : urlPath);
  if (!file.startsWith(ROOT + path.sep)) {
    res.writeHead(403).end();
    return;
  }
  try {
    if (!(await stat(file)).isFile()) throw new Error("not a file");
    res.writeHead(200, {
      "content-type": TYPES[path.extname(file)] ?? "application/octet-stream",
      "cache-control": "no-cache",
      ...EXTRA_HEADERS[urlPath],
    });
    res.end(await readFile(file));
  } catch {
    res.writeHead(404, { "content-type": "text/plain" }).end("Not found");
  }
});

let refreshing = false;
async function refresh() {
  if (refreshing) return;
  refreshing = true;
  console.log(`\n[${new Date().toLocaleTimeString()}] Fetching the latest news…`);
  try {
    await aggregate();
  } catch (e) {
    console.warn(`Could not refresh news: ${e.message}`);
  } finally {
    refreshing = false;
  }
}

function openBrowser(url) {
  const [cmd, args] =
    process.platform === "darwin" ? ["open", [url]] :
    process.platform === "win32" ? ["cmd", ["/c", "start", "", url]] :
    ["xdg-open", [url]];
  spawn(cmd, args, { stdio: "ignore", detached: true }).on("error", () => {}).unref();
}

server.on("error", (e) => {
  if (e.code === "EADDRINUSE") {
    console.error(`Port ${PORT} is busy. Is Just Visual News already running? Try PORT=4322 npm run app`);
    process.exit(1);
  }
  throw e;
});

server.listen(PORT, "127.0.0.1", async () => {
  const url = `http://localhost:${PORT}/`;
  console.log(`Just Visual News is running at ${url}  (Ctrl+C to stop)`);
  await refresh();
  if (!process.argv.includes("--no-open")) openBrowser(url);
  setInterval(refresh, REFRESH_MS);
});
