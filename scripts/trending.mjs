// What people are looking for right now, and what's coming up: the trending
// strip at the top of the home page. Three free sources, merged and ranked:
//
//   - public/events.json (the Calendar page's festivals, world days and world
//     events) plus US federal holidays from Nager.Date: what's coming up, with a countdown
//   - Google Trends daily searches for the US and India (RSS)
//   - Wikipedia's most-viewed English articles yesterday
//
// Each topic gets the news photos from our own feeds that mention it, so tapping
// it on the site shows those pictures. Writes public/data/trending.json.

import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { XMLParser } from "fast-xml-parser";
import { expandItems, fromNager, nationalFallback } from "../public/calendar-lib.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "public/data/trending.json");
const UA = "JustVisualNews/0.1 (+https://github.com/chalamalasetti/Justvisualnews)";
const DAY = 24 * 60 * 60 * 1000;
const MAX_TOPICS = 12;
const MAX_STORIES = 24;
const TREND_GEOS = ["US", "IN"];

const asArray = (v) => (v == null ? [] : Array.isArray(v) ? v : [v]);
const text = (v) => (v == null ? "" : typeof v === "object" ? String(v["#text"] ?? "") : String(v)).trim();
const decode = (s) =>
  s.replace(/&#(\d+);/g, (_, n) => String.fromCharCode(n)).replace(/&(amp|quot|apos|#39|lt|gt);/g, (m, e) => ({ amp: "&", quot: '"', apos: "'", "#39": "'", lt: "<", gt: ">" })[e]);

export const slug = (s) =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 48);

async function get(url, as = "text") {
  const res = await fetch(url, { headers: { "user-agent": UA, accept: "*/*" }, signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return as === "json" ? res.json() : res.text();
}

// "200K+", "2,000+", "1M+" -> a number.
export function parseTraffic(s) {
  const m = String(s ?? "").replace(/,/g, "").match(/([\d.]+)\s*([KkMm])?/);
  if (!m) return 0;
  return Math.round(Number(m[1]) * (m[2] ? (/k/i.test(m[2]) ? 1e3 : 1e6) : 1));
}

const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: "@" });

// Google Trends "trending now" RSS: one <item> per search, with approximate
// traffic and a few news articles about it.
export function parseTrendsRss(xml, geo) {
  const items = asArray(parser.parse(xml)?.rss?.channel?.item);
  return items
    .map((it) => ({
      title: decode(text(it.title)),
      traffic: parseTraffic(text(it["ht:approx_traffic"])),
      geo,
      picture: text(it["ht:picture"]) || null,
      published: text(it.pubDate) || null,
      news: asArray(it["ht:news_item"])
        .map((n) => ({
          title: decode(text(n["ht:news_item_title"])),
          link: text(n["ht:news_item_url"]),
          source: decode(text(n["ht:news_item_source"])),
          image: text(n["ht:news_item_picture"]) || null,
        }))
        .filter((n) => n.title && /^https?:\/\//.test(n.link)),
    }))
    .filter((t) => t.title);
}

// Pages that top Wikipedia's charts every day for reasons that aren't news.
const WIKI_SKIP = /^(Main_Page|Special:|Wikipedia:|Portal:|Help:|File:|Talk:|Template:|Category:|User:|-$|Deaths_in_|List_of_|Cleopatra$|XXX|Pornhub|XHamster|Bible$|Google$|YouTube$|Facebook$|Instagram$|ChatGPT$|Undefined$|Wiki$)/i;

export function parseWikiTop(json) {
  const articles = json?.items?.[0]?.articles ?? [];
  return articles
    .filter((a) => a.article && !WIKI_SKIP.test(a.article))
    .slice(0, 40)
    .map((a) => ({ title: a.article.replace(/_/g, " "), article: a.article, views: a.views }));
}

// Words a topic must share with a headline before its photo counts as a match.
const STOP = new Set("the a an and or of in on at to for vs v with from by is are new news today live day 2025 2026 2027 what who how when why".split(" "));
export const termsOf = (title) =>
  title
    .toLowerCase()
    .replace(/\(.*?\)/g, " ")
    .split(/[^\p{L}\p{N}'.-]+/u)
    .map((w) => w.replace(/^[.'-]+|[.'-]+$/g, ""))
    .filter((w) => w.length > 1 && !STOP.has(w));

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const phrase = (p) => new RegExp(`(^|[^\\p{L}\\p{N}])${escape(p).replace(/'/g, "['’]")}($|[^\\p{L}\\p{N}])`, "iu");

// A calendar event matches a headline holding any of its phrases; a search
// term matches when every one of its words is in the headline.
export function matcher(topic) {
  if (topic.terms?.length) {
    const res = topic.terms.map(phrase);
    return (s) => res.some((r) => r.test(s));
  }
  const words = termsOf(topic.title).map(phrase);
  if (!words.length) return () => false;
  // Headlines call people by surname: a two-word Wikipedia name ("Zohran Mamdani")
  // also matches its capitalised last word on its own.
  const name = topic.kind === "wiki" && topic.title.split(" ").length === 2 && topic.title.split(" ")[1];
  const surname = name && name.length >= 5 && /^\p{Lu}/u.test(name) && new RegExp(`(^|[^\\p{L}])${escape(name)}($|[^\\p{L}])`, "u");
  return (s) => words.every((r) => r.test(s)) || Boolean(surname && surname.test(s));
}

// Calendar day in UTC, as a number of days since 1970 (so differences are whole days).
const dayNum = (iso) => Math.floor(Date.parse(`${iso}T00:00:00Z`) / DAY);

// How many days ahead each kind of date starts to show, unless events.json gives a 'window'.
const WINDOW = { festival: 14, holiday: 10, event: 10, day: 5, sky: 3 };
// Our readers are mostly in the US and India; festivals kept only elsewhere rank lower.
const HOME = ["US", "IN"];

const regionOf = (where) => {
  const first = where?.[0];
  if (first === "US") return "US";
  if (first === "IN") return "India";
  return !where?.length || where.length > 3 ? "World" : first;
};

// A holiday's name as headlines say it: "Thanksgiving Day" -> "thanksgiving" too.
// Only for names that can't mean something else ("Labor", "Washington" can).
const SHORT_OK = /^(thanksgiving|veterans|christmas|juneteenth|martin luther king(,)? jr\.?|new year's|republic|gandhi jayanti)$/;
export function holidayTerms(name) {
  const full = name.toLowerCase();
  const short = full.replace(/\s+day$/, "");
  return SHORT_OK.test(short) ? [full, short] : [full];
}

// Every dated item for this year and next: the Calendar page's festivals, days
// and world events, India's national days, and US federal holidays (from Nager.Date).
export function calendarEvents({ events, usHolidays = [], now = Date.now() }) {
  const year = new Date(now).getUTCFullYear();
  const windows = Object.fromEntries((events.items ?? []).filter((it) => it.window).map((it) => [it.id, it.window]));
  const items = expandItems(events.items, [year, year + 1]).map((e) => ({
    name: e.name,
    date: e.date,
    end: e.end,
    emoji: e.emoji,
    kind: e.kind,
    terms: e.terms,
    wiki: e.wiki,
    approx: e.approx,
    region: regionOf(e.where),
    away: e.where.length > 0 && !e.where.some((c) => HOME.includes(c)),
    window: windows[e.id.replace(/-\d{4}$/, "")],
  }));
  const india = [year, year + 1].flatMap((y) => nationalFallback(events.national, "IN", y));
  const us = usHolidays.map((h) => fromNager(h, "US")).filter((h) => h?.dayOff);
  const holidays = [...india, ...us].map((h) => ({
    name: h.name,
    date: h.date,
    end: h.end,
    emoji: h.emoji,
    kind: "holiday",
    terms: holidayTerms(h.name),
    wiki: null,
    approx: false,
    region: h.cc === "IN" ? "India" : h.cc,
    away: false,
    // Thanksgiving is the US's biggest holiday; give it the run-up a big festival gets.
    window: /thanksgiving/i.test(h.name) ? 14 : undefined,
  }));
  // A festival that is also a holiday (Christmas Day) shows once, as the festival.
  return [...items, ...holidays.filter((h) => !items.some((it) => it.date === h.date && matcher(it)(h.name)))];
}

// Events from today to their show-ahead window, with how far away they are.
export function upcomingEvents(list, now = Date.now()) {
  const today = Math.floor(now / DAY);
  return list
    .map((e) => ({ ...e, window: e.window ?? WINDOW[e.kind] ?? 7, start: dayNum(e.date), stop: dayNum(e.end ?? e.date) }))
    .filter((e) => e.stop >= today && e.start - today <= e.window)
    .map(({ start, stop, ...e }) => ({ ...e, daysAway: Math.max(0, start - today), ongoing: start <= today && today <= stop }));
}

const KIND_WEIGHT = { festival: 0.9, holiday: 0.8, event: 0.75, day: 0.5, sky: 0.4 };

// Events always rank: the nearer and bigger, the higher. Searches rank by traffic.
export function eventScore(e) {
  const window = e.window ?? 10;
  const near = e.ongoing || e.daysAway === 0 ? 1 : 1 - e.daysAway / (window + 1);
  // A long show-ahead window marks the year's big dates (Diwali, elections, Christmas).
  const big = window >= 14 ? 15 : 0;
  return 25 + big + 60 * (KIND_WEIGHT[e.kind] ?? 0.6) * near * (e.away ? 0.6 : 1);
}
export const trafficScore = (n) => (n > 0 ? 10 * Math.log10(n) : 0);

export function buildTopics({ events = [], trends = [], wiki = [], stories = [], now = Date.now() }) {
  const topics = [];
  const headline = (s) => `${s.title}`;

  for (const e of upcomingEvents(events, now)) {
    topics.push({
      id: slug(`${e.name}-${e.date}`),
      kind: "event",
      label: e.name,
      emoji: e.emoji,
      region: e.region,
      eventKind: e.kind,
      date: e.date,
      ...(e.end && e.end !== e.date && { end: e.end }),
      ...(e.approx && { approx: true }),
      wiki: e.wiki,
      terms: e.terms,
      score: eventScore(e),
      searches: 0,
      geos: [],
      news: [],
    });
  }

  // Same search in both countries counts once, with both flags and the bigger traffic.
  const searches = new Map();
  for (const t of trends) {
    const key = termsOf(t.title).join(" ");
    if (!key) continue;
    const had = searches.get(key);
    if (had) {
      had.geos.push(t.geo);
      had.traffic = Math.max(had.traffic, t.traffic);
      had.news.push(...t.news);
    } else searches.set(key, { ...t, geos: [t.geo], news: [...t.news] });
  }

  for (const t of searches.values()) {
    // A search about an upcoming event (e.g. "halloween costumes") boosts that event.
    const event = topics.find((e) => e.kind === "event" && matcher(e)(t.title));
    if (event) {
      event.searches += t.traffic;
      event.geos = [...new Set([...event.geos, ...t.geos])];
      event.news.push(...t.news);
      event.score += trafficScore(t.traffic) / 2;
      continue;
    }
    topics.push({
      id: slug(t.title),
      kind: "search",
      label: t.title.replace(/[\p{L}\p{N}']+/gu, (w) => (/^(vs|v|and|of|the|in|on|at|for|to)$/.test(w) ? w : w[0].toUpperCase() + w.slice(1))),
      title: t.title,
      searches: t.traffic,
      geos: t.geos,
      picture: t.picture,
      news: t.news,
      score: trafficScore(t.traffic) + (t.geos.length > 1 ? 10 : 0),
    });
  }

  for (const w of wiki) {
    const known = topics.find((t) => matcher(t)(w.title) || (t.kind === "search" && matcher({ title: w.title })(t.title)));
    if (known) {
      known.views = (known.views ?? 0) + w.views;
      known.wiki ??= w.article;
      known.score += trafficScore(w.views) / 4;
      continue;
    }
    topics.push({ id: slug(w.title), kind: "wiki", label: w.title, title: w.title, wiki: w.article, views: w.views, news: [], score: trafficScore(w.views) * 0.8 });
  }

  for (const t of topics) {
    const match = matcher(t);
    const links = new Set(t.news.map((n) => n.link));
    const hits = stories.filter((s) => links.has(s.link) || match(headline(s)));
    t.storyIds = hits.slice(0, MAX_STORIES).map((s) => s.id);
    const lead = hits[0];
    if (lead) {
      t.image = lead.image;
      if (lead.color) t.color = lead.color;
    }
    t.score += Math.min(hits.length, 5) * 2;
  }

  return topics
    // Wikipedia alone is noisy; keep its pages only when the news has photos of them.
    .filter((t) => t.kind !== "wiki" || t.storyIds.length > 0)
    // A search with no photo of ours and no article picture would be a blank card.
    .filter((t) => t.kind !== "search" || t.storyIds.length > 0 || t.picture || t.news.some((n) => n.image))
    .sort((a, b) => b.score - a.score)
    .slice(0, MAX_TOPICS)
    .map(({ terms, title, score, ...t }) => ({
      ...t,
      score: Math.round(score),
      news: dedupeNews(t.news).slice(0, 6),
    }));
}

function dedupeNews(news) {
  const seen = new Set();
  return news.filter((n) => !seen.has(n.link) && seen.add(n.link));
}

// Wikipedia's lead photo, for events and pages our feeds have no picture of yet.
async function wikiImage(article) {
  const j = await get(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(article.split("#")[0])}`, "json");
  const o = j.originalimage;
  return o && o.width <= 2400 && !/\.svg$/i.test(o.source) ? o.source : j.thumbnail?.source ?? null;
}

async function settle(label, p) {
  try {
    return await p;
  } catch (e) {
    console.warn(`trending: ${label} failed: ${e.message}`);
    return [];
  }
}

const ymd = (ms) => new Date(ms).toISOString().slice(0, 10).replace(/-/g, "/");

export async function writeTrending(stories, { offline = false, now = Date.now() } = {}) {
  // public/events.json is shared with the Calendar page; its tests warn when moving dates run out.
  const calendar = JSON.parse(await readFile(path.join(ROOT, "public/events.json"), "utf8"));
  const year = new Date(now).getUTCFullYear();
  const usHolidays = offline
    ? []
    : (
        await Promise.all(
          [year, year + 1].map((y) => settle(`Nager.Date US ${y}`, get(`https://date.nager.at/api/v3/PublicHolidays/${y}/US`, "json"))),
        )
      ).flat();

  let trends = [];
  let wiki = [];
  if (!offline) {
    const [us, ...rest] = await Promise.all(
      TREND_GEOS.map((geo) => settle(`Google Trends ${geo}`, get(`https://trends.google.com/trending/rss?geo=${geo}`).then((x) => parseTrendsRss(x, geo)))),
    );
    trends = [us, ...rest].flat();
    // Yesterday's chart is usually published by early morning UTC; fall back a day if not.
    wiki = await settle("Wikipedia top views", (async () => {
      for (const back of [1, 2]) {
        try {
          return parseWikiTop(await get(`https://wikimedia.org/api/rest_v1/metrics/pageviews/top/en.wikipedia/all-access/${ymd(now - back * DAY)}`, "json"));
        } catch {}
      }
      throw new Error("no chart for the last two days");
    })());
  }

  const topics = buildTopics({ events: calendarEvents({ events: calendar, usHolidays, now }), trends, wiki, stories, now });

  if (!offline) {
    await Promise.all(
      topics
        .filter((t) => !t.image && t.wiki)
        .map(async (t) => {
          t.image = await wikiImage(t.wiki).catch(() => null);
          if (t.image) t.imageCredit = "Wikipedia";
        }),
    );
  }
  for (const t of topics) {
    if (!t.image) t.image = t.picture ?? t.news.find((n) => n.image)?.image ?? null;
    delete t.picture;
  }

  await writeFile(OUT, JSON.stringify({ updated: new Date(now).toISOString(), topics }, null, 1) + "\n");
  console.log(
    `trending: ${topics.length} topics (${trends.length} searches, ${wiki.length} wiki pages): ${topics.map((t) => t.label).join(", ")}`,
  );
  return topics;
}
