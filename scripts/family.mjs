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
import { createHash } from "node:crypto";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { safeFetch, FetchError } from "./safe-fetch.mjs";
import { mergeSource } from "./family-change.mjs";
import { parseCsv } from "./household.mjs";
import { BOROUGHS, ZONES, PROVIDERS, STATES, productKinds } from "../public/family-lib.js";

export { BOROUGHS, ZONES, PROVIDERS };

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "public/data/family.json");
const FIXTURES = path.join(ROOT, "test/fixtures/family");
export const VERSION = 1;
export const TZ = "America/New_York";
const DAY = 864e5;

// ------------------------------------------------------------------ geography

// Canonical ids: borough codes, community districts as <borough><nn> (BK06),
// NWS forecast zones. The page offers exactly these, so matching never guesses.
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
    "Outside New York City: only severe and extreme weather alerts by state, the US gas price and product recalls. We place a ZIP code by its state, not its county or town, so alerts there are always \"may apply\".",
    "Outside the US: no sources yet, so other countries get a plain \"not covered yet\".",
    "Public school calendars and school district notices: no machine-readable feed from the NYC Department of Education was found, so school dates are not covered.",
    "Library events (NYPL, Brooklyn and Queens libraries): their sites block automated reading or offer no public feed, so they are not covered.",
    "Trash, recycling and alternate side parking changes: these come from NYC 311, which needs a registered key, so they are not covered yet.",
    "Bus service changes: the MTA bus feed is not included yet; subway and Staten Island Railway alerts are.",
    "Street closures for construction: listed by block without community district, so they are left out to avoid guessing.",
    "Your exact bill: utility rate changes are the company's overall delivery revenue change approved by the Public Service Commission, not the change on any one plan or bill. PSEG Long Island (the Rockaways' electricity) is not regulated by the PSC and is not covered.",
    "Electricity and piped-gas prices for the New York area: the BLS series for the area stop at December 2024, so only the citywide rate cases and overall New York-area prices are shown.",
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
// The wall-clock time in New York at an instant, as "YYYY-MM-DDTHH:MM:SS".
export const nyWall = (ms) => new Date(ms + offsetMinutes(ms) * 60000).toISOString().slice(0, 19);
export const epochToIso = (s) => (Number.isFinite(Number(s)) && Number(s) > 0 ? `${nyWall(Number(s) * 1000)}${fmtOffset(offsetMinutes(Number(s) * 1000))}` : null);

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

  // NWS severe and extreme alerts nationwide, placed by state from their UGC
  // codes (TXZ123, TXC453 → TX). Marine zones have no state prefix and drop out.
  nwsStates: {
    request: () => "https://api.weather.gov/alerts/active?status=actual&severity=Extreme,Severe",
    accept: "application/geo+json",
    normalize(body, { sid }) {
      const j = JSON.parse(body);
      if (!Array.isArray(j?.features)) throw new Error("no features array");
      return j.features
        .map((f) => f?.properties)
        .filter((p) => p && p.status === "Actual" && p.id && ["Severe", "Extreme"].includes(p.severity))
        .map((p) => {
          const ugc = (p.geocode?.UGC ?? []).filter((z) => /^[A-Z]{2}[ZC]\d{3}$/.test(z) && STATES[z.slice(0, 2)]);
          const zone = ugc.find((z) => z[2] === "Z");
          const county = ugc.find((z) => z[2] === "C");
          return {
            key: `${sid}:${p.id}`,
            sid,
            nativeId: p.id,
            references: (p.references ?? []).map((r) => r.identifier).filter(Boolean),
            type: "disruption",
            title: plain(p.event, 120),
            excerpt: plain(p.headline ?? p.description, 320),
            url: zone || county ? `https://forecast.weather.gov/showsigwx.php?${new URLSearchParams({ warnzone: zone ?? "", warncounty: county ?? "" })}` : "https://www.weather.gov/",
            published: p.sent ?? null,
            start: p.onset ?? p.effective ?? null,
            end: p.ends ?? p.expires ?? null,
            dateKind: "exact",
            status: p.messageType === "Cancel" ? "withdrawn" : "active",
            withdrawn: p.messageType === "Cancel",
            geo: { scope: "state", states: [...new Set(ugc.map((z) => z.slice(0, 2)))].sort(), boroughs: [] },
            facts: { event: plain(p.event, 120), severity: p.severity, urgency: p.urgency ?? "Unknown", certainty: p.certainty ?? "Unknown", areas: plain(p.areaDesc, 200) },
          };
        })
        .filter((r) => r.geo.states.length);
    },
  },

  // MTA subway and Staten Island Railway alerts (GTFS-realtime as JSON).
  gtfsAlerts: {
    request: (src) => src.endpoint,
    accept: "application/json",
    normalize(body, { sid, now, src }) {
      const j = JSON.parse(body);
      if (!Array.isArray(j?.entity)) throw new Error("no entity array");
      const en = (t) => t?.translation?.find((x) => x.language === "en")?.text ?? t?.translation?.[0]?.text ?? "";
      return j.entity
        .filter((e) => e?.id && e.alert)
        .map((e) => {
          const a = e.alert;
          const m = a["transit_realtime.mercury_alert"] ?? {};
          const routeOk = new RegExp(src.routeRe ?? "^[A-Z0-9]{1,3}$");
          const routes = [...new Set((a.informed_entity ?? []).map((x) => x.route_id).filter((r) => typeof r === "string" && routeOk.test(r)).map((r) => `${src.routePrefix ?? ""}${r}`))].sort();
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
            url: src.alertsUrl ?? "https://www.mta.info/alerts",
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
      const from = nyWall(now);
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
          // One permit can list several days or places, each as its own row.
          const id = `${r.event_id}|${String(r.start_date_time).slice(0, 16)}|${createHash("sha256").update(String(r.event_location ?? "")).digest("hex").slice(0, 8)}`;
          return {
            key: `${sid}:${id}`,
            sid,
            nativeId: id,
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

  // NYS farmers' markets in the five boroughs: a listing, with a season in words.
  markets: {
    request: () => socrata("data.ny.gov", "qq4h-8p86", { $where: "county in('Kings','Queens','New York','Bronx','Richmond')", $order: "market_name", $limit: "500" }),
    accept: "application/json",
    normalize(body, { sid }) {
      const rows = JSON.parse(body);
      if (!Array.isArray(rows)) throw new Error("not an array");
      return rows
        .filter((r) => r?.market_name && boroughOf(r.county))
        .map((r) => {
          const b = boroughOf(r.county);
          const id = `${plain(r.market_name, 120)}|${plain(r.market_location ?? r.address_line_1, 120)}`;
          // Only these fields are copied; contact names and phone numbers are not.
          return {
            key: `${sid}:${id}`,
            sid,
            nativeId: id,
            type: "community_opportunity",
            title: plain(r.market_name, 120),
            excerpt: plain(`${r.market_location ?? r.address_line_1 ?? ""}. ${r.operation_hours ?? ""}${r.operation_season ? `, ${r.operation_season}` : ""}.${r.snap_status === "Y" ? " Takes SNAP/EBT." : ""}`, 240),
            url: httpsUrl(r.market_link?.url) ?? "https://data.ny.gov/d/qq4h-8p86",
            published: null,
            start: null,
            end: null,
            // The season is free text ("July 18-November 21"): never turned into exact reminders.
            dateKind: "ambiguous",
            status: "listed",
            geo: { scope: "borough", boroughs: [b] },
            facts: { place: plain(r.market_location ?? r.address_line_1, 120), hours: plain(r.operation_hours, 80), season: plain(r.operation_season, 80), snap: r.snap_status === "Y", yearRound: r.operation_months_code === "YR" },
          };
        });
    },
  },

  // NYC Parks public events for the next 14 days. The park id's first letter
  // gives the borough (M, X, B, Q, R); events in places without a park id are
  // placed by their coordinates inside the city's published borough boundaries.
  parks: {
    request: (src) => socrata("data.cityofnewyork.us", "w3wp-dpdi", { $order: "starttime,guid", $limit: String(src.limit) }),
    lookups: { boroughs: () => socrata("data.cityofnewyork.us", "gthc-hcne", { $select: "boroname,simplify_preserve_topology(the_geom,0.0005) as g" }) },
    accept: "application/json",
    normalize(body, { sid, lookups }) {
      const rows = JSON.parse(body);
      if (!Array.isArray(rows)) throw new Error("not an array");
      const shapes = parseBoroughShapes(lookups?.boroughs);
      const PARK = Object.fromEntries(Object.entries(BOROUGHS).map(([b, v]) => [v.parks, b]));
      return rows
        .filter((r) => r?.guid && r.title && r.starttime)
        .map((r) => {
          const ids = String(r.parkids ?? "").split(/[,\s]+/).filter(Boolean);
          let b = ids.map((id) => PARK[id[0]]).find(Boolean) ?? null;
          if (!b && r.coordinates) {
            const [lat, lon] = String(r.coordinates).split(",").map(Number);
            b = boroughAt(shapes, lon, lat);
          }
          const cats = String(r.categories ?? "").split("|").map((c) => plain(c, 40)).filter(Boolean);
          return {
            key: `${sid}:${r.guid}`,
            sid,
            nativeId: String(r.guid),
            type: "community_opportunity",
            title: plain(r.title, 140),
            excerpt: plain(r.description, 280),
            url: httpsUrl(r.link?.url) ?? "https://www.nycgovparks.org/events",
            published: null,
            start: localToIso(r.starttime),
            end: localToIso(r.endtime),
            dateKind: "exact",
            status: "active",
            geo: { scope: "borough", boroughs: b ? [b] : [] },
            facts: { place: plain(r.parknames || r.location, 120), location: plain(r.location, 120), categories: cats, registration: httpsUrl(r.registration_url?.url), free: !/\$\d/.test(String(r.description ?? "")) },
          };
        })
        .filter((r) => r.geo.boroughs.length);
    },
    partial: (records, src) => records.length >= src.limit,
  },

  // AirNow air quality forecasts and the latest reading, by reporting area
  // (the pipe-delimited "reportingarea.dat" file the EPA publishes hourly).
  // Kept: every forecast and reading for the New York City area, and anywhere
  // else in the US only days forecast or measured at "Unhealthy for Sensitive
  // Groups" or worse, so the file stays small and every record means something.
  airnow: {
    ext: "dat",
    request: () => "https://files.airnowtech.org/airnow/today/reportingarea.dat",
    accept: "text/plain, */*",
    types: /text\/plain|octet-stream|binary/,
    normalize(body, { sid, src }) {
      const lines = String(body).split(/\r?\n/).filter((l) => l.includes("|"));
      if (lines.length < 10) throw new Error("too few lines");
      const best = new Map();
      for (const l of lines) {
        const c = l.split("|");
        if (c.length < 15) continue;
        const [issue, valid, time, tz, , type, primary, area, st, , , param, aqiRaw, cat, action, discussion] = c;
        if (primary !== "Y" || !["F", "O"].includes(type) || !STATES[st]) continue;
        const level = AQ_LEVELS.indexOf(cat);
        if (level < 0) continue;
        const local = src.localAreas.includes(`${area}|${st}`);
        if (!local && level < 2) continue;
        const date = mdyToIso(valid);
        if (!date) continue;
        const k = `${area}|${st}|${date}|${type}`;
        const aqi = /^\d+$/.test(aqiRaw) ? Number(aqiRaw) : null;
        const prev = best.get(k);
        if (prev && (prev.level > level || (prev.level === level && (prev.aqi ?? 0) >= (aqi ?? 0)))) continue;
        best.set(k, { area, st, date, type, time, tz, issue: mdyToIso(issue), param, aqi, level, cat, action: action === "Yes", discussion: plain(discussion, 280), local, agency: plain(c[16], 120) });
      }
      return [...best.values()].map((x) => ({
        key: `${sid}:${x.area}|${x.st}|${x.date}|${x.type}`,
        sid,
        nativeId: `${x.area}|${x.st}|${x.date}|${x.type}`,
        type: "disruption",
        title: `${x.type === "F" ? "Air quality forecast" : "Air quality now"}: ${x.cat} in ${plain(x.area, 80)}`,
        excerpt: x.discussion || `${x.param} is the main pollutant${x.aqi != null ? ` (AQI ${x.aqi})` : ""}.`,
        url: "https://www.airnow.gov/",
        published: x.issue,
        start: x.date,
        end: null,
        dateKind: "date",
        status: x.type === "F" ? "forecast" : "observed",
        geo: x.local ? { scope: "metro", states: [x.st], boroughs: Object.keys(BOROUGHS), area: plain(x.area, 80) } : { scope: "state", states: [x.st], boroughs: [], area: plain(x.area, 80) },
        facts: { kind: x.type === "F" ? "forecast" : "reading", area: plain(x.area, 80), state: x.st, date: x.date, pollutant: plain(x.param, 20), aqi: x.aqi != null ? String(x.aqi) : null, category: x.cat, level: x.level, actionDay: x.action, agency: x.agency },
      }));
    },
  },

  // FDA food recalls (openFDA enforcement reports) from the last 60 days. The
  // states come from the recall's own distribution text; "nationwide" means all.
  // The recalling firm is a business; nothing about any person is copied.
  openfda: {
    request: (src, { now }) => `https://api.fda.gov/food/enforcement.json?search=report_date:[${ymd(now - src.windowDays * DAY).replace(/-/g, "")}+TO+${ymd(now + DAY).replace(/-/g, "")}]&sort=report_date:desc&limit=${src.limit}`,
    accept: "application/json",
    normalize(body, { sid }) {
      const j = JSON.parse(body);
      if (!Array.isArray(j?.results)) throw new Error("no results array");
      return j.results
        .filter((r) => r?.recall_number && r.product_description)
        .map((r) => {
          const where = statesIn(r.distribution_pattern);
          const reason = plain(r.reason_for_recall, 300);
          const date = ymdOf(r.report_date);
          return {
            key: `${sid}:${r.recall_number}`,
            sid,
            nativeId: String(r.recall_number),
            type: "product_advisory",
            title: plain(`${r.recalling_firm ?? "A company"} recalls ${r.product_description}`, 200),
            excerpt: reason,
            url: "https://www.fda.gov/safety/recalls-market-withdrawals-safety-alerts",
            published: date,
            start: ymdOf(r.recall_initiation_date) ?? date,
            end: null,
            dateKind: "date",
            status: /terminated|completed/i.test(r.status ?? "") ? "ended" : "announced",
            geo: where.nationwide ? { scope: "national", states: [], nationwide: true, boroughs: Object.keys(BOROUGHS) } : { scope: "state", states: where.states, boroughs: where.states.includes("NY") ? Object.keys(BOROUGHS) : [] },
            facts: { classification: plain(r.classification, 20), reason, product: plain(r.product_description, 200), firm: plain(r.recalling_firm, 100), distribution: plain(r.distribution_pattern, 200), allergens: allergensIn(reason), baby: /\b(infant|baby|toddler|formula)\b/i.test(`${r.product_description} ${reason}`), reported: date, recallStatus: plain(r.status, 30) },
          };
        });
    },
  },

  // CPSC product recalls from the last 60 days, nationwide (they apply in New
  // York City too). Matching is by product kind only, so the page always says
  // "check your model" and never "your product is recalled".
  cpsc: {
    request: (src, { now }) => `https://www.saferproducts.gov/RestWebServices/Recall?format=json&RecallDateStart=${ymd(now - src.windowDays * DAY)}`,
    accept: "application/json",
    normalize(body, { sid }) {
      const rows = JSON.parse(body);
      if (!Array.isArray(rows)) throw new Error("not an array");
      return rows
        .filter((r) => r?.RecallNumber && r.Title)
        .map((r) => {
          const products = (r.Products ?? []).slice(0, 4).map((p) => ({ name: plain(p.Name, 160), type: plain(p.Type, 80), model: plain(p.Model, 80) || null, units: plain(p.NumberOfUnits, 30) || null }));
          return {
            key: `${sid}:${r.RecallNumber}`,
            sid,
            nativeId: String(r.RecallNumber),
            type: "product_advisory",
            title: plain(r.Title, 200),
            excerpt: plain(r.Description, 280),
            url: httpsUrl(r.URL) ?? "https://www.cpsc.gov/Recalls",
            published: localToIso(String(r.RecallDate ?? "").slice(0, 10)),
            start: String(r.RecallDate ?? "").slice(0, 10) || null,
            end: null,
            dateKind: "date",
            status: "announced",
            geo: { scope: "national", boroughs: Object.keys(BOROUGHS) },
            facts: { products, hazard: plain(r.Hazards?.[0]?.Name, 200), remedy: (r.RemedyOptions ?? []).map((o) => plain(o.Option, 30)).filter(Boolean), kinds: productKinds(`${r.Title} ${products.map((p) => `${p.name} ${p.type}`).join(" ")}`) },
          };
        });
    },
  },

  // Several FRED series in one graph CSV (one column each): one record per
  // series, each with its latest observation, the one before and a year ago.
  fredMany: {
    ext: "csv",
    request: (src, { now }) => `https://fred.stlouisfed.org/graph/fredgraph.csv?id=${src.items.map((i) => i.series).join(",")}&cosd=${ymd(now - 800 * DAY)}`,
    accept: "text/csv",
    types: /csv|text\/plain|octet-stream/,
    normalize(body, { sid, src }) {
      const cols = parseCsvColumns(body);
      const out = [];
      for (const item of src.items) {
        const rows = cols[item.series] ?? [];
        if (!rows.length) continue;
        out.push(fredRecord(sid, { ...src, ...item }, rows));
      }
      if (!out.length) throw new Error("no series in the file");
      return out;
    },
  },

  // A FRED graph CSV: the latest official observation, with the one before it.
  fred: {
    ext: "csv",
    request: (src, { now }) => `https://fred.stlouisfed.org/graph/fredgraph.csv?id=${src.series}&cosd=${ymd(now - 800 * DAY)}`,
    accept: "text/csv",
    types: /csv|text\/plain|octet-stream/,
    normalize(body, { sid, src }) {
      const rows = parseCsv(body);
      if (!rows.length) throw new Error("no rows");
      return [fredRecord(sid, src, rows)];
    },
  },
};

// One FRED series as a price observation: the latest value, the one before
// it and the value a year earlier (when there is one).
function fredRecord(sid, src, rows) {
  const last = rows.at(-1);
  const prev = rows.at(-2) ?? null;
  const ago = rows.find((r) => r.date === `${Number(last.date.slice(0, 4)) - 1}${last.date.slice(4)}`) ?? null;
  const pct = (a, b) => (a && b ? (Math.round((a / b - 1) * 1000) / 10).toFixed(1) : null);
  return {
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
    geo: src.scope === "national" ? { scope: "national", boroughs: [] } : { scope: "metro", boroughs: Object.keys(BOROUGHS) },
    facts: {
      series: src.series,
      kind: src.measure,
      item: src.item ?? null,
      unit: src.unit,
      date: last.date,
      value: String(last.value),
      prevDate: prev?.date ?? null,
      prevValue: prev ? String(prev.value) : null,
      yearAgoValue: ago ? String(ago.value) : null,
      changePct: pct(last.value, prev?.value),
      yoyPct: pct(last.value, ago?.value),
    },
  };
}

// A FRED graph CSV with one or more series columns → { series: [{date, value}] }.
export function parseCsvColumns(text) {
  const lines = String(text).split(/\r?\n/).filter(Boolean);
  const head = (lines.shift() ?? "").split(",").map((h) => h.trim());
  const cols = Object.fromEntries(head.slice(1).map((h) => [h, []]));
  for (const line of lines) {
    const cells = line.split(",");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(cells[0] ?? "")) continue;
    head.slice(1).forEach((h, i) => {
      const raw = cells[i + 1];
      const value = Number(raw);
      if (raw != null && raw.trim() !== "" && raw.trim() !== "." && Number.isFinite(value)) cols[h].push({ date: cells[0], value });
    });
  }
  for (const rows of Object.values(cols)) rows.sort((a, b) => a.date.localeCompare(b.date));
  return cols;
}

// AirNow's categories, lowest first.
export const AQ_LEVELS = ["Good", "Moderate", "Unhealthy for Sensitive Groups", "Unhealthy", "Very Unhealthy", "Hazardous"];
// "11/01/26" → "2026-11-01".
export function mdyToIso(s) {
  const m = /^(\d{2})\/(\d{2})\/(\d{2})$/.exec(String(s ?? "").trim());
  return m ? `20${m[3]}-${m[1]}-${m[2]}` : null;
}
// "20261021" → "2026-10-21".
const ymdOf = (s) => (/^\d{8}$/.test(String(s ?? "")) ? `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}` : null);

// States named in a recall's distribution text ("Distributed in NY, NJ and
// Pennsylvania", "nationwide", "all 50 states").
const STATE_BY_NAME = Object.fromEntries(Object.entries(STATES).map(([k, v]) => [v.toLowerCase(), k]));
export function statesIn(text) {
  const t = String(text ?? "");
  if (/nation\s*-?\s*wide|all 50 states|throughout the (us|u\.s\.|united states)|across the (us|u\.s\.|united states)|\bUSA?\b(?! and)(?!\s*territor)/i.test(t) && !/\b(only|limited to)\b/i.test(t)) return { nationwide: true, states: [] };
  const found = new Set();
  for (const [name, code] of Object.entries(STATE_BY_NAME)) if (new RegExp(`\\b${name.replace(/\./g, "\\.")}\\b`, "i").test(t)) found.add(code);
  for (const m of t.matchAll(/\b([A-Z]{2})\b/g)) if (STATES[m[1]] && !["IN", "OR", "ME", "OK", "HI"].includes(m[1])) found.add(m[1]);
  // Two-letter codes that are also words count only in a list ("IN, OH, MI").
  for (const m of t.matchAll(/(?:^|[,;(]\s*|\band\s+)(IN|OR|ME|OK|HI)(?=\s*(?:[,;.)]|and\b|$))/g)) found.add(m[1]);
  // "Washington, DC" is not Washington State.
  if (found.has("WA") && /washington,?\s*d\.?\s*c/i.test(t) && !/washington state|\bWA\b|washington(?!,?\s*d\.?\s*c)/i.test(t)) found.delete("WA");
  // "Virginia" inside "West Virginia" is not Virginia.
  if (found.has("VA") && !/(?<!west )virginia|\bVA\b/i.test(t)) found.delete("VA");
  return { nationwide: false, states: [...found].sort() };
}

// The major food allergens named as undeclared in a recall reason.
export const ALLERGEN_WORDS = {
  peanut: /peanut/i,
  treenut: /tree nut|almond|cashew|walnut|pecan|pistachio|hazelnut|macadamia|coconut/i,
  milk: /\bmilk|dairy|whey|casein|lactose/i,
  egg: /\beggs?\b/i,
  wheat: /wheat|gluten/i,
  soy: /\bsoy/i,
  fish: /\bfish|anchov|salmon|tuna|cod\b/i,
  shellfish: /shellfish|shrimp|crab|lobster|crustacean/i,
  sesame: /sesame/i,
};
export function allergensIn(reason) {
  const t = String(reason ?? "");
  if (!/undeclared|allergen|not declared|may contain/i.test(t)) return [];
  return Object.entries(ALLERGEN_WORDS).filter(([, re]) => re.test(t)).map(([k]) => k);
}

// Borough polygons from NYC Open Data, as [{ b, rings: [[lon, lat], ...][] }].
export function parseBoroughShapes(text) {
  try {
    const rows = JSON.parse(text ?? "[]");
    return rows
      .map((r) => ({ b: boroughOf(r.boroname), geom: r.g ?? r.the_geom }))
      .filter((r) => r.b && r.geom?.coordinates)
      .map(({ b, geom }) => ({ b, polys: geom.type === "Polygon" ? [geom.coordinates] : geom.coordinates }));
  } catch {
    return [];
  }
}
function inRing(ring, x, y) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
export function boroughAt(shapes, lon, lat) {
  if (!Number.isFinite(lon) || !Number.isFinite(lat)) return null;
  for (const { b, polys } of shapes ?? []) {
    for (const [outer, ...holes] of polys) if (inRing(outer, lon, lat) && !holes.some((h) => inRing(h, lon, lat))) return b;
  }
  return null;
}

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
    id: "nws-us",
    name: "Severe weather alerts by state (outside New York City)",
    publisher: "National Weather Service",
    domain: "services",
    kind: "official_government",
    adapter: "nwsStates",
    topics: ["weather", "safety"],
    geography: "Every US state and territory; placed by state, not county",
    cadence: "as issued; the active list is replaced on every check",
    pollMinutes: 25,
    freshMinutes: 120,
    absenceEnds: true,
    maxEvents: 500,
    maxBytes: 12_000_000,
    terms: "https://www.weather.gov/disclaimer",
    permittedUses: "US government work, public domain. Show and store; credit the NWS.",
    attribution: "National Weather Service",
    retention: "Alert type, severity, times, listed areas and the headline, until the alert ends.",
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
    id: "bls-nyc-cpi",
    name: "Consumer prices, New York area",
    publisher: "U.S. Bureau of Labor Statistics, via FRED",
    domain: "costs",
    kind: "official_government",
    adapter: "fred",
    series: "CUURA101SA0",
    label: "Consumer prices (all items), New York–Newark–Jersey City area",
    measure: "index",
    unit: "index",
    dateMeans: "month the prices were collected",
    topics: ["prices"],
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
    id: "eia-us-gas",
    name: "Gasoline price, United States",
    publisher: "U.S. Energy Information Administration, via FRED",
    domain: "costs",
    kind: "official_government",
    adapter: "fred",
    series: "GASREGW",
    scope: "national",
    label: "Regular gasoline, US average retail price",
    measure: "price",
    unit: "USD/gallon",
    dateMeans: "week the prices were collected",
    topics: ["fuel"],
    geography: "United States",
    cadence: "weekly, on Mondays",
    pollMinutes: 720,
    freshMinutes: 14 * 1440,
    terms: "https://fred.stlouisfed.org/legal/",
    permittedUses: FRED_TERMS,
    attribution: "EIA, via FRED",
    retention: "The latest figures and the ones before, as published.",
  },
  {
    id: "bls-us-groceries",
    name: "Grocery prices, US city average",
    publisher: "U.S. Bureau of Labor Statistics, via FRED",
    domain: "costs",
    kind: "official_government",
    adapter: "fredMany",
    scope: "national",
    measure: "price",
    dateMeans: "month the prices were collected",
    items: [
      { series: "APU0000708111", item: "eggs", label: "Eggs, grade A large, per dozen", unit: "USD/dozen" },
      { series: "APU0000709112", item: "milk", label: "Milk, whole, per gallon", unit: "USD/gallon" },
      { series: "APU0000702111", item: "bread", label: "Bread, white, per pound", unit: "USD/lb" },
      { series: "APU0000706111", item: "chicken", label: "Chicken, whole, per pound", unit: "USD/lb" },
      { series: "APU0000703112", item: "beef", label: "Ground beef, 100% beef, per pound", unit: "USD/lb" },
      { series: "APU0000711211", item: "bananas", label: "Bananas, per pound", unit: "USD/lb" },
    ],
    topics: ["groceries", "prices"],
    geography: "United States (city average)",
    cadence: "monthly, about two weeks after the month ends",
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
  {
    id: "cpsc-recalls",
    name: "Product recalls, last 60 days",
    publisher: "U.S. Consumer Product Safety Commission (CPSC)",
    domain: "things",
    kind: "official_government",
    adapter: "cpsc",
    windowDays: 60,
    maxEvents: 300,
    topics: ["recalls", "safety"],
    geography: "United States (recalls apply nationwide)",
    cadence: "several recalls a week, usually on Thursdays",
    pollMinutes: 720,
    freshMinutes: 3 * 1440,
    terms: "https://www.cpsc.gov/Recalls/CPSC-Recalls-Application-Program-Interface-API-Information",
    permittedUses: "US government work, public domain. Show and store; link to the official recall notice.",
    attribution: "U.S. Consumer Product Safety Commission",
    retention: "Recall title, products, hazard, remedy and a 280-character excerpt, for 60 days.",
  },
].map((s) => ({ language: "en", timezone: TZ, credentials: "none (public, keyless)", owner: "JustVisualNews maintainers", onboarding: "active", status: "active", ...s }));

export const allowHosts = () => new Set(["www.saferproducts.gov", "api.weather.gov", "api-endpoint.mta.info", "data.cityofnewyork.us", "data.ny.gov", "fred.stlouisfed.org"]);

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
    return { ...keep({}), notDue: true }; // not due yet: polite cadence
  }
  const adapter = ADAPTERS[src.adapter];
  let res;
  try {
    if (offline) res = { status: 200, text: await readFile(path.join(FIXTURES, `${src.id}.${adapter.ext ?? "json"}`), "utf8"), headers: new Headers() };
    else {
      res = await safeFetch(adapter.request(src, { now }), {
        allowHosts: allowHosts(),
        accept: adapter.accept,
        types: adapter.types,
        etag: prevH.etag,
        lastModified: prevH.lastModified,
        maxBytes: src.maxBytes,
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
  // Reference data some adapters need (borough boundaries). A failed lookup
  // only narrows what can be placed; it never stops the source.
  const lookups = {};
  for (const [name, url] of Object.entries(adapter.lookups ?? {})) {
    try {
      lookups[name] = offline
        ? await readFile(path.join(FIXTURES, `${src.id}.${name}.json`), "utf8")
        : (await safeFetch(url(src, { now }), { allowHosts: allowHosts(), accept: "application/json", fetchImpl, resolve, wait })).text;
    } catch {}
  }
  let records;
  try {
    records = adapter.normalize(res.text, { sid: src.id, src, now, lookups });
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
    for (const { src, health, events, notDue } of results) {
      if (notDue) {
        console.log(`family ${src.id}: not due (checked ${health.lastCheck}) · ${events.length} events kept`);
        continue;
      }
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
