// "Today in 10 photos": picks the ten biggest pictures of the day from the
// aggregated stories and writes
//   public/data/digests.json   today's ten plus the last two weeks, for today.html
//   public/daily.xml           an RSS feed with one item per day, for feed readers and RSS-to-email
//
// Builds don't keep state, so earlier days are read back from the live site
// (SITE_URL, or Vercel's production URL) or, locally, from the last file written.

import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const JSON_OUT = path.join(ROOT, "public/data/digests.json");
const RSS_OUT = path.join(ROOT, "public/daily.xml");
const COUNT = 10;
const KEEP_DAYS = 14;
const DAY_MS = 24 * 60 * 60 * 1000;
const PER_SOURCE = 2;
const PER_CATEGORY = 3;

export function siteUrl(env = process.env) {
  const raw = env.SITE_URL || (env.VERCEL_PROJECT_PRODUCTION_URL && `https://${env.VERCEL_PROJECT_PRODUCTION_URL}`);
  return raw ? raw.replace(/\/+$/, "") : null;
}

// Feed position is the best "how big is this story" signal we have: the top of
// each feed is what its editors lead with. Caps per source and category keep
// the ten varied; they loosen (category first) only if there aren't enough stories to fill them.
export function pickTop(stories, now = Date.now(), count = COUNT) {
  const recent = stories.filter((s) => s.published && now - Date.parse(s.published) < DAY_MS);
  const pool = (recent.length >= count ? recent : stories)
    .slice()
    .sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99) || (b.published ?? "").localeCompare(a.published ?? ""));

  const picked = [];
  for (const [perSource, perCategory] of [[PER_SOURCE, PER_CATEGORY], [PER_SOURCE, PER_CATEGORY * 2], [PER_SOURCE * 2, Infinity], [Infinity, Infinity]]) {
    for (const s of pool) {
      if (picked.length >= count) break;
      if (picked.includes(s)) continue;
      if (picked.filter((p) => p.source === s.source).length >= perSource) continue;
      if (picked.filter((p) => p.category === s.category).length >= perCategory) continue;
      picked.push(s);
    }
  }
  return picked.map(({ title, link, image, source, category, published }) => ({ title, link, image, source, category, published }));
}

const dayOf = (ms) => new Date(ms).toISOString().slice(0, 10);

// Replaces today's entry (keeping when it was first made) and keeps the previous days as they were.
export function mergeDigests(previous, photos, now = Date.now()) {
  const date = dayOf(now);
  const old = previous.find((d) => d.date === date);
  const today = { date, created: old?.created ?? new Date(now).toISOString(), updated: new Date(now).toISOString(), photos };
  const earlier = previous
    .filter((d) => d && /^\d{4}-\d{2}-\d{2}$/.test(d.date) && d.date < date && Array.isArray(d.photos) && d.photos.length)
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, KEEP_DAYS - 1);
  return [today, ...earlier];
}

const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const longDate = (date) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });

export function renderRss(digests, site) {
  const items = digests.map((d) => {
    const url = `${site}/today.html?d=${d.date}`;
    const body = d.photos
      .map(
        (p, i) =>
          `<p><a href="${esc(p.link)}"><img src="${esc(p.image)}" alt="${esc(p.title)}" title="${esc(p.title)}" width="600" style="width:100%;max-width:600px;height:auto;border-radius:8px"></a>` +
          `<br><small>${i + 1} · ${esc(p.source)} · ${esc(p.category)}</small></p>`,
      )
      .join("");
    const media = d.photos.map((p) => `      <media:content url="${esc(p.image)}" medium="image"><media:title>${esc(p.title)}</media:title></media:content>`).join("\n");
    return `    <item>
      <title>${esc(`Today in ${d.photos.length} photos · ${longDate(d.date)}`)}</title>
      <link>${esc(url)}</link>
      <guid isPermaLink="false">justvisualnews-daily-${d.date}</guid>
      <pubDate>${new Date(d.created).toUTCString()}</pubDate>
      <description>${esc(`${body}<p><a href="${url}">Watch them full screen ▶</a></p>`)}</description>
      <enclosure url="${esc(d.photos[0].image)}" type="image/jpeg" length="0"/>
${media}
    </item>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:media="http://search.yahoo.com/mrss/" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>Just Visual News · Today in 10 photos</title>
    <link>${esc(site)}/today.html</link>
    <atom:link href="${esc(site)}/daily.xml" rel="self" type="application/rss+xml"/>
    <description>The day's news in ten pictures, once a day.</description>
    <language>en</language>
    <image><url>${esc(site)}/icon-512.png</url><title>Just Visual News</title><link>${esc(site)}/</link></image>
${items.join("\n")}
  </channel>
</rss>
`;
}

async function loadPrevious(site, offline) {
  if (site && !offline) {
    try {
      const res = await fetch(`${site}/data/digests.json`, { signal: AbortSignal.timeout(10000), cache: "no-store" });
      if (res.ok) return (await res.json()).digests ?? [];
    } catch {
      // Fall through to the local copy.
    }
  }
  try {
    return JSON.parse(await readFile(JSON_OUT, "utf8")).digests ?? [];
  } catch {
    return [];
  }
}

export async function writeDigest(stories, { offline = false, now = Date.now() } = {}) {
  const site = siteUrl() ?? `http://localhost:${Number(process.env.PORT) || 4321}`;
  const photos = pickTop(stories, now);
  if (!photos.length) return;
  const digests = mergeDigests(await loadPrevious(siteUrl(), offline), photos, now);
  await writeFile(JSON_OUT, JSON.stringify({ updated: new Date(now).toISOString(), digests }, null, 1) + "\n");
  await writeFile(RSS_OUT, renderRss(digests, site));
  console.log(`wrote today's ${photos.length} photos and ${digests.length} days of digests (feed: ${site}/daily.xml)`);
}
