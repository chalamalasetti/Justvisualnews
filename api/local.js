// Local news and weather for a US zip code, all from free sources that need no key:
//   zip → town         api.zippopotam.us
//   forecast           Open-Meteo (yesterday, today and tomorrow, hour by hour)
//   air and pollen     Open-Meteo air quality (its pollen forecast only covers Europe)
//   alerts, text       National Weather Service, api.weather.gov
//   news               Bing News and Google News searches for the town, as RSS
//
//   GET /api/local?zip=94103 → { place, weather, air, alerts, nws, news }
//
// Every part is fetched at once and fails on its own: a slow news search still
// leaves the weather, and the other way round. The CDN keeps each zip for 10 minutes.

import { XMLParser } from "fast-xml-parser";

const TIMEOUT_MS = 7000;
const MAX_NEWS = 30;
const MAX_NEWS_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const OG_LOOKUPS = 8;
const UA = "JustVisualNews/0.1 (+https://justvisualnews.vercel.app; github.com/chalamalasetti/Justvisualnews)";

const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: "@", textNodeName: "#text" });
const asArray = (v) => (v == null ? [] : Array.isArray(v) ? v : [v]);
const text = (v) => (v == null ? "" : typeof v === "object" ? String(v["#text"] ?? "") : String(v));
const stripHtml = (s) =>
  s.replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/\s+/g, " ").trim();

export const validZip = (zip) => /^\d{5}$/.test(String(zip ?? ""));

export async function get(url, { json = true, headers = {} } = {}) {
  const res = await fetch(url, {
    headers: { "user-agent": UA, accept: json ? "application/json" : "*/*", ...headers },
    signal: AbortSignal.timeout(TIMEOUT_MS),
    redirect: "follow",
  });
  if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status} from ${new URL(url).host}`), { status: res.status });
  return json ? res.json() : res.text();
}

// Open-Meteo now and then takes a few seconds too long; one more try usually lands.
export const retry = (fn) => fn().catch(fn);

// --- Place ---------------------------------------------------------------

export function parsePlace(zip, body) {
  const p = body?.places?.[0];
  if (!p) return null;
  return {
    zip,
    city: p["place name"],
    state: p["state abbreviation"],
    stateName: p.state,
    lat: Number(p.latitude),
    lon: Number(p.longitude),
  };
}

// --- Weather -------------------------------------------------------------

const HOURLY = [
  "temperature_2m", "apparent_temperature", "precipitation_probability", "precipitation", "rain", "snowfall",
  "weather_code", "visibility", "uv_index", "relative_humidity_2m", "dew_point_2m", "wind_speed_10m", "wind_gusts_10m", "is_day",
];
const DAILY = [
  "weather_code", "temperature_2m_max", "temperature_2m_min", "apparent_temperature_max", "apparent_temperature_min",
  "sunrise", "sunset", "daylight_duration", "uv_index_max", "precipitation_sum", "precipitation_probability_max",
  "wind_speed_10m_max", "wind_gusts_10m_max",
];
const CURRENT = [
  "temperature_2m", "apparent_temperature", "relative_humidity_2m", "dew_point_2m", "weather_code", "is_day",
  "precipitation", "cloud_cover", "wind_speed_10m", "wind_gusts_10m",
];

export const forecastUrl = ({ lat, lon }) =>
  "https://api.open-meteo.com/v1/forecast?" +
  new URLSearchParams({
    latitude: lat, longitude: lon, timezone: "auto", past_days: 1, forecast_days: 2,
    temperature_unit: "fahrenheit", wind_speed_unit: "mph", precipitation_unit: "inch",
    current: CURRENT.join(","), hourly: HOURLY.join(","), daily: DAILY.join(","),
  });

// Open-Meteo gives visibility in metres, or in feet when asked for imperial units.
const toMiles = (v, unit) => (v == null ? null : unit === "ft" ? v / 5280 : v / 1609.344);
const round = (v, d = 0) => (v == null || Number.isNaN(v) ? null : Math.round(v * 10 ** d) / 10 ** d);

// Folds Open-Meteo's column arrays into rows: yesterday/today/tomorrow, and hours
// from midnight yesterday to midnight after tomorrow, all in the zip's local time.
export function parseForecast(body) {
  const d = body.daily;
  const days = d.time.map((date, i) => {
    const row = { date };
    for (const k of DAILY) row[k] = d[k]?.[i] ?? null;
    return row;
  });
  const h = body.hourly;
  const visUnit = body.hourly_units?.visibility;
  const hours = h.time.map((time, i) => {
    const row = { time };
    for (const k of HOURLY) row[k] = h[k]?.[i] ?? null;
    row.visibility = round(toMiles(row.visibility, visUnit), 2);
    return row;
  });
  const now = body.current?.time ?? hours[0]?.time;
  return {
    timezone: body.timezone,
    utcOffset: body.utc_offset_seconds,
    now,
    current: body.current ?? null,
    // past_days=1 puts yesterday first.
    yesterday: days[0] ?? null,
    today: days[1] ?? null,
    tomorrow: days[2] ?? null,
    hours,
  };
}

export const airUrl = ({ lat, lon }) =>
  "https://air-quality-api.open-meteo.com/v1/air-quality?" +
  new URLSearchParams({
    latitude: lat, longitude: lon, timezone: "auto", forecast_days: 2,
    current: "us_aqi,pm2_5,pm10,ozone,nitrogen_dioxide",
    hourly: "us_aqi,alder_pollen,birch_pollen,grass_pollen,mugwort_pollen,olive_pollen,ragweed_pollen",
  });

const POLLEN = ["grass", "ragweed", "birch", "alder", "mugwort", "olive"];

export function parseAir(body) {
  const h = body.hourly ?? {};
  const today = (body.current?.time ?? h.time?.[0] ?? "").slice(0, 10);
  const idx = (h.time ?? []).map((t, i) => (t.startsWith(today) ? i : -1)).filter((i) => i >= 0);
  const maxOf = (arr) => {
    const vals = idx.map((i) => arr?.[i]).filter((v) => v != null);
    return vals.length ? Math.max(...vals) : null;
  };
  const pollen = {};
  for (const p of POLLEN) {
    const v = maxOf(h[`${p}_pollen`]);
    if (v != null) pollen[p] = round(v, 1);
  }
  const c = body.current ?? {};
  return {
    aqi: c.us_aqi ?? null,
    aqiMaxToday: maxOf(h.us_aqi),
    pm25: round(c.pm2_5, 1),
    pm10: round(c.pm10, 1),
    ozone: round(c.ozone, 0),
    no2: round(c.nitrogen_dioxide, 0),
    // Open-Meteo's pollen model covers Europe only, so this is empty for US zips.
    pollen: Object.keys(pollen).length ? pollen : null,
  };
}

// --- National Weather Service ---------------------------------------------

const NWS = { accept: "application/geo+json" };

export function parseAlerts(body) {
  return asArray(body?.features).map(({ properties: p }) => ({
    event: p.event,
    severity: p.severity,
    urgency: p.urgency,
    headline: p.headline,
    description: (p.description ?? "").slice(0, 1200),
    instruction: (p.instruction ?? "").slice(0, 800),
    onset: p.onset ?? p.effective,
    ends: p.ends ?? p.expires,
    sender: p.senderName,
  }));
}

async function nwsForecast({ lat, lon }) {
  const point = await get(`https://api.weather.gov/points/${lat.toFixed(4)},${lon.toFixed(4)}`, { headers: NWS });
  const forecast = await get(point.properties.forecast, { headers: NWS });
  return {
    office: point.properties.cwa,
    periods: asArray(forecast.properties?.periods).slice(0, 4).map((p) => ({
      name: p.name,
      short: p.shortForecast,
      detail: p.detailedForecast,
      isDay: p.isDaytime,
      temp: p.temperature,
    })),
  };
}

// --- News ------------------------------------------------------------------

// Bing wraps each story in a click-tracking link; the real address is its url parameter.
export function unwrapBing(link) {
  try {
    const u = new URL(link);
    if (/bing\.com$/.test(u.hostname) && u.searchParams.get("url")) return u.searchParams.get("url");
  } catch {}
  return link;
}

// Bing thumbnails (bing.com/th?id=…) come at any size; ask for a 16:9 photo big enough for a card.
export function bigBingImage(src) {
  if (!src) return null;
  try {
    const u = new URL(src.replace(/&amp;/g, "&"));
    if (u.hostname.endsWith("bing.com") && u.pathname === "/th") {
      u.searchParams.set("w", "800");
      u.searchParams.set("h", "450");
      u.searchParams.set("c", "7");
    }
    return u.href;
  } catch {
    return null;
  }
}

const hostOf = (url) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
};

export function parseBing(xml) {
  return asArray(parser.parse(xml)?.rss?.channel?.item).map((item) => {
    const link = unwrapBing(text(item.link));
    return {
      title: stripHtml(text(item.title)),
      link,
      source: text(item["News:Source"]) || hostOf(link),
      site: hostOf(link),
      image: bigBingImage(text(item["News:Image"])),
      published: text(item.pubDate) || null,
    };
  });
}

// Google News titles end in " - Publisher"; the link opens the story through Google.
export function parseGoogle(xml) {
  return asArray(parser.parse(xml)?.rss?.channel?.item).map((item) => {
    const source = text(item.source);
    let title = stripHtml(text(item.title));
    if (source && title.endsWith(` - ${source}`)) title = title.slice(0, -(source.length + 3));
    return {
      title,
      link: text(item.link),
      source: source || null,
      site: hostOf(item.source?.["@url"] ?? ""),
      image: null,
      published: text(item.pubDate) || null,
    };
  });
}

const titleKey = (t) => t.toLowerCase().replace(/[^a-z0-9 ]/g, "").split(" ").filter((w) => w.length > 3).slice(0, 8).join(" ");

// One copy of each story, from the last week, newest first, with photos ahead of the rest.
export function mergeNews(lists, now = Date.now()) {
  const seen = new Set();
  const out = [];
  for (const s of lists.flat()) {
    if (!s.title || !s.link) continue;
    const when = Date.parse(s.published);
    if (Number.isFinite(when) && now - when > MAX_NEWS_AGE_MS) continue;
    const key = titleKey(s.title);
    if (seen.has(key) || seen.has(s.link)) continue;
    seen.add(key);
    seen.add(s.link);
    out.push({ ...s, published: Number.isFinite(when) ? new Date(Math.min(when, now)).toISOString() : null });
  }
  const t = (s) => Date.parse(s.published) || 0;
  out.sort((a, b) => Boolean(b.image) - Boolean(a.image) || t(b) - t(a));
  return out.slice(0, MAX_NEWS);
}

// For stories with a real publisher link but no picture, read og:image from the page.
export async function fillImages(stories) {
  const todo = stories.filter((s) => !s.image && s.link && !/news\.google\.com/.test(s.link)).slice(0, OG_LOOKUPS);
  await Promise.all(
    todo.map(async (s) => {
      try {
        const html = (await get(s.link, { json: false })).slice(0, 200_000);
        const m =
          html.match(/<meta[^>]+(?:property|name)=["'](?:og:image|twitter:image)(?::src)?["'][^>]+content=["']([^"']+)["']/i) ||
          html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["'](?:og:image|twitter:image)["']/i);
        if (m) s.image = new URL(m[1].replace(/&amp;/g, "&"), s.link).href;
      } catch {}
    }),
  );
}

// Bing and Google News searches for a place, merged. `bing` is one or more phrasings
// (Bing finds few stories for some), `google` one query, `cc` the country whose
// edition to search (Google only has English editions for some countries).
const GOOGLE_EN = new Set("US GB IN AU CA NZ IE ZA SG PH PK NG KE MY GH UG TZ ZW NA BW ET".split(" "));
export async function searchNews({ bing: queries, google: googleQuery, cc = "US" }) {
  const gl = GOOGLE_EN.has(cc) ? cc : "US";
  const bingSearch = (query) => get(`https://www.bing.com/news/search?${new URLSearchParams({ q: query, format: "rss", setlang: "en-us", cc: cc.toLowerCase() })}`, { json: false }).then(parseBing);
  const [bing, google] = await Promise.allSettled([
    Promise.allSettled(queries.map(bingSearch)).then((rs) => {
      const ok = rs.filter((r) => r.status === "fulfilled").flatMap((r) => r.value);
      if (!ok.length && rs.every((r) => r.status === "rejected")) throw rs[0].reason;
      return ok;
    }),
    get(`https://news.google.com/rss/search?${new URLSearchParams({ q: `${googleQuery} when:7d`, hl: `en-${gl}`, gl, ceid: `${gl}:en` })}`, { json: false }).then(parseGoogle),
  ]);
  const lists = [bing, google].map((r) => (r.status === "fulfilled" ? r.value : []));
  await fillImages(lists[0]);
  return {
    stories: mergeNews(lists),
    sources: { bing: bing.status === "fulfilled" ? lists[0].length : String(bing.reason?.message ?? "failed"), google: google.status === "fulfilled" ? lists[1].length : String(google.reason?.message ?? "failed") },
  };
}

function localNews(place) {
  const q = `"${place.city}" ${place.state}`;
  return searchNews({ bing: [q, `${place.city} ${place.stateName}`], google: q });
}

// --- Handler ---------------------------------------------------------------

export async function localReport(zip) {
  const place = parsePlace(zip, await get(`https://api.zippopotam.us/us/${zip}`).catch((e) => (e.status === 404 ? null : Promise.reject(e))));
  if (!place) return null;
  const [weather, air, alerts, nws, news] = await Promise.allSettled([
    retry(() => get(forecastUrl(place))).then(parseForecast),
    retry(() => get(airUrl(place))).then(parseAir),
    get(`https://api.weather.gov/alerts/active?point=${place.lat.toFixed(4)},${place.lon.toFixed(4)}`, { headers: NWS }).then(parseAlerts),
    nwsForecast(place),
    localNews(place),
  ]);
  const value = (r) => (r.status === "fulfilled" ? r.value : null);
  const errors = Object.fromEntries(
    Object.entries({ weather, air, alerts, nws, news })
      .filter(([, r]) => r.status === "rejected")
      .map(([k, r]) => [k, String(r.reason?.message ?? r.reason)]),
  );
  return {
    place,
    weather: value(weather),
    air: value(air),
    alerts: value(alerts),
    nws: value(nws),
    news: value(news)?.stories ?? [],
    newsSources: value(news)?.sources ?? null,
    updated: new Date().toISOString(),
    ...(Object.keys(errors).length && { errors }),
  };
}

export default async function handler(req, res) {
  const send = (status, body, cache = "no-store") => {
    res.writeHead(status, { "content-type": "application/json", "cache-control": cache });
    res.end(JSON.stringify(body));
  };
  const zip = new URL(req.url, "http://x").searchParams.get("zip");
  if (!validZip(zip)) return send(400, { error: "Enter a 5-digit US zip code" });
  try {
    const report = await localReport(zip);
    if (!report) return send(404, { error: `No US zip code ${zip}` }, "public, max-age=0, s-maxage=86400");
    // Cache less when a part failed, so the next visitor gets a fresh try.
    send(200, report, report.errors ? "public, max-age=0, s-maxage=60" : "public, max-age=0, s-maxage=600, stale-while-revalidate=1800");
  } catch (e) {
    send(502, { error: "The zip code lookup is not answering right now. Try again in a minute." });
  }
}
