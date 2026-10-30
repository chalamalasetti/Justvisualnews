// "Understand this story": the extra layers behind each briefing card, built
// without paid AI.
//   reports       what each other outlet says, from its own feed description
//   uncertain     sentences where the reporting itself hedges ("unclear", "could", "alleged")
//   background    a short Wikipedia summary of the event itself, or of the person or
//                 company at its centre. Never just the country: a train crash in Spain
//                 should explain the crash, not Spain, so with nothing better it's left out.

import { cleanSummary } from "./briefing.mjs";
import { COUNTRIES } from "./places.mjs";

const UA = "JustVisualNews/0.1 (+https://github.com/chalamalasetti/Justvisualnews)";
const BACKGROUND_MAX = 340;

// Each other outlet's angle on the event, one line each, credited.
export function reports(members, skipLink) {
  const out = [];
  for (const m of members) {
    if (m.link === skipLink || out.some((r) => r.source === m.source)) continue;
    const text = cleanSummary(m.summary, m.title);
    out.push({ source: m.source, link: m.link, title: m.title, ...(text && { text }) });
  }
  return out.slice(0, 5);
}

const HEDGE = /\b(unclear|not (?:yet )?(?:known|clear|confirmed)|unconfirmed|unknown|investigat\w*|inquiry|alleged(?:ly)?|reportedly|suspected|could|may|might|expected to|likely to|are (?:still )?searching|remains? (?:to be seen|missing)|disputed?|denie[sd]|claims?|according to|awaits?|pending|no decision)\b/i;

// Sentences from the outlets' own words that say what isn't settled yet.
export function uncertainties(members) {
  const seen = new Set();
  const out = [];
  for (const m of members) {
    const sentences = `${m.title}. ${m.summary ?? ""}`.split(/(?<=[.!?]["'’”)]*)\s+(?=["“‘(]?\p{Lu})/u);
    for (const raw of sentences) {
      const text = raw.replace(/\s*(Continue reading|Read more)\b.*$/i, "").trim().replace(/\.?$/, ".");
      if (text.length < 30 || text.length > 260 || !HEDGE.test(text)) continue;
      const key = text.toLowerCase().slice(0, 60);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ text, source: m.source, link: m.link });
      break; // one per outlet keeps it varied
    }
    if (out.length >= 2) break;
  }
  return out;
}

const NOT_NAMES = new Set(
  "The A An In On At Of For And But Or To With From By After Before As Is Are Was Were Why How What Who When Where Watch Live Says Said New Old First Last Top More Most Over Under Into Its It This That These Those His Her Their Our Your Sir Dame Mr Mrs Ms Dr President Prime Minister King Queen Pope Chief CEO".split(" "),
);

// Capitalised names in a headline written in sentence case ("Erin Patterson loses appeal").
// Title-case headlines capitalise every word, so they can't tell names apart.
export function namesIn(title) {
  // Mark where a clause starts (the beginning, or after a colon or dash), since any word is capitalised there.
  const tokens = title.replace(/['’]s\b/g, "").replace(/\s[:–—-]\s|:\s/g, " | ").split(/[\s,;!?()"“”‘’]+/).filter(Boolean);
  const words = tokens.filter((w) => w !== "|");
  const caps = words.filter((w) => /^\p{Lu}/u.test(w)).length;
  if (words.length > 3 && caps / words.length > 0.75) return [];
  const names = [];
  let run = [];
  let runAtStart = false;
  const flush = () => {
    const kept = run.filter((w, i) => i > 0 || !NOT_NAMES.has(w));
    const name = kept.join(" ");
    // A lone capitalised word at the start of a clause is just grammar ("Mushroom killer must…").
    const loneAtStart = runAtStart && run.length === 1;
    if (name && !loneAtStart && !NOT_NAMES.has(name) && name.length > 2) names.push(name);
    run = [];
  };
  let clauseStart = true;
  for (const w of tokens) {
    if (w === "|") {
      flush();
      clauseStart = true;
      continue;
    }
    const clean = w.replace(/[.'"]+$/, "");
    if (/^\p{Lu}[\p{L}\p{N}.&-]*$/u.test(clean)) {
      if (!run.length) runAtStart = clauseStart;
      run.push(clean);
    } else flush();
    clauseStart = false;
  }
  flush();
  return names;
}

const PLACE_NAMES = new Set([...COUNTRIES, "US", "USA", "UK", "Britain", "England", "Scotland", "Wales", "Europe", "Africa", "Asia", "America", "EU", "UN"].map((c) => c.toLowerCase()));

// The person or company the event is about: the name most outlets use, longer names first on a tie.
// Countries and regions don't count; they say where, not what.
export function backgroundTopic(members, place) {
  // Case-sensitive, so "Game 7" doesn't count every "game" in the text.
  const text = members.map((m) => `${m.title} ${m.summary ?? ""}`).join(" \n ");
  const lead = members[0]?.title ?? "";
  const tally = new Map();
  for (const m of members) for (const n of namesIn(m.title)) tally.set(n, (tally.get(n) ?? 0) + 1);
  const at = (n) => (lead.includes(n) ? lead.indexOf(n) : Infinity);
  const ranked = [...tally.keys()]
    .map((n) => ({ n, hits: text.split(n).length - 1, words: n.split(" ").length }))
    .filter((x) => (x.hits >= 2 || x.words >= 2) && !PLACE_NAMES.has(x.n.toLowerCase()) && x.n !== place)
    // Most used first; on a tie, the one the lead headline names first.
    .sort((a, b) => b.hits - a.hits || at(a.n) - at(b.n) || b.words - a.words);
  return ranked[0]?.n ?? null;
}

async function getJson(url) {
  const res = await fetch(url, { headers: { "user-agent": UA, accept: "application/json" }, signal: AbortSignal.timeout(6000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

function firstSentences(text) {
  let out = "";
  for (const s of text.split(/(?<=[.!?])\s+(?=\p{Lu})/u)) {
    if (out && (out + " " + s).length > BACKGROUND_MAX) break;
    out = out ? `${out} ${s}` : s;
  }
  return out.length > BACKGROUND_MAX ? out.slice(0, BACKGROUND_MAX).replace(/\s+\S*$/, "") + "…" : out;
}

// A two-sentence Wikipedia summary (CC BY-SA, linked back) for the topic, or null.
export async function wikipediaBackground(topic, { fetchJson = getJson } = {}) {
  if (!topic) return null;
  try {
    const found = await fetchJson(
      `https://en.wikipedia.org/w/api.php?action=opensearch&format=json&namespace=0&limit=1&search=${encodeURIComponent(topic)}`,
    );
    const title = found?.[1]?.[0];
    if (!title || PLACE_NAMES.has(title.toLowerCase())) return null;
    return await pageSummary(title, fetchJson);
  } catch {
    return null;
  }
}

const strip = (html) => (html ?? "").replace(/<[^>]+>/g, "");

// Does a Wikipedia search hit look like an article about this very event?
// It must name the place (in the title or the matched text), and either share two
// of the event's key words in its title, or share one and carry a recent year
// ("2026 Adamuz train derailment").
export function isEventArticle(hit, { keywords = [], place, year }) {
  const title = hit.title.toLowerCase();
  if (PLACE_NAMES.has(title)) return false;
  const words = title.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const shared = keywords.filter((k) => k.length >= 3 && !PLACE_NAMES.has(k) && k !== place?.toLowerCase() && words.some((w) => w.startsWith(k.slice(0, 5)) || k.startsWith(w.slice(0, 5)) && w.length >= 4)).length;
  const recent = [year, year - 1].some((y) => words.includes(String(y)));
  const where = !place || `${hit.title} ${strip(hit.snippet)}`.toLowerCase().includes(place.toLowerCase());
  return where && (shared >= 2 || (shared >= 1 && recent));
}

// Wikipedia's own article on the event, when it has one (big events get one within hours).
export async function wikipediaEvent({ keywords = [], place }, { fetchJson = getJson, now = Date.now() } = {}) {
  if (keywords.length < 2) return null;
  const query = [...keywords.slice(0, 4), place].filter(Boolean).join(" ");
  try {
    const found = await fetchJson(
      `https://en.wikipedia.org/w/api.php?action=query&list=search&format=json&srnamespace=0&srlimit=5&srprop=snippet&srsearch=${encodeURIComponent(query)}`,
    );
    const year = new Date(now).getUTCFullYear();
    const hit = (found?.query?.search ?? []).find((h) => isEventArticle(h, { keywords, place, year }));
    return hit ? await pageSummary(hit.title, fetchJson) : null;
  } catch {
    return null;
  }
}

async function pageSummary(title, fetchJson) {
  try {
    const page = await fetchJson(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/ /g, "_"))}`);
    if (!page?.extract || page.type === "disambiguation") return null;
    return {
      topic: page.title ?? title,
      text: firstSentences(page.extract.replace(/\s+/g, " ").trim()),
      link: page.content_urls?.desktop?.page ?? `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, "_"))}`,
    };
  } catch {
    return null;
  }
}

// Adds the "Understand this story" layers to every briefing item.
export async function explain(items, eventMembers, { offline = false, fetchJson } = {}) {
  await Promise.all(
    items.map(async (item, i) => {
      const members = eventMembers[i] ?? [];
      item.reports = reports(members, item.summarySource?.link);
      item.uncertain = uncertainties(members);
      const topic = backgroundTopic(members, item.place);
      const background = offline
        ? null
        : (await wikipediaEvent(item, { fetchJson })) ?? (await wikipediaBackground(topic, { fetchJson }));
      if (background) item.background = background;
    }),
  );
  return items;
}
