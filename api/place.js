// My places: news and weather for any town, city or country in the world, from
// the same free sources as the Local page (api/local.js) plus Open-Meteo's
// place search, which needs no key either.
//
//   GET /api/place?find=hyder                → { places: [{ name, region, country, cc, lat, lon, kind, zip }] }
//   GET /api/place?name=Hyderabad&region=Telangana&country=India&cc=IN&lat=17.38&lon=78.46&kind=city
//                                            → { place, weather, news, mapCountry }
//
// The browser keeps the reader's list of places; this only answers for one at a time.

import { get, retry, searchNews } from "./local.js";
import { placeOf, COUNTRIES } from "../scripts/places.mjs";

// --- Finding a place --------------------------------------------------------

export const geocodeUrl = (q) =>
  "https://geocoding-api.open-meteo.com/v1/search?" + new URLSearchParams({ name: q, count: 8, language: "en", format: "json" });

// GeoNames feature codes: PCL* are countries, everything else here is a populated place.
export function parseGeocode(body) {
  const seen = new Set();
  return (body?.results ?? [])
    .map((r) => {
      const kind = /^PCL/.test(r.feature_code ?? "") ? "country" : "city";
      return {
        name: r.name,
        region: kind === "country" ? null : r.admin1 ?? null,
        country: r.country ?? null,
        cc: (r.country_code ?? "").toUpperCase() || null,
        lat: Math.round(r.latitude * 100) / 100,
        lon: Math.round(r.longitude * 100) / 100,
        kind,
        zip: r.country_code === "US" && /^\d{5}$/.test(r.postcodes?.[0] ?? "") ? r.postcodes[0] : null,
        population: r.population ?? null,
      };
    })
    .filter((p) => {
      const key = `${p.name}|${p.region}|${p.country}`;
      if (!p.name || !Number.isFinite(p.lat) || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

// --- One place's report ------------------------------------------------------

// The three countries that still think in Fahrenheit.
export const usesFahrenheit = (cc) => ["US", "LR", "MM"].includes(cc);

export function readPlace(params) {
  const p = Object.fromEntries(["name", "region", "country", "cc", "kind"].map((k) => [k, (params.get(k) ?? "").trim().slice(0, 80) || null]));
  const lat = Number(params.get("lat"));
  const lon = Number(params.get("lon"));
  if (!p.name || !Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  return { ...p, cc: /^[A-Z]{2}$/i.test(p.cc ?? "") ? p.cc.toUpperCase() : null, kind: p.kind === "country" ? "country" : "city", lat, lon };
}

export const weatherUrl = ({ lat, lon, cc }) =>
  "https://api.open-meteo.com/v1/forecast?" +
  new URLSearchParams({
    latitude: lat, longitude: lon, timezone: "auto", forecast_days: 1,
    temperature_unit: usesFahrenheit(cc) ? "fahrenheit" : "celsius",
    current: "temperature_2m,apparent_temperature,weather_code,is_day",
    daily: "temperature_2m_max,temperature_2m_min,precipitation_probability_max",
  });

export function parseWeather(body, cc) {
  const c = body.current ?? {};
  const d = body.daily ?? {};
  const r = (v) => (v == null ? null : Math.round(v));
  return {
    unit: usesFahrenheit(cc) ? "F" : "C",
    time: c.time ?? null,
    timezone: body.timezone ?? null,
    temp: r(c.temperature_2m),
    feels: r(c.apparent_temperature),
    code: c.weather_code ?? null,
    isDay: c.is_day ?? 1,
    hi: r(d.temperature_2m_max?.[0]),
    lo: r(d.temperature_2m_min?.[0]),
    rain: d.precipitation_probability_max?.[0] ?? null,
  };
}

// What to search the news for. A town is named with its state or country so
// "Paris, Texas" doesn't fill up with France; a country is searched on its own.
export function newsQueries(p) {
  if (p.kind === "country") return { bing: [`"${p.name}"`, `${p.name} news`], google: `"${p.name}"`, cc: p.cc ?? "US" };
  const where = p.region && p.region !== p.name ? p.region : p.country;
  const q = where ? `"${p.name}" ${where}` : `"${p.name}"`;
  return { bing: [q, [p.name, p.country].filter(Boolean).join(" ")], google: q, cc: p.cc ?? "US" };
}

export async function placeReport(p) {
  const [weather, news] = await Promise.allSettled([
    retry(() => get(weatherUrl(p))).then((b) => parseWeather(b, p.cc)),
    searchNews(newsQueries(p)),
  ]);
  const errors = Object.fromEntries(
    Object.entries({ weather, news })
      .filter(([, r]) => r.status === "rejected")
      .map(([k, r]) => [k, String(r.reason?.message ?? r.reason)]),
  );
  return {
    place: p,
    // The country's name as the main feed and map spell it, so the page can add
    // the day's big photo stories about it ("United States" → "United States of America").
    mapCountry: p.country ? placeOf(p.country) ?? (COUNTRIES.includes(p.country) ? p.country : null) : null,
    weather: weather.status === "fulfilled" ? weather.value : null,
    news: news.status === "fulfilled" ? news.value.stories : [],
    updated: new Date().toISOString(),
    ...(Object.keys(errors).length && { errors }),
  };
}

export default async function handler(req, res) {
  const send = (status, body, cache = "no-store") => {
    res.writeHead(status, { "content-type": "application/json", "cache-control": cache });
    res.end(JSON.stringify(body));
  };
  const params = new URL(req.url, "http://x").searchParams;
  const find = (params.get("find") ?? "").trim();
  try {
    if (find) {
      if (find.length < 2 || find.length > 80) return send(400, { error: "Type at least two letters of a place" });
      return send(200, { places: parseGeocode(await get(geocodeUrl(find))) }, "public, max-age=3600, s-maxage=86400");
    }
    const p = readPlace(params);
    if (!p) return send(400, { error: "Pick a place first" });
    const report = await placeReport(p);
    send(200, report, report.errors ? "public, max-age=0, s-maxage=60" : "public, max-age=0, s-maxage=900, stale-while-revalidate=1800");
  } catch {
    send(502, { error: "The place search is not answering right now. Try again in a minute." });
  }
}
