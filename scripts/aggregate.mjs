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
import { placeOf } from "./places.mjs";
import { tone } from "./tone.mjs";
import { addLooks, previousNews } from "./colors.mjs";
import { markRevisions } from "./revisions.mjs";
import { writeTrending } from "./trending.mjs";
import { writeGame } from "./game.mjs";
import { writeHistory } from "./history.mjs";
import { writeWeekly } from "./weekly.mjs";
import { writeBriefing } from "./briefing.mjs";
import { writeHousehold } from "./household.mjs";
import { writeFamily } from "./family.mjs";
import { writeHealth } from "./health.mjs";
import { redis } from "../api/vote.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "public/data/news.json");
const MAX_ITEMS = 450;
const CATEGORY_ORDER = ["world", "business", "tech", "science", "nature", "sport", "culture", "travel", "food"];
const MAX_AGE_MS = 3 * 24 * 60 * 60 * 1000;
const FETCH_TIMEOUT_MS = 15000;
const OG_LOOKUPS_PER_FEED = 8;
// Keep any one feed from flooding the wall, so every source and category gets a turn.
const MAX_PER_FEED = 25;
// Images the feed says are narrower than this are icons or thumbnails, not photos.
const MIN_IMAGE_WIDTH = 300;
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

async function fetchText(url, tries = 2) {
  try {
    return await fetchOnce(url);
  } catch (e) {
    if (tries <= 1) throw e;
    await new Promise((r) => setTimeout(r, 1500));
    return fetchText(url, tries - 1);
  }
}

async function fetchOnce(url) {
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
  // A few feeds (ESPN, CBS) put a bare <image>URL</image> on each item.
  for (const i of asArray(item.image)) {
    const url = typeof i === "object" ? text(i.url) || i["@href"] || i["@url"] : text(i);
    if (/^https?:\/\//.test(url.trim())) push(url.trim());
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
    if (c.width && c.width < MIN_IMAGE_WIDTH && !(UPGRADABLE.test(c.url) && !SIGNED.test(c.url))) continue;
    const url = absolutize(c.url, base);
    if (url && /^https?:/.test(url) && !looksLikeNonPhoto(url)) return upgradeImage(url);
  }
  return null;
}

// URLs we know how to swap for a bigger rendition, so a small width is fine.
const SIGNED = /[?&]s=[0-9a-f]{16,}/i;
const UPGRADABLE = /ichef\.bbci\.co\.uk|[?&]width=\d+/;

// Logos, tracking pixels, avatars and stock placeholders that some feeds pass off as the story image.
export function looksLikeNonPhoto(url) {
  const p = url.toLowerCase().split("?")[0];
  return (
    /\.(svg|gif|ico)$/.test(p) ||
    /(^|[\/_.-])(logo|logos|placeholder|default|blank|spacer|pixel|avatar|favicon|sprite|icon)([\/_.-]|$)/.test(p) ||
    /feeds\.feedburner\.com|doubleclick\.net|\/1x1\./.test(p)
  );
}

// Several publishers serve tiny thumbnails in feeds; ask for a bigger rendition where the URL pattern allows it.
export function upgradeImage(url) {
  return url
    .replace(/^http:\/\//, "https://")
    .replace(/(ichef\.bbci\.co\.uk\/(?:ace\/standard|news))\/\d+\//, "$1/976/")
    .replace(/(ichef\.bbci\.co\.uk\/images\/ic)\/\d+x\d+\//, "$1/1024x576/")
    // Signed URLs (Guardian's ?s=…) stop working if any parameter changes.
    .replace(/([?&])width=\d+/, (m, sep) => (SIGNED.test(url) ? m : `${sep}width=1200`));
}

// Same story, different tracking tags: strip them so duplicates collapse.
export function normalizeLink(link) {
  try {
    const u = new URL(link.trim());
    u.hash = "";
    for (const k of [...u.searchParams.keys()]) {
      if (/^(utm_|at_|cmp|ito|ns_|ref$|smid$|partner$)/i.test(k)) u.searchParams.delete(k);
    }
    u.protocol = "https:";
    return u.href.replace(/\/$/, "");
  } catch {
    return link.trim();
  }
}

// Loose key for spotting the same headline from two sources.
export function titleKey(title) {
  return title
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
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
      const raw = linkFromItem(item);
      if (!raw) return null;
      const link = normalizeLink(raw);
      const date = new Date(text(item.pubDate) || text(item["dc:date"]) || text(item.published) || text(item.updated));
      // Feeds sometimes stamp stories in the future (time-zone slips); treat those as "now".
      if (date.getTime() > Date.now()) date.setTime(Date.now());
      const title = stripHtml(text(item.title));
      const summary = stripHtml(text(item.description) || text(item.summary)).slice(0, 400);
      const place = placeOf(title, summary);
      return {
        id: link,
        title,
        link,
        // The feed's own short description; only the briefing uses it, and it isn't kept in news.json.
        ...(summary && { summary }),
        image: imageFromItem(item, base),
        source: feed.source,
        category: feed.category,
        ...tone(title, summary, feed.category),
        published: Number.isNaN(date.getTime()) ? null : date.toISOString(),
        // Position in the feed; editors list their biggest stories first. Used to pick the daily top 10.
        rank,
        // Country the story is about, for the map; left out when we can't tell.
        ...(place && { place }),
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
        const url = m && absolutize(m[1].replace(/&amp;/g, "&"), item.link);
        if (url && /^https?:/.test(url) && !looksLikeNonPhoto(url)) item.image = upgradeImage(url);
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
  const pictures = items.filter((i) => i.image && i.title).slice(0, MAX_PER_FEED);
  pictures.storyCount = items.length;
  return pictures;
}

// Freshest first, one copy of each story (by link, picture or headline), capped at MAX_ITEMS.
export function pickStories(all, { checkAge = true, now = Date.now() } = {}) {
  const seen = new Set();
  return all
    .filter((s) => s.image && s.title)
    .filter((s) => (checkAge && s.published ? now - Date.parse(s.published) < MAX_AGE_MS : true))
    .sort((a, b) => (b.published ?? "").localeCompare(a.published ?? ""))
    .filter((s) => {
      const keys = [`l:${s.link}`, `i:${s.image.split("?")[0]}`, `t:${titleKey(s.title)}`];
      if (keys.some((k) => seen.has(k))) return false;
      keys.forEach((k) => seen.add(k));
      return true;
    })
    .slice(0, MAX_ITEMS);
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
      const tag = r.value.length ? "ok   " : "EMPTY";
      console.log(`${tag} ${feeds[i].source} ${feeds[i].category}: ${r.value.length} pictures from ${r.value.storyCount} stories`);
      all.push(...r.value);
    } else {
      console.warn(`FAIL ${feeds[i].source} ${feeds[i].category}: ${r.reason?.message ?? r.reason}`);
    }
  });

  const stories = pickStories(all, { checkAge: !fixturesDir }).map((s) => ({ ...s, id: storyId(s.link) }));

  if (!stories.length && !fixturesDir) {
    // Don't wipe the last good snapshot if every feed failed.
    throw new Error("No stories collected; leaving existing news.json untouched.");
  }

  const present = new Set(stories.map((s) => s.category));
  const categories = [...CATEGORY_ORDER.filter((c) => present.has(c)), ...[...present].filter((c) => !CATEGORY_ORDER.includes(c))];
  // "Good news" is a section of its own once there's enough of it to fill a screen.
  const good = stories.filter((s) => s.good).length;
  if (good >= 6) categories.push("good");
  console.log(`tone: ${good} good-news stories, ${stories.filter((s) => s.graphic).length} sensitive photos blurred`);
  const previous = await previousNews(OUT, Boolean(fixturesDir));
  await addLooks(stories, { outPath: OUT, offline: Boolean(fixturesDir), previous });
  const revised = markRevisions(stories, previous);
  if (revised) console.log(`corrections: ${revised} headline${revised === 1 ? "" : "s"} changed by the publisher`);
  await writeBriefing(stories, { offline: Boolean(fixturesDir) });
  for (const s of stories) delete s.summary;
  await writeFile(OUT, JSON.stringify({ updated: new Date().toISOString(), categories, stories }, null, 1) + "\n");
  console.log(`wrote ${stories.length} visual stories to ${path.relative(ROOT, OUT)} (${stories.filter((s) => s.place).length} placed on the map)`);
  const digests = await writeDigest(stories, { offline: Boolean(fixturesDir) });
  await writeWeekly(digests, { offline: Boolean(fixturesDir) });
  await writeHistory(stories, { offline: Boolean(fixturesDir) });
  await writeGame(stories, { offline: Boolean(fixturesDir) });
  // Official fuel, energy, grocery and rate figures for "For My Life". A failure
  // here must never stop the news from updating.
  try {
    await writeHousehold({ offline: Boolean(fixturesDir) });
  } catch (e) {
    console.warn(`household: ${e.message}`);
  }
  // Family Intelligence Feed (New York City pilot): public notices, rates and
  // events. Same rule: it can fail without stopping anything else.
  try {
    await writeFamily({ offline: Boolean(fixturesDir), db: fixturesDir ? null : redis() });
  } catch (e) {
    console.warn(`family: ${e.message}`);
  }
  // Health tab: news, research and studies for every condition on the list.
  // The same file for everyone; readers' conditions never leave their device.
  try {
    await writeHealth({ offline: Boolean(fixturesDir) });
  } catch (e) {
    console.warn(`health: ${e.message}`);
  }
  await writeTrending(stories, { offline: Boolean(fixturesDir) }).catch((e) => console.warn(`trending: ${e.message}`));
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
