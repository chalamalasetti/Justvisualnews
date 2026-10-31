// Official numbers behind "For My Life" (life.html): fuel, home energy,
// groceries/inflation and interest rates. Writes public/data/household.json.
//
// Only public, free, keyless sources: the St. Louis Fed's FRED graph CSVs,
// which republish US government series (EIA, BLS) and the Federal Reserve's own
// rates. These are public, non-personal numbers. Nothing about a reader's
// household is ever sent anywhere: the rules run in the browser (life-lib.js).
//
// The source registry below is the "admin" view of each source: publisher,
// cadence, how long a figure counts as fresh, what the dates mean, and how it
// may be used. A source that fails keeps its last good figure from the live
// site with its original retrieval time, so the page can say it's stale
// instead of pretending nothing changed.

import { readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "public/data/household.json");
const FIXTURES = path.join(ROOT, "test/fixtures/household");
const UA = "JustVisualNews/1.0 (+https://justvisualnews.vercel.app/about.html)";
const MAX_BYTES = 2_000_000;
const HISTORY_POINTS = 60;
export const VERSION = 1;

const FRED_TERMS = "Public US government data republished by FRED, Federal Reserve Bank of St. Louis. Store figures, credit the agency and FRED, link back.";

// kind: "price" (a level in money per unit), "index" (a price index, read as a
// year-over-year % change) or "rate" (a % interest rate).
export const SOURCES = [
  {
    id: "gas",
    series: "GASREGW",
    domain: "fuel",
    label: "Regular gasoline, US average pump price",
    publisher: "U.S. Energy Information Administration",
    kind: "price",
    unit: "USD/gallon",
    cadence: "weekly (Mondays)",
    freshDays: 10,
    jurisdiction: "US",
    dateMeans: "week the prices were surveyed",
  },
  {
    id: "diesel",
    series: "GASDESW",
    domain: "fuel",
    label: "Diesel, US average pump price",
    publisher: "U.S. Energy Information Administration",
    kind: "price",
    unit: "USD/gallon",
    cadence: "weekly (Mondays)",
    freshDays: 10,
    jurisdiction: "US",
    dateMeans: "week the prices were surveyed",
  },
  {
    id: "crude",
    series: "DCOILWTICO",
    domain: "fuel",
    label: "Crude oil (WTI), market price",
    publisher: "U.S. Energy Information Administration",
    kind: "price",
    unit: "USD/barrel",
    cadence: "daily close, published with a delay (not live)",
    freshDays: 7,
    jurisdiction: "US",
    dateMeans: "trading day of the closing price",
  },
  {
    id: "electricity",
    series: "APU000072610",
    domain: "energy",
    label: "Electricity, US city average price",
    publisher: "U.S. Bureau of Labor Statistics",
    kind: "price",
    unit: "USD/kWh",
    cadence: "monthly, about two weeks after the month ends",
    freshDays: 75,
    jurisdiction: "US",
    dateMeans: "month the prices were collected",
  },
  {
    id: "pipedgas",
    series: "APU000072620",
    domain: "energy",
    label: "Piped natural gas for homes, US city average price",
    publisher: "U.S. Bureau of Labor Statistics",
    kind: "price",
    unit: "USD/therm",
    cadence: "monthly, about two weeks after the month ends",
    freshDays: 75,
    jurisdiction: "US",
    dateMeans: "month the prices were collected",
  },
  {
    id: "food",
    series: "CUSR0000SAF11",
    domain: "groceries",
    label: "Food at home (groceries) price index, US",
    publisher: "U.S. Bureau of Labor Statistics",
    kind: "index",
    unit: "index",
    cadence: "monthly, about two weeks after the month ends",
    freshDays: 75,
    jurisdiction: "US",
    dateMeans: "month the prices were collected",
  },
  {
    id: "cpi",
    series: "CPIAUCSL",
    domain: "groceries",
    label: "All consumer prices (CPI), US",
    publisher: "U.S. Bureau of Labor Statistics",
    kind: "index",
    unit: "index",
    cadence: "monthly, about two weeks after the month ends",
    freshDays: 75,
    jurisdiction: "US",
    dateMeans: "month the prices were collected",
  },
  {
    id: "fed",
    series: "DFEDTARU",
    domain: "rates",
    label: "Federal Reserve policy rate (top of target range)",
    publisher: "Board of Governors of the Federal Reserve System",
    kind: "rate",
    unit: "%",
    cadence: "daily",
    freshDays: 7,
    jurisdiction: "US",
    dateMeans: "day the target was in force",
  },
  {
    id: "mortgage",
    series: "MORTGAGE30US",
    domain: "rates",
    label: "30-year fixed mortgage, average new-loan rate, US",
    publisher: "Freddie Mac",
    kind: "rate",
    unit: "%",
    cadence: "weekly (Thursdays)",
    freshDays: 10,
    jurisdiction: "US",
    dateMeans: "week of the lender survey",
  },
].map((s) => ({
  ...s,
  via: "FRED, Federal Reserve Bank of St. Louis",
  link: `https://fred.stlouisfed.org/series/${s.series}`,
  endpoint: `https://fred.stlouisfed.org/graph/fredgraph.csv?id=${s.series}`,
  sourceKind: "api",
  terms: FRED_TERMS,
  status: "active",
}));

// fredgraph.csv: a header row ("observation_date,ID" or "DATE,ID") then
// "YYYY-MM-DD,value" rows, with "." or "" for a missing value.
export function parseCsv(text) {
  const rows = [];
  for (const line of String(text).split(/\r?\n/).slice(1)) {
    const [date, raw] = line.split(",");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date ?? "")) continue;
    const value = Number(raw);
    if (raw == null || raw.trim() === "" || raw.trim() === "." || !Number.isFinite(value)) continue;
    rows.push({ date, value });
  }
  return rows.sort((a, b) => a.date.localeCompare(b.date));
}

const round = (n, places) => Math.round(n * 10 ** places) / 10 ** places;
const monthsBack = (iso, n) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() - n);
  return d.toISOString().slice(0, 10);
};
// The last observation on or before a date.
const onOrBefore = (rows, iso) => [...rows].reverse().find((r) => r.date <= iso) ?? null;

// Year-over-year % change at a given row, against the same month a year before.
function yoyAt(rows, i) {
  const at = rows[i];
  if (!at) return null;
  const ago = rows.find((r) => r.date === monthsBack(at.date, 12)) ?? null;
  return ago ? round((at.value / ago.value - 1) * 100, 1) : null;
}

// Turn a series' rows into the figures the rules use. Every figure carries an
// evidence id (source + observation date) so the page can cite it.
export function summarize(src, rows, retrievedAt) {
  if (!rows.length) return null;
  const last = rows.length - 1;
  const latest = rows[last];
  const previous = rows[last - 1] ?? null;
  const yearAgo = onOrBefore(rows, monthsBack(latest.date, 12));
  const ev = (r) => `ev_${src.id}_${r.date}`;
  const out = {
    id: src.id,
    retrievedAt,
    latest: { ...latest, evidence: ev(latest) },
    previous: previous && { ...previous, evidence: ev(previous) },
    yearAgo: yearAgo && yearAgo.date !== latest.date ? { ...yearAgo, evidence: ev(yearAgo) } : null,
    history: rows.slice(-HISTORY_POINTS),
  };
  if (src.kind === "index") {
    out.yoy = yoyAt(rows, last);
    out.prevYoy = yoyAt(rows, last - 1);
  }
  if (src.kind === "rate") {
    // When did the rate last move, and from what?
    for (let i = last; i > 0; i--) {
      if (rows[i].value !== rows[i - 1].value) {
        out.lastMove = { date: rows[i].date, from: rows[i - 1].value, to: rows[i].value, evidence: ev(rows[i]) };
        break;
      }
    }
  }
  out.hash = createHash("sha256").update(JSON.stringify(out.history)).digest("hex").slice(0, 16);
  return out;
}

async function fetchSeries(src, { offline, since }) {
  if (offline) return readFile(path.join(FIXTURES, `${src.series}.csv`), "utf8");
  // Fixed host, fixed path: the only URLs this fetches come from the registry above.
  const url = new URL(src.endpoint);
  if (url.protocol !== "https:" || url.hostname !== "fred.stlouisfed.org") throw new Error("blocked endpoint");
  url.searchParams.set("cosd", since);
  let lastErr;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(url, { headers: { "user-agent": UA, accept: "text/csv" }, redirect: "error", signal: AbortSignal.timeout(15000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const type = res.headers.get("content-type") ?? "";
      if (!/csv|text\/plain|octet-stream/.test(type)) throw new Error(`unexpected ${type}`);
      const text = await res.text();
      if (text.length > MAX_BYTES) throw new Error("too large");
      return text;
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr;
}

async function previousFile(offline) {
  const site = (process.env.SITE_URL || "https://justvisualnews.vercel.app").replace(/\/$/, "");
  if (!offline) {
    try {
      const res = await fetch(`${site}/data/household.json`, { signal: AbortSignal.timeout(10000) });
      if (res.ok) return await res.json();
    } catch {}
  }
  try {
    return JSON.parse(await readFile(OUT, "utf8"));
  } catch {
    return null;
  }
}

export async function writeHousehold({ offline = false, now = Date.now(), out = OUT } = {}) {
  const since = monthsBack(new Date(now).toISOString().slice(0, 10), 26);
  const retrievedAt = new Date(now).toISOString();
  const prev = await previousFile(offline);
  const results = await Promise.allSettled(SOURCES.map((s) => fetchSeries(s, { offline, since })));
  const series = {};
  const sources = [];
  SOURCES.forEach((src, i) => {
    const { endpoint, ...registry } = src;
    const r = results[i];
    const rows = r.status === "fulfilled" ? parseCsv(r.value) : [];
    const fig = rows.length ? summarize(src, rows, retrievedAt) : null;
    if (fig) {
      series[src.id] = fig;
      sources.push({ ...registry, lastSuccess: retrievedAt, failures: 0 });
      console.log(`household ${src.id}: ${fig.latest.value} ${src.unit} on ${fig.latest.date}${fig.yoy != null ? ` (${fig.yoy}% a year)` : ""}`);
    } else {
      const kept = prev?.series?.[src.id];
      const before = prev?.sources?.find((p) => p.id === src.id);
      if (kept) series[src.id] = kept;
      sources.push({ ...registry, lastSuccess: before?.lastSuccess ?? null, failures: (before?.failures ?? 0) + 1 });
      console.warn(`household ${src.id}: FAIL ${r.reason?.message ?? "no rows"}${kept ? ` (kept figure from ${kept.retrievedAt})` : ""}`);
    }
  });
  if (!Object.keys(series).length) {
    console.warn("household: no figures at all; leaving household.json untouched");
    return null;
  }
  const data = { version: VERSION, updated: retrievedAt, sources, series };
  await writeFile(out, JSON.stringify(data) + "\n");
  return data;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  writeHousehold({ offline: process.argv.includes("--fixtures") }).catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
