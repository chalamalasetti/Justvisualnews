// "This week in 10 photos", built side: the same pick as week.html (each day's
// number one first, then each day's number two, and so on, at most three per
// outlet) made at build time, so the week can have a feed and a preview card.
// Writes
//   public/data/weekly.json   each calendar week (Monday to Sunday, UTC), the last thirteen,
//                             for week.html?w=<Monday>
//   public/weekly.xml         an RSS feed with one item per week, out on its Sunday
//   public/og-week.jpg        a collage of the last seven days' photos, week.html's preview card
//
// A week is rebuilt while it is running and kept as it was once it is over.
//
// Builds don't keep state, so earlier weeks are read back from the live site
// (SITE_URL, or Vercel's production URL) or, locally, from the last file written.

import { readFile, writeFile, rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { siteOrigin } from "./seo.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const JSON_OUT = path.join(ROOT, "public/data/weekly.json");
const RSS_OUT = path.join(ROOT, "public/weekly.xml");
const OG_OUT = path.join(ROOT, "public/og-week.jpg");
const COUNT = 10;
const KEEP_WEEKS = 13;
const PER_SOURCE = 3;
const DAY_MS = 24 * 60 * 60 * 1000;
const UA = "JustVisualNews/0.1 (+https://github.com/chalamalasetti/Justvisualnews)";

const dayOf = (ms) => new Date(ms).toISOString().slice(0, 10);
const addDays = (date, n) => dayOf(Date.parse(`${date}T00:00:00Z`) + n * DAY_MS);

// The Monday that starts the week holding this date.
export function weekStart(date) {
  const day = new Date(`${date}T00:00:00Z`).getUTCDay();
  return addDays(date, -((day + 6) % 7));
}

// Round-robin over the days from start to end by their position in each day's set,
// newest day first, skipping repeats and holding each source to PER_SOURCE
// (loosened if the week is thin).
export function pickWeek(digests, start, end = addDays(start, 6), count = COUNT) {
  const days = digests
    .filter((d) => d?.date >= start && d.date <= end && Array.isArray(d.photos))
    .sort((a, b) => b.date.localeCompare(a.date));
  const depth = Math.max(0, ...days.map((d) => d.photos.length));
  const picked = [];
  const seen = new Set();
  for (const perSource of [PER_SOURCE, Infinity]) {
    for (let i = 0; i < depth && picked.length < count; i++) {
      for (const d of days) {
        if (picked.length >= count) break;
        const p = d.photos[i];
        if (!p || seen.has(p.link) || seen.has(p.image)) continue;
        if (picked.filter((q) => q.source === p.source).length >= perSource) continue;
        seen.add(p.link).add(p.image);
        picked.push({ ...p, date: d.date });
      }
    }
  }
  return picked;
}

// Rebuilds the running week (and any week the previous file doesn't have yet) and
// keeps finished weeks as they were.
export function mergeWeeks(previous, digests, now = Date.now()) {
  const current = weekStart(dayOf(now));
  const kept = new Map(
    (Array.isArray(previous) ? previous : [])
      .filter((w) => w && /^\d{4}-\d{2}-\d{2}$/.test(w.start) && w.start < current && Array.isArray(w.photos) && w.photos.length)
      .map((w) => [w.start, w]),
  );
  const starts = new Set(digests.map((d) => weekStart(d.date)));
  for (const start of starts) {
    if (start > current || (start < current && kept.has(start))) continue;
    const photos = pickWeek(digests, start);
    if (photos.length) kept.set(start, { start, end: addDays(start, 6), updated: new Date(now).toISOString(), photos });
  }
  return [...kept.values()].sort((a, b) => b.start.localeCompare(a.start)).slice(0, KEEP_WEEKS);
}

// A week goes into the feed on its last day (Sunday, UTC), so subscribers get it once.
export const isReady = (week, now = Date.now()) => dayOf(now) >= week.end;

const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

export const weekLabel = (w) => {
  const fmt = (d, opts) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", ...opts });
  return `${fmt(w.start, { month: "long", day: "numeric" })} to ${fmt(w.end, { month: "long", day: "numeric", year: "numeric" })}`;
};

export function renderWeeklyRss(weeks, site, now = Date.now()) {
  const items = weeks.filter((w) => isReady(w, now)).map((w) => {
    const url = `${site}/week.html?w=${w.start}`;
    const body = w.photos
      .map(
        (p, i) =>
          `<p><a href="${esc(p.link)}"><img src="${esc(p.image)}" alt="${esc(p.title)}" title="${esc(p.title)}" width="600" style="width:100%;max-width:600px;height:auto;border-radius:8px"></a>` +
          `<br><small>${i + 1} · ${esc(p.source)} · ${esc(p.category)}</small></p>`,
      )
      .join("");
    const media = w.photos.map((p) => `      <media:content url="${esc(p.image)}" medium="image"><media:title>${esc(p.title)}</media:title></media:content>`).join("\n");
    return `    <item>
      <title>${esc(`The week in ${w.photos.length} photos · ${weekLabel(w)}`)}</title>
      <link>${esc(url)}</link>
      <guid isPermaLink="false">justvisualnews-weekly-${w.start}</guid>
      <pubDate>${new Date(`${w.end}T00:00:00Z`).toUTCString()}</pubDate>
      <description>${esc(`${body}<p><a href="${url}">Watch them full screen ▶</a></p>`)}</description>
      <enclosure url="${esc(w.photos[0].image)}" type="image/jpeg" length="0"/>
${media}
    </item>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:media="http://search.yahoo.com/mrss/" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>Just Visual News · The week in 10 photos</title>
    <link>${esc(site)}/week.html</link>
    <atom:link href="${esc(site)}/weekly.xml" rel="self" type="application/rss+xml"/>
    <description>The week's news in ten pictures, every Sunday.</description>
    <language>en</language>
    <image><url>${esc(site)}/icon-512.png</url><title>Just Visual News</title><link>${esc(site)}/</link></image>
${items.join("\n")}
  </channel>
</rss>
`;
}

// 1200×630 preview card: the first photo large on the left, four more in a
// grid on the right. Returns false (and writes nothing) if the photos won't download.
const TILES = [
  { left: 0, top: 0, width: 600, height: 630 },
  { left: 604, top: 0, width: 296, height: 313 },
  { left: 904, top: 0, width: 296, height: 313 },
  { left: 604, top: 317, width: 296, height: 313 },
  { left: 904, top: 317, width: 296, height: 313 },
];

async function fetchImage(url) {
  const res = await fetch(url, { headers: { "user-agent": UA, accept: "image/*" }, signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

export async function buildCollage(photos, out = OG_OUT) {
  const bufs = [];
  for (const p of photos) {
    if (bufs.length >= TILES.length) break;
    try {
      bufs.push(await fetchImage(p.image));
    } catch {}
  }
  if (bufs.length < TILES.length) return false;
  const tiles = await Promise.all(
    TILES.map(async (t, i) => ({ ...t, input: await sharp(bufs[i], { failOn: "none" }).resize(t.width, t.height, { fit: "cover", position: "attention" }).toBuffer() })),
  );
  await sharp({ create: { width: 1200, height: 630, channels: 3, background: "#0b0b0c" } })
    .composite(tiles)
    .jpeg({ quality: 82, mozjpeg: true })
    .toFile(out);
  return true;
}

async function loadPrevious(offline) {
  const site = siteOrigin();
  if (site && !offline) {
    try {
      const res = await fetch(`${site}/data/weekly.json`, { signal: AbortSignal.timeout(10000), cache: "no-store" });
      if (res.ok) return (await res.json()).weeks ?? [];
    } catch {
      // Fall through to the local copy.
    }
  }
  try {
    return JSON.parse(await readFile(JSON_OUT, "utf8")).weeks ?? [];
  } catch {
    return [];
  }
}

export async function writeWeekly(digests, { offline = false, now = Date.now() } = {}) {
  if (!digests?.length) return;
  const site = siteOrigin() ?? `http://localhost:${Number(process.env.PORT) || 4321}`;
  const weeks = mergeWeeks(await loadPrevious(offline), digests, now);
  if (!weeks.length) return;
  await writeFile(JSON_OUT, JSON.stringify({ updated: new Date(now).toISOString(), weeks }, null, 1) + "\n");
  await writeFile(RSS_OUT, renderWeeklyRss(weeks, site, now));
  let collage = false;
  if (!offline) {
    try {
      // week.html shows the last seven days, so its card does too.
      const today = dayOf(now);
      collage = await buildCollage(pickWeek(digests, addDays(today, -6), today));
    } catch (e) {
      console.log(`weekly: no collage (${e.message})`);
    }
  }
  // Without a fresh collage the page falls back to the site's usual preview image.
  if (!collage) await rm(OG_OUT, { force: true });
  console.log(`weekly: ${weeks[0].photos.length} photos for the week of ${weeks[0].start}, ${weeks.length} weeks kept${collage ? ", collage made" : ""}`);
}
