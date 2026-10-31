// Public holidays for one country and year, from Nager.Date (free, no key):
//   GET /api/holidays?list=countries     → { countries: [{ cc, name }] }
//   GET /api/holidays?cc=US&year=2026    → { cc, year, holidays: [...] } (unsupported: true when Nager.Date has no data)
//
// Holidays rarely change, so answers are cached at the edge for a day. The
// Calendar page asks this first and falls back to Nager.Date directly.

import { get } from "./local.js";

const NAGER = "https://date.nager.at/api/v3";

export const countriesUrl = () => `${NAGER}/AvailableCountries`;
export const holidaysUrl = (cc, year) => `${NAGER}/PublicHolidays/${year}/${cc}`;

export function readQuery(params) {
  if (params.get("list") === "countries") return { list: true };
  const cc = (params.get("cc") ?? "").trim().toUpperCase();
  const year = Number(params.get("year"));
  if (!/^[A-Z]{2}$/.test(cc) || !Number.isInteger(year) || year < 2000 || year > 2100) return null;
  return { cc, year };
}

// Keep only the fields the page uses.
export function cleanHolidays(body) {
  return (Array.isArray(body) ? body : [])
    .filter((h) => /^\d{4}-\d{2}-\d{2}$/.test(h?.date ?? "") && h.name)
    .map((h) => ({
      date: h.date,
      name: String(h.name).slice(0, 120),
      localName: h.localName ? String(h.localName).slice(0, 120) : null,
      global: h.global !== false,
      counties: Array.isArray(h.counties) ? h.counties.slice(0, 80) : null,
      types: Array.isArray(h.types) ? h.types : ["Public"],
    }));
}

export function cleanCountries(body) {
  return (Array.isArray(body) ? body : [])
    .filter((c) => /^[A-Z]{2}$/.test(c?.countryCode ?? "") && c.name)
    .map((c) => ({ cc: c.countryCode, name: c.name }));
}

const DAY_CACHE = "public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800";

export default async function handler(req, res) {
  const send = (status, body, cache = "no-store") => {
    res.writeHead(status, { "content-type": "application/json", "cache-control": cache });
    res.end(JSON.stringify(body));
  };
  const q = readQuery(new URL(req.url, "http://x").searchParams);
  if (!q) return send(400, { error: "Pick a country and a year" });
  try {
    if (q.list) return send(200, { countries: cleanCountries(await get(countriesUrl())) }, DAY_CACHE);
    let body;
    try {
      body = await get(holidaysUrl(q.cc, q.year));
    } catch (err) {
      // Nager.Date answers 404, or 204 with no body, for countries it does not cover.
      if (err.status === 404 || err.status === 400 || err instanceof SyntaxError) return send(200, { cc: q.cc, year: q.year, holidays: [], unsupported: true }, DAY_CACHE);
      throw err;
    }
    const holidays = cleanHolidays(body);
    send(200, { cc: q.cc, year: q.year, holidays, ...(holidays.length ? {} : { unsupported: true }) }, DAY_CACHE);
  } catch {
    send(502, { error: "The holiday list is not answering right now. Try again in a minute." });
  }
}
