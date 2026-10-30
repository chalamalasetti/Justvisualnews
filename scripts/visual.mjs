// "Explain visually": up to four small pictures of a briefing event, each built
// only from sourced facts and credited, with no paid AI.
//   timeline  dated moments from Wikipedia's article, earlier days' coverage of the
//             same event (history.json), and today's first and latest reports
//   map       every country the outlets mention, pinned with the sentence that names it
//   numbers   the figures outlets report, as bars when several count the same thing
//   actors    the people and organisations named, joined when one sentence names both
//   compare   satellite views of the place before and after a flood, fire, quake or
//             storm, on the real dates the satellite passed (scripts/compare.mjs)
// A story only offers "Explain visually" when it has enough of these to be worth it.

import { cleanSummary, keywords } from "./briefing.mjs";
import { namesIn } from "./explain.mjs";
import { placesIn, COUNTRIES } from "./places.mjs";
import { beforeAfter } from "./compare.mjs";

const UA = "JustVisualNews/0.1 (+https://github.com/chalamalasetti/Justvisualnews)";
const NOTE_MAX = 170;
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const NOT_ACTORS = new Set([
  ...MONTHS,
  ..."Monday Tuesday Wednesday Thursday Friday Saturday Sunday Today Tonight Yesterday Breaking Live Update Updates Exclusive Analysis Opinion Photos Video Watch".split(" "),
  ...COUNTRIES,
  ..."US USA UK EU UN Britain England Scotland Wales Europe Africa Asia America".split(" "),
]);

const trim = (s, max = NOTE_MAX) => (s.length > max ? s.slice(0, max).replace(/\s+\S*$/, "") + "…" : s);

// Whole sentences, from a headline plus its cleaned feed description.
export function sentences(text) {
  return String(text ?? "")
    .split(/(?<=[.!?]["'’”)]*)\s+(?=["“‘(]?\p{Lu})/u)
    .map((s) => s.replace(/\s+/g, " ").trim())
    .filter((s) => s.length >= 12);
}

const memberSentences = (m) => [m.title, ...sentences(cleanSummary(m.summary, m.title))].filter(Boolean);

// ---------- Map ----------

// Each country the outlets name, with the sentence that first names it, credited.
// The event's own place comes first, then the countries most outlets mention.
export function mapPins(members, place) {
  const pins = new Map();
  for (const m of members) {
    for (const s of memberSentences(m)) {
      for (const country of placesIn(s)) {
        const pin = pins.get(country);
        if (pin) pin.outlets.add(m.source);
        else pins.set(country, { country, note: trim(s), source: m.source, link: m.link, outlets: new Set([m.source]) });
      }
    }
  }
  if (place && !pins.has(place)) return [];
  return [...pins.values()]
    .sort((a, b) => (b.country === place) - (a.country === place) || b.outlets.size - a.outlets.size)
    .slice(0, 6)
    .map(({ outlets, ...p }) => ({ ...p, main: p.country === place, outlets: outlets.size }));
}

// ---------- Numbers ----------

const MULT = { k: 1e3, thousand: 1e3, m: 1e6, million: 1e6, bn: 1e9, billion: 1e9, tn: 1e12, trillion: 1e12 };
const NUM_RE = /(?<![\p{L}\p{N}.,$£€-])([$£€])?(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)(?:\s?(%|per ?cent|bn|billion|tn|trillion|m|million|k|thousand))?(?![\p{L}\p{N}%])((?:\s+[\p{L}'’-]+){0,4})/gu;
const FILLER = new Set(["of", "the", "a", "an", "more", "than", "at", "in", "on", "to", "and", "or", "about", "around", "nearly", "almost", "over", "some", "other", "new", "were", "are", "was", "have", "has", "had", "been", "people's", "for", "with", "by", "from", "who", "that", "is", "be", "least", "most", "up", "down", "into", "across", "per"]);
// What happened to the people counted, so "25 died" is never set against "700,000 lost power".
const OUTCOMES = [
  ["dead", /^(died|dead|die|dies|killed|kills|kill|deaths?|perished|toll|fatalities|lives)$/],
  ["injured", /^(injur\w*|wounded|hurt)$/],
  ["missing", /^missing$/],
  ["displaced", /^(evacuat\w*|displaced|fled|homeless|flee\w*)$/],
  ["arrested", /^(arrest\w*|detain\w*|held)$/],
];
const PEOPLE_RE = /^(people|persons?|passengers?|civilians?|soldiers?|children|child|workers?|migrants?|residents?|patients?|students?|victims?|troops|fighters?|police|officers?|men|women|adults?|miners?|tourists?|fans?|pilgrims?|refugees?|staff|crew|hostages?|prisoners?|journalists?|others)$/i;
const outcomeOf = (words) => OUTCOMES.find(([, re]) => words.some((w) => re.test(w.toLowerCase())))?.[0] ?? null;
// A clause starts here, so what follows isn't the thing counted ("rises to 30 as storm heads…").
const BREAK = new Set(["as", "after", "when", "while", "since", "before", "but", "because", "if", "amid", "despite", "so"]);
const TIME_WORDS = /^(am|pm|a\.m|p\.m|gmt|bst|est|utc|years?\s+(?:ago|old)|year-old|-year-old|o'clock)$/i;
const SKIP_LABEL = new Set(["years", "year", "times", "time", "per", "percent"]);

const singular = (w) => w.replace(/(ies)$/, "y").replace(/(?<=[^s])s$/, "");

// The figures a sentence reports: "$500bn in tariffs", "14 people", "3.2%".
export function figuresIn(sentence) {
  const out = [];
  for (const m of sentence.matchAll(NUM_RE)) {
    const [whole, cur, num, unitRaw, tailRaw] = m;
    const unit = unitRaw?.toLowerCase().replace(/\s/g, "");
    const n = Number(num.replace(/,/g, ""));
    const before = sentence.slice(0, m.index).trimEnd().split(/\s+/).at(-1) ?? "";
    const tail = (tailRaw ?? "").trim().split(/\s+/).filter(Boolean);
    // Years, dates, times, ages, "Game 7" and "No 10" aren't quantities.
    if (!cur && !unit && n >= 1900 && n <= 2100 && !num.includes(",")) continue;
    if (MONTHS.some((mo) => before.startsWith(mo.slice(0, 3)) || tail[0]?.startsWith(mo.slice(0, 3)))) continue;
    if (!cur && !unit && /^(No|Number|Game|Act|Covid|Section|Article|Flight|Route|Level|Week|Day|Round|Stage|Part|Chapter|Season|Episode|Term|Category|Model|Version)$/i.test(before)) continue;
    if (tail[0] && (TIME_WORDS.test(tail[0]) || TIME_WORDS.test(tail.slice(0, 2).join(" ")))) continue;
    if (/^(aged|age)$/i.test(before) || /^-?year-old/.test(tail[0] ?? "")) continue;
    if (sentence[m.index + whole.length] === ":" || /^\d{1,2}:\d{2}/.test(sentence.slice(m.index + (cur?.length ?? 0)))) continue;
    const pct = unit === "%" || unit?.startsWith("per");
    // The thing counted is the next common noun ("14 people", "300 homes"), never a name.
    let label = pct ? "%" : tail.map((w) => w.replace(/[’']s$/, "").replace(/[^\p{L}-]/gu, "")).find((w) => w && !FILLER.has(w.toLowerCase())) ?? "";
    if (BREAK.has(label.toLowerCase())) label = "";
    if (label && label !== "%" && (!/^\p{Ll}/u.test(label) || label.length < 3)) label = "";
    const near = [...sentence.slice(0, m.index).trimEnd().split(/\s+/).slice(-4), ...tail];
    const outcome = pct || cur || (label && !PEOPLE_RE.test(label)) ? null : outcomeOf(near);
    // "kills at least 25", "death toll rises to 30": people, even unnamed.
    if (!label && outcome) label = "people";
    if (!label || SKIP_LABEL.has(label)) continue;
    const value = n * (MULT[unit] ?? 1);
    const display = `${cur ?? ""}${num}${pct ? "%" : unit ? (unit.length <= 2 ? unit : ` ${unit}`) : ""}`;
    const word = label.toLowerCase();
    out.push({ value, display, label: pct ? "%" : singular(word).replace(/^person$/, "people"), word, currency: cur ?? null, outcome });
  }
  return out;
}

// Figures grouped by what they count. When outlets give different values for the
// same thing (the death toll, say) they become bars side by side; the other
// figures become stat cards.
export function numbers(members) {
  const facts = [];
  for (const m of members) {
    for (const s of memberSentences(m)) {
      for (const f of figuresIn(s)) {
        if (facts.some((x) => x.display === f.display && x.label === f.label)) continue;
        facts.push({ ...f, note: trim(s, 140), source: m.source, link: m.link });
      }
    }
  }
  const groups = new Map();
  for (const f of facts) {
    const key = `${f.currency ?? ""}${f.label}|${f.outcome ?? ""}`;
    (groups.get(key) ?? groups.set(key, []).get(key)).push(f);
  }
  const bars = [...groups.values()]
    .filter((g) => g[0].label !== "%" && new Set(g.map((f) => f.source)).size >= 2 && new Set(g.map((f) => f.value)).size >= 2)
    .sort((a, b) => b.length - a.length)
    .slice(0, 2)
    .map((g) => ({ label: g[0].label, outcome: g[0].outcome, facts: g.slice(0, 5).sort((a, b) => b.value - a.value) }));
  const inBars = new Set(bars.flatMap((b) => b.facts));
  const stats = facts.filter((f, i) => !inBars.has(f) && facts.findIndex((x) => x.display === f.display) === i).slice(0, 4);
  return bars.length + stats.length >= 2 ? { bars, stats } : null;
}

// ---------- Actors ----------

const TITLES = /^(Prime|Minister|President|Chancellor|Secretary|General|Foreign|Defence|Defense|Home|Health|Justice|Finance|Interior|Senator|Sen|Rep|Governor|Gov|Mayor|Judge|Coach|Captain|Commissioner|Ambassador|Leader|Opposition|Deputy|Vice|Former|Ex|Sir|Dame|Dr|Mr|Mrs|Ms|Lord|Lady|King|Queen|Prince|Princess|Pope|Chief|Officer|Spokesperson|Spokesman|Spokeswoman|Premier|Speaker|Attorney|Supreme|State)$/;
// "Prime Minister Andrew Holness" is Andrew Holness.
export const bareName = (name) => {
  const words = name.split(" ");
  while (words.length > 1 && TITLES.test(words[0])) words.shift();
  return words.join(" ");
};

const isPlace = (name) => NOT_ACTORS.has(name) || (placesIn(name).length > 0 && name.split(" ").length === 1);

// The people and organisations most outlets name, and which of them a sentence names together.
export function actors(members) {
  const found = new Map();
  const together = new Map();
  for (const m of members) {
    for (const s of memberSentences(m)) {
      const names = [...new Set(namesIn(s).map(bareName).filter((n) => !isPlace(n) && !TITLES.test(n)))];
      for (const n of names) {
        const a = found.get(n) ?? found.set(n, { name: n, note: trim(s), source: m.source, link: m.link, outlets: new Set(), mentions: 0 }).get(n);
        a.outlets.add(m.source);
        a.mentions++;
      }
      for (let i = 0; i < names.length; i++)
        for (let j = i + 1; j < names.length; j++) {
          const key = [names[i], names[j]].sort().join("|");
          if (!together.has(key)) together.set(key, { note: trim(s), source: m.source, link: m.link });
        }
    }
  }
  // "Patterson" on its own is the same person as "Erin Patterson".
  for (const a of [...found.values()]) {
    const full = [...found.values()].find((b) => b !== a && b.name.split(" ").length > 1 && b.name.split(" ").includes(a.name));
    if (full) {
      for (const o of a.outlets) full.outlets.add(o);
      full.mentions += a.mentions;
      found.delete(a.name);
    }
  }
  const people = [...found.values()]
    .filter((a) => a.mentions >= 2 || a.name.includes(" "))
    .sort((a, b) => b.outlets.size - a.outlets.size || b.mentions - a.mentions)
    .slice(0, 6);
  if (people.length < 2) return null;
  const kept = new Set(people.map((a) => a.name));
  const resolve = (n) => (kept.has(n) ? n : people.find((a) => a.name.split(" ").includes(n))?.name);
  const links = [];
  for (const [key, l] of together) {
    const [a, b] = key.split("|").map(resolve);
    if (a && b && a !== b && !links.some((x) => (x.a === a && x.b === b) || (x.a === b && x.b === a))) links.push({ a, b, ...l });
  }
  return { people: people.map(({ outlets, mentions, ...a }) => ({ ...a, outlets: outlets.size })), links: links.slice(0, 8) };
}

// ---------- Timeline ----------

const MONTH_RE = MONTHS.join("|");
const DATE_RE = new RegExp(`\\b(?:(\\d{1,2}) (${MONTH_RE})|(${MONTH_RE})(?: (\\d{1,2}),?)?)? ?((?:1[6-9]|20)\\d\\d)\\b`);

// Sentences of a Wikipedia article that carry a date, oldest first: "In March 2019, …".
export function datedSentences(extract, { now = Date.now(), max = 4 } = {}) {
  const thisYear = new Date(now).getUTCFullYear();
  const out = [];
  for (const raw of sentences(String(extract ?? "").replace(/\s*\([^()]*\)/g, "").replace(/\n+/g, " "))) {
    const m = DATE_RE.exec(raw);
    if (!m) continue;
    const year = Number(m[5]);
    if (year > thisYear) continue;
    const month = m[2] ?? m[3];
    const dayNum = m[1] ?? m[4];
    const when = month ? `${year}-${String(MONTHS.indexOf(month) + 1).padStart(2, "0")}${dayNum ? `-${dayNum.padStart(2, "0")}` : ""}` : String(year);
    if (out.some((o) => o.when === when)) continue;
    out.push({ when, text: trim(raw, 180) });
  }
  // Spread across the article rather than the first few years it mentions.
  out.sort((a, b) => a.when.localeCompare(b.when));
  if (out.length <= max) return out;
  const step = (out.length - 1) / (max - 1);
  return Array.from({ length: max }, (_, i) => out[Math.round(i * step)]);
}

// Earlier days' photos of the same event, from the "then and now" history.
export function earlierCoverage(days, item, today) {
  const words = new Set(item.keywords ?? []);
  const out = [];
  for (const d of days ?? []) {
    if (d.date >= today || !item.place) continue;
    const hit = (d.places?.[item.place] ?? []).find((s) => keywords(s.title).filter((w) => words.has(w)).length >= 2);
    if (hit) out.push({ when: d.date, text: hit.title, source: hit.source, link: hit.link, kind: "earlier" });
    if (out.length >= 3) break;
  }
  return out.reverse();
}

export function timeline(item, { history = [], dated = [], background = null, now = Date.now() } = {}) {
  const members = item.members ?? [];
  const today = new Date(now).toISOString().slice(0, 10);
  const entries = dated.map((d) => ({ ...d, source: `Wikipedia: ${background.topic}`, link: background.link, kind: "background" }));
  entries.push(...earlierCoverage(history, item, today));
  const reported = members.filter((m) => m.published).sort((a, b) => a.published.localeCompare(b.published));
  const first = reported[0];
  const last = reported.at(-1);
  if (first) entries.push({ when: first.published, text: first.title, source: first.source, link: first.link, kind: "first" });
  if (item.revised) entries.push({ when: item.revised.at, text: `Headline changed. It was: “${item.revised.was}”`, source: item.sources?.[0]?.source, link: item.sources?.[0]?.link, kind: "revised" });
  if (last && last !== first && last.source !== first.source) entries.push({ when: last.published, text: last.title, source: last.source, link: last.link, kind: "latest" });
  // Only a timeline when there's a past to it, not just today's reports.
  const past = entries.filter((e) => e.kind === "background" || e.kind === "earlier");
  return past.length && entries.length >= 3 ? entries : null;
}

// ---------- Fetching ----------

async function getJson(url) {
  const res = await fetch(url, { headers: { "user-agent": UA, accept: "application/json" }, signal: AbortSignal.timeout(6000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

// The opening of a Wikipedia article as plain text (CC BY-SA, linked back).
export async function wikipediaText(title, { fetchJson = getJson } = {}) {
  try {
    const data = await fetchJson(
      `https://en.wikipedia.org/w/api.php?action=query&prop=extracts&explaintext=1&exsectionformat=plain&exchars=6000&redirects=1&format=json&titles=${encodeURIComponent(title)}`,
    );
    const page = Object.values(data?.query?.pages ?? {})[0];
    return page?.extract ?? "";
  } catch {
    return "";
  }
}

// Adds item.visual to each briefing item that has enough to show.
export async function visualize(items, { offline = false, fetchJson, fetchImage, history = [], archive = [], now = Date.now() } = {}) {
  await Promise.all(
    items.map(async (item) => {
      const members = item.members ?? [];
      const background = item.background ?? null;
      const dated = background && !offline ? datedSentences(await wikipediaText(background.topic, { fetchJson }), { now }) : [];
      const visual = {};
      const t = timeline(item, { history, dated, background, now });
      if (t) visual.timeline = t;
      const pins = mapPins(members, item.place);
      if (pins.length >= 2) visual.map = pins;
      const n = numbers(members);
      if (n) visual.numbers = n;
      const a = actors(members);
      if (a) visual.actors = a;
      const c = offline ? null : await beforeAfter(item, { fetchJson, fetchImage, now, archive, log: console.log }).catch(() => null);
      if (c) visual.compare = c;
      const kinds = Object.keys(visual).length;
      // A complex story: two kinds of picture, or one when several outlets are covering
      // it. A before-and-after is worth showing on its own.
      if (kinds >= 2 || (kinds === 1 && ((item.sourceCount ?? 1) >= 3 || c))) item.visual = visual;
    }),
  );
  return items;
}
