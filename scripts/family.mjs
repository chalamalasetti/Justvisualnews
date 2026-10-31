// Public ingestion for "Near us" in For My Life (life.html): what changed in
// official New York City sources, ready for each reader's browser to match
// against the household details they chose to give. Writes public/data/family.json.
//
// Pilot geography: New York City (the five boroughs). Everywhere else gets an
// honest "not covered yet" on the page, never a pretend local edition.
//
// Separation of public and private: this script fetches public documents once,
// for everyone, and stores no personal data. Matching to a household happens in
// the reader's browser (public/family-lib.js); no profile is ever sent here, to
// the sources, or to any search form.
//
// Pipeline, per source in the registry below:
//   due?  →  safe fetch (allowlisted host, conditional request, bounded retries)
//         →  adapter.normalize (typed records; text kept as plain text)
//         →  validate (schema, dates, places; malformed records quarantined)
//         →  mergeSource (material change detection, versions, lineage, revalidation)
//         →  health (last check, last success, last content change, error class)
// A source that fails keeps its last good events with their dates, so the page
// shows them as stale instead of "nothing changed".

import { readFile, writeFile, rename } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { safeFetch, FetchError } from "./safe-fetch.mjs";
import { mergeSource } from "./family-change.mjs";
import { parseCsv } from "./household.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "public/data/family.json");
const FIXTURES = path.join(ROOT, "test/fixtures/family");
export const VERSION = 1;
export const TZ = "America/New_York";
const DAY = 864e5;

// ------------------------------------------------------------------ geography

// Canonical ids: borough codes, community districts as <borough><nn> (BK06),
// NWS forecast zones. The page offers exactly these, so matching never guesses.
export const BOROUGHS = {
  MN: { name: "Manhattan", county: "New York", cds: 12, zones: ["NYZ072"], parks: "M" },
  BX: { name: "Bronx", county: "Bronx", cds: 12, zones: ["NYZ073"], parks: "X" },
  BK: { name: "Brooklyn", county: "Kings", cds: 18, zones: ["NYZ075"], parks: "B" },
  QN: { name: "Queens", county: "Queens", cds: 14, zones: ["NYZ176", "NYZ178"], parks: "Q" },
  SI: { name: "Staten Island", county: "Richmond", cds: 3, zones: ["NYZ074"], parks: "R" },
};
export const ZONES = Object.fromEntries(Object.entries(BOROUGHS).flatMap(([b, v]) => v.zones.map((z) => [z, b])));
const BY_NAME = Object.fromEntries(Object.entries(BOROUGHS).flatMap(([b, v]) => [[v.name.toLowerCase(), b], [v.county.toLowerCase(), b]]));
export const boroughOf = (s) => BY_NAME[String(s ?? "").trim().toLowerCase()] ?? null;

export const PILOT = {
  id: "nyc",
  name: "New York City",
  scope: "The five boroughs: Manhattan, the Bronx, Brooklyn, Queens and Staten Island.",
  timezone: TZ,
  boroughs: Object.fromEntries(Object.entries(BOROUGHS).map(([k, v]) => [k, { name: v.name, cds: v.cds, zones: v.zones }])),
  // What R1 does not watch, said plainly on the Coverage tab.
  gaps: [
    "Public school calendars and school district notices: no machine-readable feed from the NYC Department of Education was found, so school dates are not covered.",
    "Library events (NYPL, Brooklyn and Queens libraries): their sites block automated reading or offer no public feed, so they are not covered.",
    "Trash, recycling and alternate side parking changes: these come from NYC 311, which needs a registered key, so they are not covered yet.",
    "Bus service changes: the MTA bus feed is not included yet; subway and Staten Island Railway alerts are.",
    "Street closures for construction: listed by block without community district, so they are left out to avoid guessing.",
    "Your exact bill: utility rate changes are the company's overall delivery revenue change approved by the Public Service Commission, not the change on any one plan or bill. PSEG Long Island (the Rockaways' electricity) is not regulated by the PSC and is not covered.",
    "Emergencies: this is not an emergency alert service. Use Notify NYC and Wireless Emergency Alerts for warnings.",
  ],
};

// ------------------------------------------------------------------ time

// "2026-11-01T09:00:00.000" in New York → "2026-11-01T09:00:00-05:00".
// Works across daylight-saving changes: the offset is looked up for that instant.
const offsetFmt = new Intl.DateTimeFormat("en-US", { timeZone: TZ, timeZoneName: "longOffset" });
export function offsetMinutes(ms) {
  const name = offsetFmt.formatToParts(new Date(ms)).find((p) => p.type === "timeZoneName")?.value ?? "GMT";
  const m = /GMT([+-])(\d{2}):?(\d{2})?/.exec(name);
  return m ? (m[1] === "-" ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3] ?? 0)) : 0;
}
const fmtOffset = (min) => `${min < 0 ? "-" : "+"}${String(Math.floor(Math.abs(min) / 60)).padStart(2, "0")}:${String(Math.abs(min) % 60).padStart(2, "0")}`;
export function localToIso(naive) {
  const m = /^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2})(?::(\d{2}))?)?/.exec(String(naive ?? ""));
  if (!m) return null;
  if (!m[2]) return m[1]; // a date with no time stays a date
  const wall = `${m[1]}T${m[2]}:${m[3] ?? "00"}`;
  const asUtc = Date.parse(`${wall}Z`);
  let off = offsetMinutes(asUtc);
  const off2 = offsetMinutes(asUtc - off * 60000);
  if (off2 !== off) off = off2;
  return `${wall}${fmtOffset(off)}`;
}
export const epochToIso = (s) => (Number.isFinite(Number(s)) && Number(s) > 0 ? localToIso(new Date(Number(s) * 1000 + offsetMinutes(Number(s) * 1000) * 60000).toISOString()) : null);

// ------------------------------------------------------------------ text

// Source text is untrusted. It is reduced to plain text and only ever shown as
// text (textContent on the page). Nothing in it can change a field, a rule or
// a permission: adapters copy only the fields they name.
export function plain(s, max = 280) {
  const t = String(s ?? "")
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&#8217;|&rsquo;/g, "’")
    .replace(/&#8216;|&lsquo;/g, "‘")
    .replace(/&#8220;|&ldquo;/g, "“")
    .replace(/&#8221;|&rdquo;/g, "”")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return t.length > max ? `${t.slice(0, max - 1).replace(/\s+\S*$/, "")}…` : t;
}
const httpsUrl = (u) => {
  try {
    const x = new URL(String(u ?? "").replace(/^http:\/\//, "https://"));
    return x.protocol === "https:" ? x.href : null;
  } catch {
    return null;
  }
};

// ------------------------------------------------------------------ adapters
// Each adapter: request(cursor) → URL, normalize(body, ctx) → records.
// Records: { key, sid, nativeId, type, title, excerpt, url, published, start,
//            end, dateKind, status, geo, facts, references?, withdrawn? }

const SOCRATA_TERMS = "NYC Open Data Terms of Use: public data, free to reuse with attribution; no endorsement implied.";
const NYS_TERMS = "data.ny.gov Terms of Use: public data, free to reuse with attribution.";

const ymd = (ms) => new Date(ms).toISOString().slice(0, 10);
const socrata = (host, id, params) => `https://${host}/resource/${id}.json?${new URLSearchParams(params).toString()}`;

const COMMUNITY_TYPES = ["Farmers Market", "Street Festival", "Single Block Festival", "Block Party", "Parade", "Plaza Event", "Plaza Partner Event", "Open Street Partner Event", "Athletic Race / Tour", "Open Culture"];

const ADAPTERS = {
  // National Weather Service active alerts for the city's forecast zones.
  nws: {
    request: () => `https://api.weather.gov/alerts/active?zone=${Object.keys(ZONES).join(",")}`,
    accept: "application/geo+json",
    normalize(body, { sid }) {
      const j = JSON.parse(body);
      if (!Array.isArray(j?.features)) throw new Error("no features array");
      return j.features
        .map((f) => f?.properties)
        .filter((p) => p && p.status === "Actual" && p.id)
        .map((p) => {
          const zones = (p.geocode?.UGC ?? []).filter((z) => ZONES[z]);
          return {
            key: `${sid}:${p.id}`,
            sid,
            nativeId: p.id,
            references: (p.references ?? []).map((r) => r.identifier).filter(Boolean),
            type: "disruption",
            title: plain(p.event, 120),
            excerpt: plain([p.description, p.instruction].filter(Boolean).join(" "), 320),
            url: `https://forecast.weather.gov/showsigwx.php?warnzone=${zones[0] ?? "NYZ072"}`,
            published: p.sent ?? null,
            start: p.onset ?? p.effective ?? null,
            end: p.ends ?? null,
            dateKind: "exact",
            status: p.messageType === "Cancel" ? "withdrawn" : "active",
            withdrawn: p.messageType === "Cancel",
            geo: { scope: "zone", zones, boroughs: [...new Set(zones.map((z) => ZONES[z]))] },
            facts: { event: plain(p.event, 120), severity: p.severity ?? "Unknown", urgency: p.urgency ?? "Unknown", certainty: p.certainty ?? "Unknown" },
            meta: { expires: p.expires ?? null, headline: plain(p.headline, 200) },
          };
        })
        .filter((r) => r.geo.zones.length);
    },
  },

  // MTA subway and Staten Island Railway alerts (GTFS-realtime as JSON).
  gtfsAlerts: {
    request: (src) => src.endpoint,
    accept: "application/json",
    normalize(body, { sid, now }) {
      const j = JSON.parse(body);
      if (!Array.isArray(j?.entity)) throw new Error("no entity array");
      const en = (t) => t?.translation?.find((x) => x.language === "en")?.text ?? t?.translation?.[0]?.text ?? "";
      return j.entity
        .filter((e) => e?.id && e.alert)
        .map((e) => {
          const a = e.alert;
          const m = a["transit_realtime.mercury_alert"] ?? {};
          const routes = [...new Set((a.informed_entity ?? []).map((x) => x.route_id).filter((r) => typeof r === "string" && /^[A-Z0-9]{1,3}$/.test(r)))].sort();
          const periods = (a.active_period ?? []).map((p) => ({ start: Number(p.start) || null, end: Number(p.end) || null })).filter((p) => p.start);
          // The period happening now, or the next one.
          const nowS = now / 1000;
          const next = periods.find((p) => !p.end || p.end > nowS) ?? periods.at(-1) ?? null;
          const kind = String(m.alert_type ?? "Alert");
          const planned = /^Planned|Boarding Change|Station Notice|Reduced Service|Extra Service|Weekend|Weekday/i.test(kind) || String(e.id).includes("planned_work");
          return {
            key: `${sid}:${e.id}`,
            sid,
            nativeId: e.id,
            type: planned ? "service_schedule_change" : "disruption",
            title: plain(en(a.header_text), 200),
            excerpt: plain(en(a.description_text), 280),
            url: "https://www.mta.info/alerts",
            published: epochToIso(m.created_at),
            start: next ? epochToIso(next.start) : null,
            end: next?.end ? epochToIso(next.end) : null,
            dateKind: "exact",
            status: "active",
            geo: { scope: "route", routes },
            facts: { alertType: kind, periods: periods.length, firstStart: periods[0] ? epochToIso(periods[0].start) : null, lastEnd: periods.at(-1)?.end ? epochToIso(periods.at(-1).end) : null },
          };
        })
        .filter((r) => r.title && r.geo.routes.length);
    },
  },

  // NYC permitted events: street closures, street fairs, parades, farmers markets.
  permits: {
    request: (src, { now }) => {
      const from = localToIso(new Date(now - offsetMinutes(now) * -60000).toISOString().slice(0, 16)).slice(0, 19);
      const to = ymd(now + src.windowDays * DAY);
      const types = COMMUNITY_TYPES.map((t) => `'${t.replace(/'/g, "''")}'`).join(",");
      return socrata("data.cityofnewyork.us", "tvpp-9vvx", {
        $where: `end_date_time >= '${from}' AND start_date_time < '${to}T00:00:00' AND (street_closure_type != 'N/A' OR event_type in (${types}))`,
        $order: "start_date_time,event_id",
        $limit: String(src.limit),
      });
    },
    accept: "application/json",
    normalize(body, { sid, src }) {
      const rows = JSON.parse(body);
      if (!Array.isArray(rows)) throw new Error("not an array");
      return rows
        .filter((r) => r?.event_id && r.start_date_time)
        .map((r) => {
          const b = boroughOf(r.event_borough);
          const cds = String(r.community_board ?? "")
            .split(/[,\s]+/)
            .map((n) => Number(n))
            .filter((n) => b && Number.isInteger(n) && n >= 1 && n <= BOROUGHS[b].cds)
            .map((n) => `${b}${String(n).padStart(2, "0")}`);
          const closure = r.street_closure_type && r.street_closure_type !== "N/A" ? plain(r.street_closure_type, 60) : null;
          const community = COMMUNITY_TYPES.includes(r.event_type);
          return {
            key: `${sid}:${r.event_id}`,
            sid,
            nativeId: String(r.event_id),
            type: community ? "community_opportunity" : "disruption",
            title: plain(r.event_name, 140),
            excerpt: plain(`${r.event_type ?? "Event"} at ${r.event_location ?? "a city location"}.${closure ? ` Street closure: ${closure}.` : ""}`, 280),
            url: "https://data.cityofnewyork.us/City-Government/NYC-Permitted-Event-Information/tvpp-9vvx",
            published: null,
            start: localToIso(r.start_date_time),
            end: localToIso(r.end_date_time),
            dateKind: "exact",
            status: "active",
            geo: { scope: cds.length ? "district" : "borough", boroughs: b ? [b] : [], cds },
            facts: { eventType: plain(r.event_type, 60), closure, location: plain(r.event_location, 160), agency: plain(r.event_agency, 60) },
          };
        })
        .filter((r) => r.geo.boroughs.length);
    },
    partial: (records, src) => records.length >= src.limit,
  },

  // NY Public Service Commission: approved changes to utility delivery rates.
  psc: {
    request: () => socrata("data.ny.gov", "ddrw-g9a6", { $order: "date_effective DESC", $limit: "200" }),
    accept: "application/json",
    normalize(body, { sid, now }) {
      const rows = JSON.parse(body);
      if (!Array.isArray(rows)) throw new Error("not an array");
      const since = ymd(now - 2 * 365 * DAY);
      return rows
        .map((r) => ({ r, provider: PROVIDER_OF(r.company) }))
        .filter(({ r, provider }) => provider && r.date_effective && r.date_effective.slice(0, 10) >= since)
        .map(({ r, provider }) => {
          const service = /gas/i.test(r.electric_gas) ? "gas" : "electric";
          const date = r.date_effective.slice(0, 10);
          const pct = /^-?\d+(\.\d+)?$/.test(String(r.change_percent ?? "").trim()) ? String(r.change_percent).trim() : null;
          const caseNo = plain(r.case, 40);
          const caseId = /(\d{2}-[A-Z]-\d{4})/.exec(caseNo)?.[1];
          return {
            key: `${sid}:${caseNo}|${service}|${date}`,
            sid,
            nativeId: `${caseNo}|${service}|${date}`,
            type: "tariff_change",
            title: `${PROVIDERS[provider].name} ${service} delivery rates`,
            excerpt: plain(r.comment, 200),
            url: caseId ? `https://documents.dps.ny.gov/public/MatterManagement/CaseMaster.aspx?MatterCaseNo=${caseId}` : "https://data.ny.gov/d/ddrw-g9a6",
            published: null,
            start: date,
            end: null,
            dateKind: "date",
            status: "enacted",
            geo: { scope: "provider", providers: [provider], boroughs: PROVIDERS[provider].boroughs },
            facts: { provider, service, changePercent: pct, changeMillions: plain(r.change_millions_of_dollars, 20) || null, case: caseNo },
          };
        });
    },
  },

  // A FRED graph CSV: the latest official observation, with the one before it.
  fred: {
    request: (src, { now }) => `https://fred.stlouisfed.org/graph/fredgraph.csv?id=${src.series}&cosd=${ymd(now - 800 * DAY)}`,
    accept: "text/csv",
    types: /csv|text\/plain|octet-stream/,
    normalize(body, { sid, src }) {
      const rows = parseCsv(body);
      if (!rows.length) throw new Error("no rows");
      const last = rows.at(-1);
      const prev = rows.at(-2) ?? null;
      const ago = rows.find((r) => r.date === `${Number(last.date.slice(0, 4)) - 1}${last.date.slice(4)}`) ?? null;
      const pct = (a, b) => (a && b ? (Math.round((a / b - 1) * 1000) / 10).toFixed(1) : null);
      return [
        {
          key: `${sid}:${src.series}`,
          sid,
          nativeId: src.series,
          type: "price_observation",
          title: src.label,
          excerpt: `${src.publisher}, ${src.dateMeans}.`,
          url: `https://fred.stlouisfed.org/series/${src.series}`,
          published: null,
          start: last.date,
          end: null,
          dateKind: "date",
          status: "observed",
          geo: { scope: "metro", boroughs: Object.keys(BOROUGHS) },
          facts: {
            series: src.series,
            kind: src.measure,
            unit: src.unit,
            date: last.date,
            value: String(last.value),
            prevDate: prev?.date ?? null,
            prevValue: prev ? String(prev.value) : null,
            yearAgoValue: ago ? String(ago.value) : null,
            changePct: pct(last.value, prev?.value),
            yoyPct: pct(last.value, ago?.value),
          },
        },
      ];
    },
  },
};

export const PROVIDERS = {
  coned: { name: "Con Edison", boroughs: ["MN", "BX", "BK", "QN", "SI"] },
  kedny: { name: "National Grid (Brooklyn, Staten Island, parts of Queens)", boroughs: ["BK", "SI", "QN"] },
  kedli: { name: "National Grid Long Island (including the Rockaways)", boroughs: ["QN"] },
};
function PROVIDER_OF(company) {
  const c = String(company ?? "");
  if (/consolidated edison|con ed/i.test(c) && !/orange/i.test(c)) return "coned";
  if (/KEDNY|Brooklyn Union|National Grid NY|KeySpan New York/i.test(c)) return "kedny";
  if (/KEDLI|KeySpan Long Island|National Grid Long Island/i.test(c)) return "kedli";
  return null;
}

// ------------------------------------------------------------------ registry
// The admin view of every source. Changing a source is a reviewed edit to this
// list (the git history is the audit trail). status "paused" stops fetching but
// keeps the evidence already gathered, and Coverage says so.

const FRED_TERMS = "Public US government data republished by FRED, Federal Reserve Bank of St. Louis. Store figures, credit the agency and FRED, link back.";
export const SOURCES = [
  {
    id: "nws-nyc",
    name: "Weather watches, warnings and advisories",
    publisher: "National Weather Service (NWS New York, Upton NY)",
    domain: "services",
    kind: "official_government",
    adapter: "nws",
    topics: ["weather", "safety"],
    geography: "NWS forecast zones for the five boroughs (Queens has two: north and south)",
    cadence: "as issued; the active list is replaced on every check",
    pollMinutes: 25,
    freshMinutes: 120,
    absenceEnds: true,
    terms: "https://www.weather.gov/disclaimer",
    permittedUses: "US government work, public domain. Show and store; credit the NWS.",
    attribution: "National Weather Service",
    retention: "Alert type, times, areas and a 320-character excerpt, until the alert ends.",
  },
  {
    id: "mta-subway",
    name: "Subway and Staten Island Railway service alerts",
    publisher: "Metropolitan Transportation Authority (MTA)",
    domain: "services",
    kind: "service_authority",
    adapter: "gtfsAlerts",
    endpoint: "https://api-endpoint.mta.info/Dataservice/mtagtfsfeeds/camsys%2Fsubway-alerts.json",
    topics: ["transit"],
    geography: "By subway line, citywide",
    cadence: "real time; a full list of current and planned alerts",
    pollMinutes: 25,
    freshMinutes: 120,
    absenceEnds: true,
    maxEvents: 260,
    terms: "https://www.mta.info/developers/terms-and-conditions",
    permittedUses: "Free MTA data feeds under the MTA developer terms: show with attribution, no endorsement implied.",
    attribution: "MTA",
    retention: "Lines, times, headline and a 280-character excerpt, while the alert is listed.",
  },
  {
    id: "nyc-permits",
    name: "Permitted street events and closures",
    publisher: "NYC Street Activity Permit Office, via NYC Open Data",
    domain: "services",
    kind: "municipality",
    adapter: "permits",
    windowDays: 10,
    limit: 2000,
    maxEvents: 400,
    topics: ["streets", "events", "markets"],
    geography: "Borough and community district (as given on the permit)",
    cadence: "updated daily by the city",
    pollMinutes: 360,
    freshMinutes: 2 * 1440,
    terms: "https://www.nyc.gov/home/terms-of-use.page",
    permittedUses: SOCRATA_TERMS,
    attribution: "NYC Open Data",
    retention: "Event name, type, place, times and closure type, until the event ends.",
  },
  {
    id: "psc-rates",
    name: "Approved utility delivery rate changes",
    publisher: "New York State Department of Public Service (PSC), via data.ny.gov",
    domain: "costs",
    kind: "official_government",
    adapter: "psc",
    topics: ["electricity", "gas"],
    geography: "By utility company service area",
    cadence: "updated when the Commission approves a rate case",
    pollMinutes: 1440,
    freshMinutes: 120 * 1440,
    terms: "https://data.ny.gov/terms-of-use",
    permittedUses: NYS_TERMS,
    attribution: "NYS Department of Public Service",
    retention: "Company, service, case number, effective date and the approved change, for two years.",
  },
  {
    id: "bls-nyc-gas",
    name: "Gasoline price, New York area",
    publisher: "U.S. Bureau of Labor Statistics, via FRED",
    domain: "costs",
    kind: "official_government",
    adapter: "fred",
    series: "APUS12A74714",
    label: "Regular gasoline, average price in the New York–Newark–Jersey City area",
    measure: "price",
    unit: "USD/gallon",
    dateMeans: "month the prices were collected",
    topics: ["fuel"],
    geography: "New York–Newark–Jersey City metro area",
    cadence: "monthly, about two weeks after the month ends",
    pollMinutes: 1440,
    freshMinutes: 75 * 1440,
    terms: "https://fred.stlouisfed.org/legal/",
    permittedUses: FRED_TERMS,
    attribution: "BLS, via FRED",
    retention: "The latest figures and the ones before, as published.",
  },
  {
    id: "bls-nyc-electric",
    name: "Electricity prices, New York area (price index)",
    publisher: "U.S. Bureau of Labor Statistics, via FRED",
    domain: "costs",
    kind: "official_government",
    adapter: "fred",
    series: "CUURA101SEHF01",
    label: "Electricity price index, New York–Newark–Jersey City area",
    measure: "index",
    unit: "index",
    dateMeans: "month the prices were collected",
    topics: ["electricity"],
    geography: "New York–Newark–Jersey City metro area",
    cadence: "monthly",
    pollMinutes: 1440,
    freshMinutes: 75 * 1440,
    terms: "https://fred.stlouisfed.org/legal/",
    permittedUses: FRED_TERMS,
    attribution: "BLS, via FRED",
    retention: "The latest figures and the ones before, as published.",
  },
  {
    id: "nyc-parks-events",
    name: "NYC Parks events, next 14 days",
    publisher: "NYC Department of Parks & Recreation, via NYC Open Data",
    domain: "community",
    kind: "municipality",
    adapter: "parks",
    limit: 1000,
    maxEvents: 300,
    topics: ["parks", "kids", "fitness", "arts", "nature", "learning"],
    geography: "By park, which gives the borough",
    cadence: "updated daily by NYC Parks",
    pollMinutes: 360,
    freshMinutes: 2 * 1440,
    terms: "https://www.nyc.gov/home/terms-of-use.page",
    permittedUses: SOCRATA_TERMS,
    attribution: "NYC Parks",
    retention: "Title, park, times, categories and a 280-character excerpt, until the event ends.",
  },
  {
    id: "nys-markets",
    name: "Farmers' markets in the five boroughs",
    publisher: "NYS Department of Agriculture and Markets, via data.ny.gov",
    domain: "community",
    kind: "official_government",
    adapter: "markets",
    topics: ["markets", "food"],
    geography: "By county (borough)",
    cadence: "updated a few times a year",
    pollMinutes: 1440,
    freshMinutes: 120 * 1440,
    maxEvents: 300,
    terms: "https://data.ny.gov/terms-of-use",
    permittedUses: NYS_TERMS,
    attribution: "NYS Department of Agriculture and Markets",
    retention: "Market name, place, season and hours as published.",
  },
].map((s) => ({ language: "en", timezone: TZ, credentials: "none (public, keyless)", owner: "JustVisualNews maintainers", onboarding: "active", status: "active", ...s }));

export const allowHosts = () => new Set(["api.weather.gov", "api-endpoint.mta.info", "data.cityofnewyork.us", "data.ny.gov", "fred.stlouisfed.org"]);

// ------------------------------------------------------------------ validation

const TYPES = new Set(["service_schedule_change", "disruption", "tariff_change", "price_observation", "policy_update", "education_deadline", "community_opportunity", "product_advisory", "industry_development", "correction"]);
const isoOk = (s) => s == null || (/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}:\d{2}([+-]\d{2}:\d{2}|Z|\.\d+Z?))?$/.test(s) && Number.isFinite(Date.parse(s.length === 10 ? `${s}T00:00:00Z` : s)));
export function validate(rec) {
  const problems = [];
  if (!rec || typeof rec !== "object") return ["not an object"];
  if (!rec.key || !rec.sid || !rec.nativeId) problems.push("missing id");
  if (!TYPES.has(rec.type)) problems.push(`unknown type ${rec.type}`);
  if (!rec.title) problems.push("no title");
  for (const f of ["start", "end", "published"]) if (!isoOk(rec[f])) problems.push(`bad ${f} date`);
  if (rec.url && !/^https:\/\//.test(rec.url)) problems.push("link is not https");
  if (!rec.geo || !rec.geo.scope) problems.push("no geography");
  return problems;
}

// ------------------------------------------------------------------ run

function healthOf(src, prevH, patch) {
  return { lastCheck: null, lastSuccess: null, lastChange: null, failures: 0, error: null, errorKind: null, etag: null, lastModified: null, count: 0, quarantined: 0, stats: null, ...prevH, ...patch };
}

export async function ingestSource(src, prev, { now, offline, fetchImpl, resolve, wait } = {}) {
  const prevEvents = prev?.events?.[src.id] ?? [];
  const prevH = prev?.sources?.find((s) => s.id === src.id)?.health ?? {};
  const iso = new Date(now).toISOString();
  const keep = (patch) => ({ events: prevEvents, health: healthOf(src, prevH, patch) });
  if (src.status === "paused") return keep({ state: "paused" });
  if (!offline && prevH.lastCheck && now - Date.parse(prevH.lastCheck) < src.pollMinutes * 60000 && prevH.state !== "degraded") {
    return keep({}); // not due yet: polite cadence
  }
  const adapter = ADAPTERS[src.adapter];
  let res;
  try {
    if (offline) res = { status: 200, text: await readFile(path.join(FIXTURES, `${src.id}.${src.adapter === "fred" ? "csv" : "json"}`), "utf8"), headers: new Headers() };
    else {
      res = await safeFetch(adapter.request(src, { now }), {
        allowHosts: allowHosts(),
        accept: adapter.accept,
        types: adapter.types,
        etag: prevH.etag,
        lastModified: prevH.lastModified,
        fetchImpl,
        resolve,
        wait,
      });
    }
  } catch (e) {
    const kind = e instanceof FetchError ? e.kind : "network";
    // Access denials and blocked destinations go to review; they are not retried.
    return keep({ lastCheck: iso, failures: (prevH.failures ?? 0) + 1, error: e.message.slice(0, 160), errorKind: kind, state: kind === "denied" || kind === "blocked" ? "review" : "degraded" });
  }
  if (res.status === 304) {
    // The source says nothing changed: a successful check, no new versions.
    return keep({ lastCheck: iso, lastSuccess: iso, failures: 0, error: null, errorKind: null, state: "ok", stats: { notModified: true } });
  }
  let records;
  try {
    records = adapter.normalize(res.text, { sid: src.id, src, now });
  } catch (e) {
    return keep({ lastCheck: iso, failures: (prevH.failures ?? 0) + 1, error: `could not read the document: ${e.message.slice(0, 120)}`, errorKind: "parse", state: "degraded" });
  }
  const good = [];
  let quarantined = 0;
  for (const r of records) (validate(r).length ? quarantined++ : good.push(r));
  // Parser drift: a source that suddenly returns nothing (or far less) after a
  // healthy run is kept as it was and flagged, not read as "everything ended".
  const before = prevH.count ?? 0;
  if (!src.absenceEnds && before >= 10 && good.length < before * 0.2) {
    return keep({ lastCheck: iso, failures: (prevH.failures ?? 0) + 1, error: `only ${good.length} records, down from ${before}: held for review`, errorKind: "drift", state: "degraded", quarantined });
  }
  const { events, stats } = mergeSource(prevEvents, good, { now, maxEvents: src.maxEvents ?? 200, absenceEnds: src.absenceEnds, partial: adapter.partial?.(good, src) });
  const changed = stats.new + stats.changed + stats.withdrawn > 0;
  return {
    events,
    health: healthOf(src, prevH, {
      lastCheck: iso,
      lastSuccess: iso,
      lastChange: changed ? iso : prevH.lastChange ?? iso,
      failures: 0,
      error: null,
      errorKind: null,
      state: "ok",
      etag: res.headers?.get?.("etag") ?? null,
      lastModified: res.headers?.get?.("last-modified") ?? null,
      count: good.length,
      quarantined,
      stats,
    }),
  };
}

async function previousFile(offline) {
  const site = (process.env.SITE_URL || "https://justvisualnews.vercel.app").replace(/\/$/, "");
  if (!offline) {
    try {
      const res = await fetch(`${site}/data/family.json`, { signal: AbortSignal.timeout(10000) });
      if (res.ok) return await res.json();
    } catch {}
  }
  try {
    return JSON.parse(await readFile(OUT, "utf8"));
  } catch {
    return null;
  }
}

// One run at a time across overlapping builds: a lease in Redis when it is set
// up. A build that doesn't get the lease republishes the last file unchanged, so
// two builds can never write diverging versions of the same change.
export async function lease(db, runId, seconds = 600) {
  if (!db) return { ok: true, release: async () => {} };
  try {
    const [got] = await db(["SET", "family:lease", runId, "NX", "EX", String(seconds)]);
    if (got !== "OK") return { ok: false, release: async () => {} };
    return {
      ok: true,
      release: async () => {
        try {
          const [cur] = await db(["GET", "family:lease"]);
          if (cur === runId) await db(["DEL", "family:lease"]);
        } catch {}
      },
    };
  } catch {
    return { ok: true, release: async () => {} }; // Redis down: carry on; versions are content-derived anyway
  }
}

export async function writeFamily({ offline = false, now = Date.now(), out = OUT, prev, fetchImpl, resolve, wait, db = null, sources = SOURCES, pause = (process.env.FAMILY_PAUSE ?? "").split(",").filter(Boolean) } = {}) {
  prev = prev === undefined ? await previousFile(offline) : prev;
  const runId = `${now}-${Math.random().toString(36).slice(2, 8)}`;
  const l = await lease(db, runId);
  if (!l.ok) {
    console.warn("family: another build holds the lease; republishing the last file unchanged");
    if (prev) await atomicWrite(out, prev);
    return prev;
  }
  try {
    const results = await Promise.all(
      sources.map((s) => (pause.includes(s.id) ? { ...s, status: "paused" } : s)).map((src) => ingestSource(src, prev, { now, offline, fetchImpl, resolve, wait }).then((r) => ({ src, ...r }))),
    );
    const data = {
      version: VERSION,
      updated: new Date(now).toISOString(),
      pilot: PILOT,
      sources: results.map(({ src, health }) => {
        const { endpoint, ...reg } = src;
        return { ...reg, health };
      }),
      events: Object.fromEntries(results.map(({ src, events }) => [src.id, events])),
    };
    for (const { src, health, events } of results) {
      const s = health.stats;
      console.log(`family ${src.id}: ${health.state ?? "?"}${health.error ? ` (${health.error})` : ""} · ${events.length} events${s && !s.notModified ? ` · new ${s.new}, changed ${s.changed}, unchanged ${s.unchanged}, revalidate ${s.revalidate}, dropped ${s.dropped}` : ""}${health.quarantined ? ` · quarantined ${health.quarantined}` : ""}`);
    }
    await atomicWrite(out, data);
    return data;
  } finally {
    await l.release();
  }
}

// Write to a temporary file, then rename: a crash mid-write never leaves half a file.
async function atomicWrite(out, data) {
  const tmp = `${out}.${process.pid}.tmp`;
  await writeFile(tmp, JSON.stringify(data) + "\n");
  await rename(tmp, out);
}

// Admin preview: `node scripts/family.mjs --preview <source id>` fetches one
// source and prints what would be extracted, without writing anything.
async function preview(id) {
  const src = SOURCES.find((s) => s.id === id);
  if (!src) throw new Error(`no source ${id}; known: ${SOURCES.map((s) => s.id).join(", ")}`);
  const r = await ingestSource({ ...src, pollMinutes: 0 }, null, { now: Date.now() });
  console.log(JSON.stringify({ health: r.health, sample: r.events.slice(0, 5) }, null, 2));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const i = process.argv.indexOf("--preview");
  const job = i > -1 ? preview(process.argv[i + 1]) : writeFamily({ offline: process.argv.includes("--fixtures") });
  job.catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
