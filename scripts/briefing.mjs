// "Three-minute briefing": the day's ten most important distinct events, each
// with a photo, a short sourced summary and a line on why it matters. Writes
// public/data/briefing.json for the home page.
//
// No paid AI: events are found by grouping stories whose headlines share key
// words, ranked by how many outlets lead with them, and explained from the
// feeds' own short descriptions (always linked and attributed) plus plain rules.

import { writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { explain } from "./explain.mjs";
import { addStarters } from "./starter.mjs";
import { visualize } from "./visual.mjs";
import { loadArchive, writeArchive } from "./compare.mjs";
import { loadPrevious } from "./history.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "public/data/briefing.json");
const COUNT = 10;
const EXTRA = 20;
const WINDOW_MS = 36 * 60 * 60 * 1000;
const SUMMARY_MAX = 260;

// How much each section counts towards "understand today's world". Travel and
// food only fill in when there isn't enough news.
const CATEGORY_WEIGHT = { world: 1, business: 0.85, science: 0.75, tech: 0.75, nature: 0.75, sport: 0.45, culture: 0.45, travel: 0.1, food: 0.1 };
const CATEGORY_CAP = { world: 5, business: 2, tech: 2, science: 2, nature: 2, sport: 1, culture: 1, travel: 0, food: 0 };

const STOP = new Set(
  ("a an and are as at be been being but by can could did do does for from had has have he her his how i if in into is it its " +
    "just more most new news no not now of off on one or our out over says said she so than that the their them then there these " +
    "they this those to too two up us was we were what when where which who why will with would you your after amid about again " +
    "against all also back before being big first get gets got here year years day days week live latest update updates watch video " +
    "photos pictures review best people man woman report reports could may might make makes made top take takes story stories billion billions million millions trillion worth percent")
    .split(" "),
);

// Words that carry the event: lower-cased, no punctuation, no filler, light plural folding.
// Different outlets name the same thing differently.
const ALIASES = [
  [/\bfederal reserve\b/g, "fed"],
  [/\b(u\.?s\.?a?|united states|america)\b/g, "usa"],
  [/\b(u\.?k\.?|britain|united kingdom)\b/g, "uk"],
  [/\bquakes?\b/g, "earthquake"],
  [/\b(israeli)\b/g, "israel"],
  [/\b(ukrainian)\b/g, "ukraine"],
  [/\b(russian)\b/g, "russia"],
  [/\b(chinese)\b/g, "china"],
];

export function keywords(text) {
  let t = String(text ?? "").toLowerCase();
  for (const [re, to] of ALIASES) t = t.replace(re, to);
  return [
    ...new Set(
      t
        .replace(/['’]s\b/g, "")
        .replace(/[^\p{L}\p{N}\s-]/gu, " ")
        .split(/[\s-]+/)
        .filter((w) => w.length > 2 && !STOP.has(w) && !/^\d+$/.test(w))
        .map((w) => (w.length > 4 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w)),
    ),
  ];
}

function overlap(a, b) {
  let n = 0;
  for (const w of a) if (b.has(w)) n++;
  return n;
}

// Words in at most this many of the day's headlines are distinctive (a name, a
// place, a rare noun); words like "Trump", "China" or "election" are not.
const RARE_DF = 4;

// Two stories are the same event when their headlines share three key words,
// or two that are both distinctive. A shared country alone is never enough.
export function sameEvent(a, b, df = () => 1) {
  const shared = a.words.filter((w) => b.wordSet.has(w));
  return shared.length >= 3 || (shared.length >= 2 && shared.filter((w) => df(w) <= RARE_DF).length >= 2);
}

// Feed descriptions come with publisher boilerplate; drop it and keep whole sentences.
export function cleanSummary(summary, title = "") {
  let s = String(summary ?? "")
    .replace(/\s*(Continue reading|Read more|Read the full story|Keep reading)\b.*$/i, "")
    .replace(/\s*The post .* appeared first on .*$/i, "")
    .replace(/\s*\[(…|\.\.\.)\]\s*$/, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!s || s.toLowerCase() === title.toLowerCase()) return "";
  // Split after . ! or ? only when a new sentence starts, so "6.8" and "U.S. officials" stay whole.
  const sentences = s.split(/(?<=[.!?]["'’”)]*)\s+(?=["“‘(]?\p{Lu})/u);
  let out = "";
  for (const raw of sentences) {
    const sentence = raw.trim();
    if (!sentence) continue;
    if (out && (out + " " + sentence).length > SUMMARY_MAX) break;
    out = out ? `${out} ${sentence}` : sentence;
  }
  if (out.length > SUMMARY_MAX) out = out.slice(0, SUMMARY_MAX).replace(/\s+\S*$/, "") + "…";
  // A cut-off feed description with no full sentence reads badly; show nothing instead.
  return out.length >= 40 ? out : "";
}

// Plain-language reasons by topic. Written to stay true for any story they match.
const WHY = [
  [/\b(ceasefire|truce|peace talks?|peace deal|hostages?)\b/i, (p) => `Whether fighting${p} stops or resumes decides the safety of civilians and the stability of the wider region.`],
  [/\b(war|missiles?|drones?|airstrikes?|troops|invasion|shelling|bombing|offensive|military)\b/i, (p) => `Conflict${p} costs lives, forces families from their homes and can draw in other countries.`],
  [/\b(election|elections|vote|voters|polls?|ballot|referendum|runoff|candidate)\b/i, (p) => `Elections decide who governs${p} and which policies follow for years.`],
  [/\b(earthquake|flood(?:s|ing)?|hurricane|typhoon|cyclone|storm|wildfires?|tsunami|landslide|drought|heatwave|eruption)\b/i, (p) => `Disasters${p} put lives, homes, power and food supplies at risk, and recovery can take years.`],
  [/\b(interest rates?|central bank|federal reserve|fed|inflation|recession|gdp)\b/i, () => "Interest rates and prices shape what households pay for loans, rent and groceries."],
  [/\b(tariffs?|trade war|trade deal|sanctions?|exports?|imports?)\b/i, () => "Trade rules change prices for shoppers and costs for businesses across borders."],
  [/\b(oil|gas|opec|energy prices?|fuel)\b/i, () => "Energy costs feed into fuel bills, transport and the price of nearly everything else."],
  [/\b(stocks?|shares|markets?|wall street|dow|nasdaq|ftse|investors?)\b/i, () => "Market swings ripple into pensions, savings and companies' hiring plans."],
  [/\b(layoffs?|job cuts?|jobs|unemployment|strike|strikes|workers|union)\b/i, () => "Jobs and pay disputes show how working households are faring."],
  [/\b(ai|artificial intelligence|chatbots?|openai|chatgpt|gemini|anthropic)\b/i, () => "AI is reshaping how people work, learn and find information, and the rules for it are still being written."],
  [/\b(hack|hackers|cyber ?attack|data breach|ransomware)\b/i, () => "Cyber attacks can expose personal data and shut down services people rely on."],
  [/\b(climate|emissions|cop\d*|net zero|carbon|global warming)\b/i, () => "Climate choices made now shape heat, floods and costs for decades."],
  [/\b(outbreak|virus|pandemic|vaccines?|disease|cancer|hospital|nhs|health)\b/i, (p) => `Health decisions${p} affect who gets care and how quickly.`],
  [/\b(court|judge|ruling|trial|supreme court|lawsuit|verdict|convicted|sentenced)\b/i, () => "Court decisions can set rules that reach far beyond the people in the case."],
  [/\b(protests?|protesters|demonstrat\w+|riots?|unrest)\b/i, (p) => `Protests${p} show where public anger is building and can push governments to act.`],
  [/\b(migrants?|refugees?|asylum|border|deportation)\b/i, () => "Migration policy shapes the lives of millions of people and is a deciding issue in many elections."],
  [/\b(president|prime minister|government|parliament|congress|minister|senate|budget|policy|law)\b/i, (p) => `Government decisions${p} set the rules people live and do business by.`],
  [/\b(nasa|rocket|spacecraft|mars|moon|asteroid|telescope|satellite|orbit)\b/i, () => "Space missions test new technology and widen what we know about the universe."],
  [/\b(species|wildlife|extinct\w*|forest|ocean|biodiversity|pollution)\b/i, () => "Nature loss and pollution affect the food, water and air everyone depends on."],
];

const CATEGORY_WHY = {
  business: "Business moves like this affect prices, jobs and savings.",
  tech: "Technology changes like this reach the phones, apps and services people use every day.",
  science: "New findings like this change what we know and, in time, how we live.",
  nature: "What happens to the natural world affects food, water and weather for everyone.",
  sport: "One of the day's biggest talking points in sport.",
  culture: "One of the day's most talked-about moments in culture.",
};

export function whyItMatters(event) {
  const text = `${event.title} ${event.members.map((m) => m.title).join(" ")}`;
  const where = event.place ? ` in ${event.place}` : "";
  for (const [re, line] of WHY) if (re.test(text)) return line(where);
  if (CATEGORY_WHY[event.category]) return CATEGORY_WHY[event.category];
  const n = event.sources.length;
  return n > 1 ? `${n} newsrooms are leading with this, a sign it is one of the day's main stories.` : "One of the stories editors are putting first today.";
}

// Group stories into events. Stories are visited most important first, so each
// event is anchored on its strongest headline.
export function groupEvents(stories, now = Date.now()) {
  const pool = stories
    .filter((s) => s.image && s.title && (!s.published || now - Date.parse(s.published) < WINDOW_MS))
    .map((s) => {
      const words = keywords(s.title);
      return { ...s, words, wordSet: new Set(words) };
    })
    .sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99) || (b.published ?? "").localeCompare(a.published ?? ""));

  const counts = new Map();
  for (const s of pool) for (const w of s.words) counts.set(w, (counts.get(w) ?? 0) + 1);
  const df = (w) => counts.get(w) ?? 0;

  const events = [];
  for (const s of pool) {
    const home = events.find((e) => sameEvent(e.lead, s, df));
    if (home) home.members.push(s);
    else events.push({ lead: s, category: s.category, members: [s] });
  }
  return events;
}

function scoreEvent(e, now) {
  const sources = new Set(e.members.map((m) => m.source));
  // Top-of-feed placement from each outlet, counted once per outlet.
  const prominence = [...sources].reduce((sum, src) => {
    const best = Math.min(...e.members.filter((m) => m.source === src).map((m) => m.rank ?? 30));
    return sum + 1 / (1 + best * 0.6);
  }, 0);
  const newest = Math.max(...e.members.map((m) => (m.published ? Date.parse(m.published) : now - WINDOW_MS)));
  const hoursOld = (now - newest) / 3_600_000;
  const freshness = Math.max(0.35, 1 - hoursOld / 30);
  return (prominence + (sources.size - 1) * 0.8) * (CATEGORY_WEIGHT[e.category] ?? 0.4) * freshness;
}

// Ten events, most important first, with caps per section so the briefing keeps its breadth.
export function pickBriefing(stories, now = Date.now(), count = COUNT) {
  return pickEdition(stories, now, count).items;
}

// The default ten plus the next most important events, so a reader's own edition
// ("My daily edition") can swap in their interests and countries.
export function pickEdition(stories, now = Date.now(), count = COUNT, extraCount = EXTRA) {
  const events = groupEvents(stories, now)
    .map((e) => ({ ...e, score: scoreEvent(e, now) }))
    .sort((a, b) => b.score - a.score);

  const picked = [];
  for (const loosen of [1, 2, Infinity]) {
    for (const e of events) {
      if (picked.length >= count) break;
      if (picked.includes(e)) continue;
      const cap = loosen === Infinity ? Infinity : (CATEGORY_CAP[e.category] ?? 1) * loosen;
      if (picked.filter((p) => p.category === e.category).length >= cap) continue;
      picked.push(e);
    }
  }
  picked.sort((a, b) => b.score - a.score);
  const extra = events.filter((e) => !picked.includes(e)).slice(0, extraCount);
  return { items: picked.map((e) => describe(e)), extra: extra.map((e) => describe(e)) };
}

// Words that identify the event for "Follow this story": the ones several outlets
// use, else the lead headline's own.
export function eventKeywords(members) {
  const counts = new Map();
  for (const m of members) for (const w of m.words ?? keywords(m.title)) counts.set(w, (counts.get(w) ?? 0) + 1);
  const shared = [...counts].filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1]).map(([w]) => w);
  return (shared.length >= 2 ? shared : members[0]?.words ?? keywords(members[0]?.title)).slice(0, 6);
}

function describe(e) {
  const members = e.members;
  const lead = e.lead;
  // The photo and summary come from the best-placed story that has a usable description.
  const withSummary = members.map((m) => ({ m, summary: cleanSummary(m.summary, m.title) })).find((x) => x.summary);
  const sources = [];
  for (const m of members) {
    if (!sources.some((s) => s.source === m.source)) sources.push({ source: m.source, title: m.title, link: m.link });
  }
  const place = members.find((m) => m.place)?.place;
  const published = members.map((m) => m.published).filter(Boolean).sort();
  const event = { title: lead.title, members, category: e.category, place, sources };
  const item = {
    id: lead.id,
    title: lead.title,
    image: lead.image,
    ...(lead.color && { color: lead.color }),
    ...(lead.revised && { revised: lead.revised }),
    ...(lead.graphic && { graphic: true }),
    category: e.category,
    ...(place && { place }),
    summary: withSummary?.summary ?? "",
    summarySource: withSummary ? { source: withSummary.m.source, link: withSummary.m.link } : null,
    why: whyItMatters(event),
    sources: sources.slice(0, 6),
    sourceCount: sources.length,
    first: published[0] ?? null,
    latest: published.at(-1) ?? null,
    storyIds: members.map((m) => m.id).filter(Boolean),
    keywords: eventKeywords(members),
  };
  // Kept for explain.mjs but left out of the JSON.
  Object.defineProperty(item, "members", { value: members, enumerable: false });
  return item;
}

// Reading time in whole minutes: words at 230 a minute plus a few seconds per photo.
export function readingMinutes(items) {
  const words = items.reduce((n, i) => n + `${i.title} ${i.summary} ${i.why}`.split(/\s+/).length, 0);
  return Math.max(1, Math.round(words / 230 + (items.length * 4) / 60));
}

export async function writeBriefing(stories, { now = Date.now(), offline = false } = {}) {
  const { items, extra } = pickEdition(stories, now);
  if (!items.length) return null;
  const all = [...items, ...extra];
  await explain(all, all.map((i) => i.members), { offline });
  const archive = await loadArchive(offline);
  await visualize(all, { offline, now, history: await loadPrevious(offline), archive });
  await writeArchive(archive, all, now);
  addStarters(all);
  const briefing = { updated: new Date(now).toISOString(), minutes: readingMinutes(items), items, extra };
  await writeFile(OUT, JSON.stringify(briefing, null, 1) + "\n");
  console.log(`wrote the ${items.length}-event briefing (${briefing.minutes} min) and ${extra.length} more for personal editions:`);
  for (const [i, it] of items.entries()) {
    console.log(`  ${i + 1}. [${it.category}] ${it.title} · ${it.sourceCount} source(s)${it.summary ? "" : " · no summary"}`);
    // The grouped headlines, so a wrong merge is easy to spot in the build log.
    for (const s of it.sources.slice(1)) console.log(`       + ${s.source}: ${s.title}`);
    if (it.background) console.log(`       background: ${it.background.topic}`);
    if (it.visual) console.log(`       explain visually: ${Object.keys(it.visual).join(", ")}`);
    const c = it.visual?.compare;
    if (c) console.log(`       before ${c.before.date} (${c.before.sat}) / after ${c.after.date} (${c.after.sat}) at ${c.place.name}, ${c.place.country} via ${c.place.from}`);
    for (const u of it.uncertain ?? []) console.log(`       uncertain (${u.source}): ${u.text}`);
    if (it.starter?.fact) console.log(`       starter fact (${it.starter.fact.source}): ${it.starter.fact.text}`);
  }
  return briefing;
}
