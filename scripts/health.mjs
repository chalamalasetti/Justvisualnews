// Public ingestion for the Health tab of For My Life (life.html#health).
// Writes public/data/health.json: for EVERY condition in public/health-lib.js,
// a short "about" from MedlinePlus, the newest research reviews and trials from
// PubMed, studies recruiting volunteers from ClinicalTrials.gov, and health news
// and safety alerts from the FDA, CDC and WHO matched to each condition.
//
// Privacy: this file is the same for everyone. No reader's conditions are ever
// sent here or to the sources; the reader's browser picks out what it follows.
//
// Every source is free, keyless and run by a public body. Each fetch goes
// through scripts/safe-fetch.mjs (allowlisted hosts, size and time limits).
// A source that fails keeps its last good items, so a bad hour never blanks
// the page; per-condition lookups refresh every few hours, not every run.

import { readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { XMLParser } from "fast-xml-parser";
import { safeFetch } from "./safe-fetch.mjs";
import { plain } from "./family.mjs";
import { CONDITIONS, matchNews } from "../public/health-lib.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "public/data/health.json");
const FIXTURES = path.join(ROOT, "test/fixtures/health");
export const VERSION = 1;
const HOUR = 36e5;
const DAY = 24 * HOUR;
export const RESEARCH_EVERY = 6 * HOUR;
export const ABOUT_EVERY = 7 * DAY;
export const NEWS_DAYS = 60;

export const FEEDS = [
  { id: "fda-press", publisher: "US Food and Drug Administration (FDA)", name: "FDA press announcements", kind: "news", url: "https://www.fda.gov/about-fda/contact-fda/stay-informed/rss-feeds/press-releases/rss.xml" },
  { id: "fda-medwatch", publisher: "US Food and Drug Administration (FDA)", name: "FDA MedWatch safety alerts", kind: "safety", url: "https://www.fda.gov/about-fda/contact-fda/stay-informed/rss-feeds/medwatch/rss.xml" },
  { id: "fda-recalls", publisher: "US Food and Drug Administration (FDA)", name: "FDA recalls", kind: "safety", url: "https://www.fda.gov/about-fda/contact-fda/stay-informed/rss-feeds/recalls/rss.xml" },
  { id: "cdc-news", publisher: "Centers for Disease Control and Prevention (CDC)", name: "CDC newsroom", kind: "news", url: "https://tools.cdc.gov/api/v2/resources/media/132608.rss" },
  { id: "who-news", publisher: "World Health Organization (WHO)", name: "WHO news", kind: "news", url: "https://www.who.int/rss-feeds/news-english.xml" },
];

export const LOOKUPS = [
  { id: "medlineplus", publisher: "MedlinePlus, US National Library of Medicine", name: "MedlinePlus health topics", url: "https://medlineplus.gov/" },
  { id: "pubmed", publisher: "PubMed, US National Library of Medicine", name: "PubMed research reviews and trials", url: "https://pubmed.ncbi.nlm.nih.gov/" },
  { id: "clinicaltrials", publisher: "ClinicalTrials.gov, US National Library of Medicine", name: "Studies recruiting volunteers", url: "https://clinicaltrials.gov/" },
];

export const allowHosts = () => new Set([...FEEDS.map((f) => new URL(f.url).hostname), "wsearch.nlm.nih.gov", "eutils.ncbi.nlm.nih.gov", "clinicaltrials.gov"]);

const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: "@", textNodeName: "#text" });
const asArray = (v) => (v == null ? [] : Array.isArray(v) ? v : [v]);
const txt = (v) => (v == null ? "" : typeof v === "object" ? String(v["#text"] ?? "") : String(v));
const sha = (s) => createHash("sha1").update(s).digest("hex").slice(0, 12);
const isoDate = (s) => {
  const t = Date.parse(s);
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
};
const safeUrl = (u, host) => {
  try {
    const x = new URL(u);
    return x.protocol === "https:" && (!host || x.hostname === host || x.hostname.endsWith(`.${host}`)) ? x.href : null;
  } catch {
    return null;
  }
};

// ------------------------------------------------------------ parsers (pure)

export function parseFeed(xml, feed, { now = Date.now() } = {}) {
  const doc = parser.parse(xml);
  const items = asArray(doc?.rss?.channel?.item ?? doc?.feed?.entry);
  const out = [];
  for (const it of items) {
    // Some agency feeds still list http:// links; their sites all serve https.
    const raw = (typeof it.link === "object" ? it.link?.["@href"] ?? txt(it.link) : txt(it.link)) || txt(it.guid);
    const link = safeUrl(String(raw).trim().replace(/^http:\/\//i, "https://"));
    const title = plain(txt(it.title), 200);
    if (!link || !title) continue;
    const date = isoDate(txt(it.pubDate ?? it.published ?? it.updated ?? it["dc:date"]));
    if (date && now - Date.parse(date) > NEWS_DAYS * DAY) continue;
    out.push({ id: sha(link), sid: feed.id, kind: feed.kind, title, text: plain(txt(it.description ?? it.summary), 280), url: link, date });
  }
  if (items.length && !out.length) console.warn(`health ${feed.id}: ${items.length} items in the feed, none usable (first link ${String(txt(items[0]?.link)).slice(0, 80)}, date ${txt(items[0]?.pubDate)})`);
  return out.slice(0, 80);
}

export function parseMedline(xml, cond) {
  const doc = parser.parse(xml);
  const docs = asArray(doc?.nlmSearchResult?.list?.document);
  const field = (d, name) => txt(asArray(d.content).find((c) => c?.["@name"] === name));
  // The page we link to, or else a MedlinePlus topic whose title names the condition.
  const want = cond.name.replace(/\s*\(.*\)/, "").replace(/^After an? /i, "").toLowerCase();
  const pick = docs.find((d) => d["@url"] === cond.medline) ??
    docs.find((d) => /^https:\/\/medlineplus\.gov\/[a-z0-9]+\.html$/.test(d["@url"] ?? "") && plain(field(d, "title")).toLowerCase() === want);
  if (!pick) return null;
  const field1 = (name) => field(pick, name);
  const summary = plain(field1("FullSummary") || field1("snippet"), 2000);
  // The first two or three sentences, up to about 420 characters.
  let text = "";
  for (const s of summary.match(/[^.!?]+[.!?]+(\s|$)/g) ?? [summary]) {
    if ((text + s).length > 420 && text) break;
    text += s;
  }
  return { title: plain(field1("title"), 120), text: text.trim(), url: safeUrl(pick["@url"], "medlineplus.gov") ?? cond.medline };
}

const STUDY_TYPES = [
  ["Practice Guideline", "Guideline"],
  ["Guideline", "Guideline"],
  ["Meta-Analysis", "Meta-analysis"],
  ["Systematic Review", "Systematic review"],
  ["Randomized Controlled Trial", "Randomized trial"],
  ["Clinical Trial", "Clinical trial"],
  ["Review", "Review"],
];
export function parsePubmedSummary(json) {
  const r = json?.result ?? {};
  const out = {};
  for (const uid of asArray(r.uids)) {
    const a = r[uid];
    if (!a || !/^\d+$/.test(uid)) continue;
    const types = asArray(a.pubtype);
    out[uid] = {
      id: uid,
      title: plain(a.title, 220).replace(/\.$/, ""),
      journal: plain(a.fulljournalname || a.source, 100),
      date: /^\d{4}\/\d{2}\/\d{2}/.test(a.sortpubdate ?? "") ? a.sortpubdate.slice(0, 10).replace(/\//g, "-") : null,
      type: STUDY_TYPES.find(([t]) => types.includes(t))?.[1] ?? "Study",
      url: `https://pubmed.ncbi.nlm.nih.gov/${uid}/`,
    };
  }
  return out;
}

const PHASES = { EARLY_PHASE1: "Early phase 1", PHASE1: "Phase 1", PHASE2: "Phase 2", PHASE3: "Phase 3", PHASE4: "Phase 4", NA: null };
export function parseTrials(json) {
  return asArray(json?.studies).map((s) => {
    const p = s.protocolSection ?? {};
    const id = p.identificationModule?.nctId;
    if (!/^NCT\d{8}$/.test(id ?? "")) return null;
    const countries = asArray(p.contactsLocationsModule?.locations).map((l) => l.country).filter(Boolean);
    return {
      id,
      title: plain(p.identificationModule?.briefTitle, 200),
      phase: asArray(p.designModule?.phases).map((x) => PHASES[x]).filter(Boolean).join(" / ") || null,
      type: p.designModule?.studyType === "OBSERVATIONAL" ? "Observational study" : "Interventional study",
      updated: p.statusModule?.lastUpdatePostDateStruct?.date ?? null,
      sites: countries.length,
      usSites: countries.filter((c) => c === "United States").length,
      url: `https://clinicaltrials.gov/study/${id}`,
    };
  }).filter(Boolean);
}

// ------------------------------------------------------------ fetching

const pause = (ms) => new Promise((r) => setTimeout(r, ms));

function makeGet({ offline, fetchImpl, resolve }) {
  if (offline) {
    return async (url, fixture) => readFile(path.join(FIXTURES, fixture), "utf8");
  }
  const hosts = allowHosts();
  return async (url) => (await safeFetch(url, { allowHosts: hosts, fetchImpl, resolve, types: /json|xml|rss|atom|text\/plain/, attempts: 2, timeoutMs: 15000 })).text;
}

const PUBMED_FILTER = "(randomized controlled trial[pt] OR meta-analysis[pt] OR systematic review[pt] OR practice guideline[pt]) AND english[la] AND hasabstract";
const EUTILS = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils";

export const urls = {
  medline: (c) => `https://wsearch.nlm.nih.gov/ws/query?db=healthTopics&retmax=5&term=${encodeURIComponent(c.name.replace(/\s*\(.*\)/, "").replace(/^After an? /i, ""))}`,
  pubmedSearch: (c) => `${EUTILS}/esearch.fcgi?db=pubmed&retmode=json&retmax=3&sort=pub_date&datetype=pdat&reldate=180&tool=justvisualnews&term=${encodeURIComponent(`(${c.pubmed}) AND ${PUBMED_FILTER}`)}`,
  pubmedSummary: (ids) => `${EUTILS}/esummary.fcgi?db=pubmed&retmode=json&tool=justvisualnews&id=${ids.join(",")}`,
  trials: (c) => `https://clinicaltrials.gov/api/v2/studies?format=json&pageSize=3&filter.overallStatus=RECRUITING&sort=LastUpdatePostDate:desc&query.cond=${encodeURIComponent(c.trials)}`,
};

async function previousFile(offline) {
  const site = (process.env.SITE_URL || "https://justvisualnews.vercel.app").replace(/\/$/, "");
  if (!offline) {
    try {
      const res = await fetch(`${site}/data/health.json`, { signal: AbortSignal.timeout(10000) });
      if (res.ok) return await res.json();
    } catch {}
  }
  try {
    return JSON.parse(await readFile(OUT, "utf8"));
  } catch {
    return null;
  }
}

export async function writeHealth({ offline = false, now = Date.now(), out = OUT, prev, fetchImpl, resolve, get = makeGet({ offline, fetchImpl, resolve }), budgetMs = 120000, gap = offline ? 0 : 350, force = false } = {}) {
  const started = Date.now();
  const inBudget = () => Date.now() - started < budgetMs;
  if (prev === undefined) prev = await previousFile(offline);
  const nowIso = new Date(now).toISOString();
  const prevSources = Object.fromEntries((prev?.sources ?? []).map((s) => [s.id, s]));
  const sources = [];
  const ok = (meta, count) => sources.push({ ...meta, lastSuccess: nowIso, failures: 0, count });
  const fail = (meta, e) => {
    const b = prevSources[meta.id];
    sources.push({ ...meta, lastSuccess: b?.lastSuccess ?? null, failures: (b?.failures ?? 0) + 1, error: String(e?.message ?? e).slice(0, 160) });
    console.warn(`health ${meta.id}: FAIL ${e?.message ?? e}`);
  };

  // News feeds, all in parallel (six different hosts).
  const prevNews = prev?.news ?? [];
  const fresh = await Promise.all(FEEDS.map(async (f) => {
    try {
      const items = parseFeed(await get(f.url, `${f.id}.xml`), f, { now: offline ? Date.parse("2026-11-06T12:00:00Z") : now });
      ok({ id: f.id, publisher: f.publisher, name: f.name, url: f.url }, items.length);
      console.log(`health ${f.id}: ${items.length} items`);
      return items;
    } catch (e) {
      fail({ id: f.id, publisher: f.publisher, name: f.name, url: f.url }, e);
      return prevNews.filter((n) => n.sid === f.id);
    }
  }));
  const seen = new Set();
  const news = fresh.flat().filter((n) => !seen.has(n.id) && seen.add(n.id));
  news.sort((a, b) => String(b.date).localeCompare(String(a.date)));

  // Per-condition lookups, refreshed when due.
  const conditions = {};
  const stats = { medlineplus: [0, 0, null], pubmed: [0, 0, null], clinicaltrials: [0, 0, null] };
  const pendingSummaries = [];
  for (const [id, c] of Object.entries(CONDITIONS)) {
    const p = prev?.conditions?.[id] ?? {};
    const row = { about: p.about ?? null, aboutAt: p.aboutAt ?? null, research: p.research ?? [], trials: p.trials ?? [], retrievedAt: p.retrievedAt ?? null };
    conditions[id] = row;
    const dueAbout = force || !row.aboutAt || now - Date.parse(row.aboutAt) > ABOUT_EVERY;
    const dueResearch = force || !row.retrievedAt || now - Date.parse(row.retrievedAt) > RESEARCH_EVERY;
    if (!inBudget()) continue;
    if (dueAbout) {
      try {
        const about = parseMedline(await get(urls.medline(c), "medline.xml"), c);
        // A search that answered counts as checked, even with no matching page.
        Object.assign(row, { about: about?.text ? about : row.about, aboutAt: nowIso });
        stats.medlineplus[0]++;
      } catch (e) {
        stats.medlineplus[1]++;
        stats.medlineplus[2] = e;
      }
    }
    if (dueResearch) {
      let good = true;
      try {
        const ids = asArray(JSON.parse(await get(urls.pubmedSearch(c), "pubmed-search.json"))?.esearchresult?.idlist).filter((x) => /^\d+$/.test(x));
        pendingSummaries.push([id, ids]);
        stats.pubmed[0]++;
      } catch (e) {
        good = false;
        stats.pubmed[1]++;
        stats.pubmed[2] = e;
      }
      await pause(gap);
      try {
        row.trials = parseTrials(JSON.parse(await get(urls.trials(c), "trials.json")));
        stats.clinicaltrials[0]++;
      } catch (e) {
        good = false;
        stats.clinicaltrials[1]++;
        stats.clinicaltrials[2] = e;
      }
      if (good) row.retrievedAt = nowIso;
    }
  }
  // One PubMed summary call for every new id (fewer requests to NCBI).
  const allIds = [...new Set(pendingSummaries.flatMap(([, ids]) => ids))];
  if (allIds.length) {
    try {
      const sum = parsePubmedSummary(JSON.parse(await get(urls.pubmedSummary(allIds), "pubmed-summary.json")));
      for (const [id, ids] of pendingSummaries) {
        const list = ids.map((x) => sum[x]).filter((x) => x?.title);
        if (list.length || !ids.length) conditions[id].research = list;
      }
    } catch (e) {
      stats.pubmed[1]++;
      stats.pubmed[2] = e;
    }
  }
  for (const l of LOOKUPS) {
    const [good, bad, err] = stats[l.id];
    const meta = { id: l.id, publisher: l.publisher, name: l.name, url: l.url };
    if (bad && !good) fail(meta, err);
    else if (good) {
      ok(meta, good);
      if (bad) console.warn(`health ${l.id}: ${bad} lookups failed (${err?.message ?? err})`);
      console.log(`health ${l.id}: ${good} lookups`);
    } else sources.push({ ...meta, ...(prevSources[l.id] ? { lastSuccess: prevSources[l.id].lastSuccess, failures: prevSources[l.id].failures, count: prevSources[l.id].count } : { lastSuccess: null, failures: 0 }) });
  }

  const matches = matchNews(news);
  const used = new Set(Object.values(matches).flat());
  const data = {
    version: VERSION,
    updated: nowIso,
    sources,
    news: news.filter((n) => used.has(n.id)),
    matches,
    conditions,
  };
  const anything = data.news.length || Object.values(conditions).some((c) => c.about || c.research.length || c.trials.length);
  if (!anything) {
    console.warn("health: nothing from any source; leaving health.json untouched");
    return null;
  }
  await writeFile(out, JSON.stringify(data) + "\n");
  console.log(`health: ${data.news.length} matched news items, ${Object.keys(matches).length} conditions with news, ${Object.values(conditions).filter((c) => c.research.length).length} with research, ${Object.values(conditions).filter((c) => c.trials.length).length} with trials`);
  return data;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  writeHealth({ offline: process.argv.includes("--fixtures"), force: process.argv.includes("--force") }).catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
