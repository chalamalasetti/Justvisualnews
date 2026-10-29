// Pulls every feed in feeds.json, keeps only stories that have a picture,
// and writes them to public/data/news.json for the static site to render.
//
//   node scripts/aggregate.mjs                  # fetch live feeds
//   node scripts/aggregate.mjs --fixtures DIR   # parse local .xml files instead (offline testing)

import { readFile, writeFile, readdir } from "node:fs/promises";
import { createHash } from "node:crypto";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { XMLParser } from "fast-xml-parser";
import { writeDigest } from "./digest.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "public/data/news.json");
const MAX_ITEMS = 300;
const MAX_AGE_MS = 3 * 24 * 60 * 60 * 1000;
const FETCH_TIMEOUT_MS = 15000;
const OG_LOOKUPS_PER_FEED = 8;
const UA = "JustVisualNews/0.1 (+https://github.com/chalamalasetti/Justvisualnews)";

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@",
  textNodeName: "#text",
  removeNSPrefix: false,
});

// A short, steady id per story, used in share links (/s/<id>).
export const storyId = (link) => createHash("sha1").update(link).digest("hex").slice(0, 10);

const asArray = (v) => (v == null ? [] : Array.isArray(v) ? v : [v]);
const text = (v) => (v == null ? "" : typeof v === "object" ? String(v["#text"] ?? "") : String(v));

async function fetchText(url) {
  const res = await fetch(url, {
    headers: { "user-agent": UA, accept: "*/*" },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    redirect: "follow",
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
}

function absolutize(src, base) {
  try {
    return new URL(src.replace(/&amp;/g, "&"), base).href;
  } catch {
    return null;
  }
}

// Pick the largest image the feed item advertises, from the usual places.
export function imageFromItem(item, base) {
  const candidates = [];
  const push = (url, width = 0) => url && candidates.push({ url, width: Number(width) || 0 });

  for (const m of asArray(item["media:content"])) {
    const medium = m["@medium"] || "";
    const type = m["@type"] || "";
    if (medium === "image" || type.startsWith("image/") || /\.(jpe?g|png|webp|gif)(\?|$)/i.test(m["@url"] || "")) {
      push(m["@url"], m["@width"]);
    }
  }
  for (const g of asArray(item["media:group"])) {
    for (const m of asArray(g["media:content"])) push(m["@url"], m["@width"]);
  }
  for (const t of asArray(item["media:thumbnail"])) push(t["@url"], t["@width"]);
  for (const e of asArray(item.enclosure)) {
    if ((e["@type"] || "").startsWith("image/")) push(e["@url"]);
  }
  // Atom <link rel="enclosure">
  for (const l of asArray(item.link)) {
    if (typeof l === "object" && l["@rel"] === "enclosure" && (l["@type"] || "").startsWith("image/")) push(l["@href"]);
  }
  if (!candidates.length) {
    const html = text(item["content:encoded"]) || text(item.content) || text(item.description) || text(item.summary);
    const m = html.match(/<img[^>]+src=["']([^"']+)["']/i);
    if (m) push(m[1]);
  }

  candidates.sort((a, b) => b.width - a.width);
  for (const c of candidates) {
    const url = absolutize(c.url, base);
    if (url && /^https?:/.test(url)) return upgradeImage(url);
  }
  return null;
}

// Several publishers serve tiny thumbnails in feeds; ask for a bigger rendition where the URL pattern allows it.
export function upgradeImage(url) {
  return url
    .replace(/(ichef\.bbci\.co\.uk\/(?:ace\/standard|news))\/\d+\//, "$1/976/")
    .replace(/(ichef\.bbci\.co\.uk\/images\/ic)\/\d+x\d+\//, "$1/1024x576/")
    .replace(/([?&])width=\d+/, "$1width=1200");
}

function linkFromItem(item) {
  for (const l of asArray(item.link)) {
    if (typeof l === "string") return l.trim();
    if (l && l["@href"] && (!l["@rel"] || l["@rel"] === "alternate")) return l["@href"];
  }
  return text(item.guid).startsWith("http") ? text(item.guid) : null;
}

function stripHtml(s) {
  return s
    .replace(/<[^>]*>/g, "")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(n))
    .replace(/&(amp|quot|apos|#39|lt|gt|nbsp);/g, (m, e) => ({ amp: "&", quot: '"', apos: "'", "#39": "'", lt: "<", gt: ">", nbsp: " " })[e])
    .replace(/\s+/g, " ")
    .trim();
}

export function parseFeed(xml, feed) {
  const doc = parser.parse(xml);
  const channel = doc.rss?.channel ?? doc["rdf:RDF"]?.channel ?? null;
  const items = channel
    ? asArray(doc.rss?.channel?.item ?? doc["rdf:RDF"]?.item)
    : asArray(doc.feed?.entry);
  const base = feed.url;

  return items
    .map((item, rank) => {
      const link = linkFromItem(item);
      if (!link) return null;
      const date = new Date(text(item.pubDate) || text(item["dc:date"]) || text(item.published) || text(item.updated));
      return {
        id: link,
        title: stripHtml(text(item.title)),
        link,
        image: imageFromItem(item, base),
        source: feed.source,
        category: feed.category,
        published: Number.isNaN(date.getTime()) ? null : date.toISOString(),
        // Position in the feed; editors list their biggest stories first. Used to pick the daily top 10.
        rank,
      };
    })
    .filter(Boolean);
}

// For items with no image in the feed, read og:image / twitter:image from the article page.
async function fillFromOpenGraph(items) {
  await Promise.all(
    items.map(async (item) => {
      try {
        const html = (await fetchText(item.link)).slice(0, 200_000);
        const m =
          html.match(/<meta[^>]+(?:property|name)=["'](?:og:image|twitter:image)(?::src)?["'][^>]+content=["']([^"']+)["']/i) ||
          html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["'](?:og:image|twitter:image)["']/i);
        if (m) item.image = absolutize(m[1], item.link);
      } catch {
        // Leave it imageless; it gets dropped below.
      }
    }),
  );
}

async function loadFeed(feed, fixturesDir) {
  const xml = fixturesDir
    ? await readFile(path.join(fixturesDir, feed.fixture), "utf8")
    : await fetchText(feed.url);
  const items = parseFeed(xml, feed);
  if (!fixturesDir) {
    await fillFromOpenGraph(items.filter((i) => !i.image).slice(0, OG_LOOKUPS_PER_FEED));
  }
  return items;
}

// Collects stories and writes news.json. Returns how many were written.
export async function aggregate({ fixturesDir = null } = {}) {

  let feeds = JSON.parse(await readFile(path.join(ROOT, "feeds.json"), "utf8"));
  if (fixturesDir) {
    const files = (await readdir(fixturesDir)).filter((f) => f.endsWith(".xml"));
    feeds = files.map((f) => ({ source: path.basename(f, ".xml"), category: "world", url: "https://example.com/", fixture: f }));
  }

  const results = await Promise.allSettled(feeds.map((f) => loadFeed(f, fixturesDir)));
  const all = [];
  results.forEach((r, i) => {
    if (r.status === "fulfilled") {
      console.log(`ok   ${feeds[i].source} ${feeds[i].category}: ${r.value.length} items`);
      all.push(...r.value);
    } else {
      console.warn(`FAIL ${feeds[i].source} ${feeds[i].category}: ${r.reason?.message ?? r.reason}`);
    }
  });

  const now = Date.now();
  const seenLinks = new Set();
  const seenImages = new Set();
  const stories = all
    .filter((s) => s.image && s.title)
    .filter((s) => !fixturesDir && s.published ? now - Date.parse(s.published) < MAX_AGE_MS : true)
    .sort((a, b) => (b.published ?? "").localeCompare(a.published ?? ""))
    .filter((s) => {
      const imgKey = s.image.split("?")[0];
      if (seenLinks.has(s.link) || seenImages.has(imgKey)) return false;
      seenLinks.add(s.link);
      seenImages.add(imgKey);
      return true;
    })
    .slice(0, MAX_ITEMS)
    .map((s) => ({ ...s, id: storyId(s.link) }));

  if (!stories.length && !fixturesDir) {
    // Don't wipe the last good snapshot if every feed failed.
    throw new Error("No stories collected; leaving existing news.json untouched.");
  }

  const categories = [...new Set(stories.map((s) => s.category))];
  await writeFile(OUT, JSON.stringify({ updated: new Date().toISOString(), categories, stories }, null, 1) + "\n");
  console.log(`wrote ${stories.length} visual stories to ${path.relative(ROOT, OUT)}`);
  await writeDigest(stories, { offline: Boolean(fixturesDir) });
  return stories.length;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const fixturesIdx = process.argv.indexOf("--fixtures");
  const fixturesDir = fixturesIdx > -1 ? path.resolve(process.argv[fixturesIdx + 1]) : null;
  aggregate({ fixturesDir }).catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
