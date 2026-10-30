// "Before and after": two satellite views of the same place, on two real dates,
// for a flood, wildfire, quake, storm or eruption in the news. Nothing is guessed:
//   where   Wikipedia's coordinates for the event's own article, else the town the
//           outlets name, looked up in GeoNames (via Open-Meteo) inside the event's country
//   when    the satellite's own pass dates from NASA GIBS: the clearest day in the
//           three weeks before the first report we saw, and the clearest one since
//   what    NASA's Harmonized Landsat Sentinel-2 views at 30 m, or VIIRS at 250 m when
//           there's no clear 30 m pass yet or the event is too big for that (a hurricane)
// Clouds are measured on a small copy of each day's picture, so a white sky is
// never shown as "before". The archive (data/compare.json) keeps past comparisons
// for the Before & after page and so each build only re-checks for a newer view.

import sharp from "sharp";
import { readFile, writeFile } from "node:fs/promises";
import { cleanSummary } from "./briefing.mjs";
import { namesIn } from "./explain.mjs";
import { COUNTRIES } from "./places.mjs";
import { siteOrigin } from "./seo.mjs";

const UA = "JustVisualNews/0.1 (+https://github.com/chalamalasetti/Justvisualnews)";
const OUT = new URL("../public/data/compare.json", import.meta.url);
const GIBS = "https://gibs.earthdata.nasa.gov/wms/epsg4326/best/wms.cgi";
const DAY = 86_400_000;

// What kind of event a headline is about, and what to look for in the pictures.
export const KINDS = [
  { kind: "flood", re: /\b(floods?|flooding|flooded|flash[- ]floods?|inundat\w*|deluge|dams? (?:burst|collapse|breach)\w*)\b/i, look: "Look for brown floodwater, swollen rivers and fields under water." },
  { kind: "fire", re: /\b(wildfires?|wild fires?|bush ?fires?|forest fires?|brush ?fires?|grass ?fires?|burn scars?)\b/i, look: "Look for dark burn scars and smoke." },
  { kind: "storm", re: /\b(hurricanes?|typhoons?|cyclones?|tropical storms?)\b/i, look: "Look for the storm's cloud bands, then floodwater, mud in the sea and stripped green cover after it passes.", wide: true },
  { kind: "volcano", re: /\b(volcano(?:es)?|volcanic|eruptions?|erupts?|erupted|erupting|lava)\b/i, look: "Look for ash, lava flows and changes to the coast." },
  { kind: "landslide", re: /\b(landslides?|mudslides?|landslips?|avalanches?)\b/i, look: "Look for bare brown scars on hillsides and blocked rivers." },
  { kind: "quake", re: /\b(earthquakes?|quakes?|aftershocks?)\b/i, look: "Damage to single buildings is too small to see from orbit; landslides and ground changes can show." },
  { kind: "drought", re: /\b(droughts?|dried[- ]up|drying up|record[- ]low water)\b/i, look: "Look for shrinking water and browner land." },
  { kind: "ice", re: /\b(glaciers?|icebergs?|ice shel(?:f|ves)|sea ice)\b/i, look: "Look for changes at the edge of the ice." },
  { kind: "spill", re: /\boil spills?\b/i, look: "Look for a sheen on the water; thin oil is often hard to see." },
];
// Figures of speech that aren't disasters.
const NOT_EVENT = /\b(political|electoral|market) (earthquake|storm)|flood(s|ed)? of (calls|complaints|orders|applications|messages|migrants|support|money|cash|tributes|interest)|flood(s|ed)? the (zone|market)|flood(s|ed|ing)? with|storm(ed|s|ing)? (out|off|the)|cyclone fencing|(firestorm|shitstorm|brainstorm)/i;

// The kind of event, when the lead headline or two of the outlets' headlines say so.
export function kindOf(members) {
  const titles = members.map((m) => m.title ?? "").filter((t) => !NOT_EVENT.test(t));
  let best = null;
  for (const k of KINDS) {
    const hits = titles.filter((t) => k.re.test(t)).length;
    const lead = titles[0] && members[0]?.title === titles[0] && k.re.test(titles[0]);
    if ((lead || hits >= 2) && (!best || hits > best.hits)) best = { ...k, hits };
  }
  return best;
}

// ---------- Where ----------

// world-atlas country names (item.place) as GeoNames spells them.
const ALIAS = {
  "United States of America": ["United States"],
  "Dem. Rep. Congo": ["DR Congo", "Democratic Republic of the Congo"],
  Congo: ["Republic of the Congo", "Congo Republic"],
  "Bosnia and Herz.": ["Bosnia and Herzegovina"],
  "Dominican Rep.": ["Dominican Republic"],
  "Central African Rep.": ["Central African Republic"],
  "S. Sudan": ["South Sudan"],
  "Eq. Guinea": ["Equatorial Guinea"],
  Czechia: ["Czech Republic"],
  "Côte d'Ivoire": ["Ivory Coast"],
  "Solomon Is.": ["Solomon Islands"],
  "W. Sahara": ["Western Sahara"],
  Palestine: ["Palestinian Territory"],
  Macedonia: ["North Macedonia"],
  Turkey: ["Türkiye", "Turkiye"],
  "Timor-Leste": ["East Timor"],
  Myanmar: ["Myanmar [Burma]", "Burma"],
};
export const sameCountry = (place, country) =>
  !!place && !!country && [place, ...(ALIAS[place] ?? [])].some((n) => n.toLowerCase() === country.toLowerCase());

const NOT_PLACES = new Set([...COUNTRIES, ..."US USA UK EU UN Britain England Scotland Wales Europe Africa Asia America North South East West Monday Tuesday Wednesday Thursday Friday Saturday Sunday".split(" ")].map((n) => n.toLowerCase()));
// GeoNames feature codes: towns, districts and natural places. ADM1 and regions are
// too big for a 30 m view, so they get the wide one.
const LOCAL_CODE = /^(PPL\w*|ADM[2-5]\w*|LK\w*|RSV\w*|MT\w*|VLC|ISL\w*|GLCR|BAY|STM\w*|DAM|PRK|AREA|PEN|CAPE|RES\w*)$/;
const REGION_CODE = /^(ADM1\w*|RGN\w*|ISLS)$/;

const plain = (text) =>
  String(text ?? "")
    .split(/(?<=[.!?])\s+(?=\p{Lu})/u)
    .filter(Boolean);

// Capitalised names in the outlets' headlines and summaries, most outlets first.
export function placeCandidates(members, kind) {
  const tally = new Map();
  members.forEach((m, i) => {
    const seen = new Set();
    for (const s of [m.title, ...plain(cleanSummary(m.summary, m.title))]) {
      for (const n of namesIn(s ?? "")) {
        const name = n.replace(/^(Hurricane|Typhoon|Cyclone|Storm|Tropical Storm|Mount|Lake)\s+(?=\p{Lu})/u, (w) => (/^(Mount|Lake)/.test(w) ? w : ""));
        if (!name || NOT_PLACES.has(name.toLowerCase()) || kind?.re.test(name) || seen.has(name)) continue;
        seen.add(name);
        const t = tally.get(name) ?? tally.set(name, { name, outlets: 0, first: i }).get(name);
        t.outlets++;
      }
    }
  });
  return [...tally.values()].sort((a, b) => b.outlets - a.outlets || a.first - b.first).map((t) => t.name);
}

// Wikipedia's article on the event itself (a year, the kind of event, or a mountain or
// lake in its title) has the coordinates of where it happened.
export function eventLikeTitle(title, kind) {
  return /\b(19|20)\d\d\b/.test(title) || !!kind?.re.test(title) || /^(Mount|Lake|River|Volcán|Volcan)\b/.test(title);
}

// One retry, since a single dropped lookup would otherwise mean no comparison.
async function getJson(url, retry = 1) {
  try {
    const res = await fetch(url, { headers: { "user-agent": UA, accept: "application/json" }, signal: AbortSignal.timeout(8000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } catch (e) {
    if (retry > 0) return getJson(url, retry - 1);
    throw e;
  }
}

export async function wikipediaCoords(title, { fetchJson = getJson } = {}) {
  try {
    const data = await fetchJson(`https://en.wikipedia.org/w/api.php?action=query&prop=coordinates&redirects=1&format=json&titles=${encodeURIComponent(title)}`);
    const c = Object.values(data?.query?.pages ?? {})[0]?.coordinates?.[0];
    return c && Number.isFinite(c.lat) && Number.isFinite(c.lon) ? { lat: c.lat, lon: c.lon } : null;
  } catch {
    return null;
  }
}

// The first GeoNames match for a name inside the event's country.
export async function geocode(name, country, { fetchJson = getJson } = {}) {
  try {
    const data = await fetchJson(`https://geocoding-api.open-meteo.com/v1/search?count=10&language=en&format=json&name=${encodeURIComponent(name)}`);
    const hit = (data?.results ?? []).find((r) => sameCountry(country, r.country) && (LOCAL_CODE.test(r.feature_code) || REGION_CODE.test(r.feature_code)));
    if (!hit) return null;
    return {
      name: hit.name,
      region: hit.admin1 && hit.admin1 !== hit.name ? hit.admin1 : null,
      country: hit.country,
      lat: hit.latitude,
      lon: hit.longitude,
      wide: REGION_CODE.test(hit.feature_code),
      from: "GeoNames",
      link: `https://www.geonames.org/${hit.id}`,
    };
  } catch {
    return null;
  }
}

// Where to point the satellite, or null when the outlets don't name somewhere we can find.
export async function locate(item, kind, { fetchJson = getJson } = {}) {
  const bg = item.background;
  if (bg?.topic && eventLikeTitle(bg.topic, kind)) {
    const c = await wikipediaCoords(bg.topic, { fetchJson });
    if (c) return { name: bg.topic, region: null, country: item.place ?? null, ...c, wide: false, from: "Wikipedia", link: bg.link };
  }
  if (!item.place) return null;
  for (const name of placeCandidates(item.members ?? [], kind).slice(0, 5)) {
    const hit = await geocode(name, item.place, { fetchJson });
    if (hit) return hit;
  }
  return null;
}

// ---------- When ----------

// NASA GIBS layers. HLS is Landsat 8/9 and Sentinel-2 made to match each other at 30 m.
export const LAYERS = {
  S30: { id: "HLS_S30_Nadir_BRDF_Adjusted_Reflectance", sat: "Sentinel-2", res: 30, credit: "NASA HLS · contains modified Copernicus Sentinel data" },
  L30: { id: "HLS_L30_Nadir_BRDF_Adjusted_Reflectance", sat: "Landsat 8/9", res: 30, credit: "NASA HLS · USGS Landsat" },
  NOAA20: { id: "VIIRS_NOAA20_CorrectedReflectance_TrueColor", sat: "NOAA-20 VIIRS", res: 250, credit: "NASA EOSDIS GIBS · NOAA-20 VIIRS" },
  SNPP: { id: "VIIRS_SNPP_CorrectedReflectance_TrueColor", sat: "Suomi NPP VIIRS", res: 250, credit: "NASA EOSDIS GIBS · Suomi NPP VIIRS" },
};
const FAMILIES = { fine: ["S30", "L30"], wide: ["NOAA20", "SNPP"] };
// Degrees of latitude from top to bottom of the view.
const SPAN = { fine: 0.2, wide: 1.6, region: 3.2, storm: 6 };

const round = (n) => Math.round(n * 1e4) / 1e4;

// A 4:3 box around a point, wider in degrees away from the equator so it looks square-cornered.
export function bboxAround({ lat, lon }, span) {
  const w = (span * 4) / 3 / Math.max(0.2, Math.cos((lat * Math.PI) / 180));
  return [round(lon - w / 2), round(lat - span / 2), round(lon + w / 2), round(lat + span / 2)];
}

export function wmsUrl(layerKey, bbox, date, { width = 800, height = 600, format = "image/jpeg" } = {}) {
  const q = new URLSearchParams({
    SERVICE: "WMS",
    REQUEST: "GetMap",
    VERSION: "1.1.1",
    LAYERS: LAYERS[layerKey].id,
    STYLES: "",
    SRS: "EPSG:4326",
    BBOX: bbox.join(","),
    WIDTH: String(width),
    HEIGHT: String(height),
    FORMAT: format,
    TRANSPARENT: format === "image/png" ? "TRUE" : "FALSE",
    TIME: date,
  });
  return `${GIBS}?${q}`;
}

export const worldviewUrl = (layerKey, bbox, date) =>
  `https://worldview.earthdata.nasa.gov/?v=${bbox.join(",")}&l=${LAYERS[layerKey].id},Coastlines_15m&t=${date}-T12:00:00Z`;

// Share of a picture with no data (outside the satellite's pass) and, of the rest,
// how much is cloud: bright and colourless.
export function skyStats(data, channels) {
  let none = 0;
  let cloud = 0;
  const n = data.length / channels;
  for (let i = 0; i < data.length; i += channels) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const a = channels === 4 ? data[i + 3] : 255;
    if (a < 128 || r + g + b <= 6) {
      none++;
      continue;
    }
    const lo = Math.min(r, g, b);
    if (lo > 165 && Math.max(r, g, b) - lo < 40) cloud++;
  }
  const nodata = none / n;
  const cloudy = n > none ? cloud / (n - none) : 1;
  return { nodata: round(nodata), cloud: round(cloudy), score: round(nodata + cloudy * (1 - nodata)) };
}

async function fetchSky(url) {
  try {
    const res = await fetch(url, { headers: { "user-agent": UA }, signal: AbortSignal.timeout(15000) });
    if (!res.ok || !/^image\//.test(res.headers.get("content-type") ?? "")) return null;
    const { data, info } = await sharp(Buffer.from(await res.arrayBuffer())).ensureAlpha().resize(96, 72, { fit: "fill" }).raw().toBuffer({ resolveWithObject: true });
    return skyStats(data, info.channels);
  } catch {
    return null;
  }
}

export const usable = (s) => !!s && s.nodata <= 0.1 && s.cloud <= 0.3;
const CLEAR = 0.06;

export const dayOf = (t) => new Date(t).toISOString().slice(0, 10);
export const addDays = (day, n) => dayOf(Date.parse(`${day}T00:00:00Z`) + n * DAY);
export const daysBetween = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY);

// The clearest day, trying days in the order given (closest to the event first) a
// few at a time and stopping at the first nearly cloudless one.
export async function clearestDay(family, bbox, days, { fetchImage = fetchSky, batch = 4 } = {}) {
  const seen = [];
  for (let i = 0; i < days.length; i += batch) {
    const jobs = days.slice(i, i + batch).flatMap((date) => FAMILIES[family].map((layer) => ({ date, layer })));
    const stats = await Promise.all(jobs.map((j) => fetchImage(wmsUrl(j.layer, bbox, j.date, { width: 192, height: 144, format: "image/png" }))));
    jobs.forEach((j, k) => stats[k] && seen.push({ ...j, ...stats[k], order: days.indexOf(j.date) }));
    const clear = seen.filter((s) => usable(s) && s.score <= CLEAR).sort((a, b) => a.order - b.order)[0];
    if (clear) return clear;
  }
  return seen.filter(usable).sort((a, b) => a.score - b.score || a.order - b.order)[0] ?? null;
}

const view = (family, bbox, pick) => ({
  date: pick.date,
  layer: pick.layer,
  sat: LAYERS[pick.layer].sat,
  res: LAYERS[pick.layer].res,
  cloud: pick.cloud,
  url: wmsUrl(pick.layer, bbox, pick.date),
});

// Days to search: before counts back from three days before the first report (the
// event may have started a little before anyone wrote about it); after counts back
// from today, or forward from the event for a past one.
export function windows(eventDay, today, { known = false } = {}) {
  const before = Array.from({ length: 24 }, (_, i) => addDays(eventDay, -(known ? 1 : 3) - i));
  const span = Math.min(daysBetween(eventDay, today), 21);
  const after = known
    ? Array.from({ length: span }, (_, i) => addDays(eventDay, i + 1))
    : Array.from({ length: span + 1 }, (_, i) => addDays(today, -i)).filter((d) => d >= eventDay);
  return { before, after };
}

// The two views, from the finest family that has a clear day on both sides.
export async function findViews(place, scale, eventDay, today, { fetchImage, known = false, before: cached = null } = {}) {
  const { before, after } = windows(eventDay, today, { known });
  if (!after.length) return null;
  const tries = scale === "fine" ? [["fine", SPAN.fine], ["wide", SPAN.wide]] : [["wide", SPAN[scale]]];
  for (const [family, span] of tries) {
    const bbox = bboxAround(place, span);
    const reuse = cached && FAMILIES[family].includes(cached.layer) && cached.bboxKey === bbox.join(",") ? cached : null;
    const b = reuse ?? (await clearestDay(family, bbox, before, { fetchImage }));
    if (!b) continue;
    const a = await clearestDay(family, bbox, after, { fetchImage });
    if (!a) continue;
    return { family, bbox, km: Math.round(span * 111), before: reuse ? cached.view : view(family, bbox, b), after: view(family, bbox, a), worldview: worldviewUrl(a.layer, bbox, a.date) };
  }
  return null;
}

const credits = (views) => [...new Set([views.before.layer, views.after.layer].map((l) => LAYERS[l].credit))];

// Adds a before-and-after to one briefing item, or returns null.
export async function beforeAfter(item, { fetchJson, fetchImage, now = Date.now(), archive = [], log = () => {} } = {}) {
  const members = item.members ?? [];
  const kind = kindOf(members);
  if (!kind) return null;
  const reported = members.filter((m) => m.published).sort((a, b) => a.published.localeCompare(b.published));
  const first = reported[0];
  if (!first) return null;
  const place = await locate(item, kind, { fetchJson });
  if (!place) {
    log(`  before/after: ${kind.kind} in "${item.title}" but no place found in ${item.place ?? "an unknown country"}`);
    return null;
  }
  const eventDay = dayOf(first.published);
  const today = dayOf(now);
  const scale = kind.wide ? "storm" : place.wide ? "region" : "fine";
  const key = `${place.lat.toFixed(2)},${place.lon.toFixed(2)}|${eventDay}`;
  const old = archive.find((e) => e.key === key)?.compare;
  // A recent check is reused whole; otherwise only the before view is kept.
  if (old && now - Date.parse(old.checked) < 3 * 3600_000) return old;
  const cached = old && { layer: old.before.layer, bboxKey: old.bbox.join(","), view: old.before };
  const views = await findViews(place, scale, eventDay, today, { fetchImage, before: cached });
  if (!views) {
    log(`  before/after: ${kind.kind} at ${place.name}, ${place.country}: no clear satellite day on both sides yet`);
    return null;
  }
  return {
    key,
    kind: kind.kind,
    look: kind.look,
    place: { name: place.name, region: place.region, country: place.country, lat: round(place.lat), lon: round(place.lon), from: place.from, link: place.link },
    firstReport: { day: eventDay, at: first.published, title: first.title, source: first.source, link: first.link },
    ...views,
    credits: credits(views),
    checked: new Date(now).toISOString(),
  };
}

// ---------- Archive ----------

export async function loadArchive(offline) {
  const site = siteOrigin();
  if (site && !offline) {
    try {
      const res = await fetch(`${site}/data/compare.json`, { signal: AbortSignal.timeout(10000) });
      if (res.ok) return (await res.json()).entries ?? [];
    } catch {
      // Fall through to the local copy.
    }
  }
  try {
    return JSON.parse(await readFile(OUT, "utf8")).entries ?? [];
  } catch {
    return [];
  }
}

// Today's comparisons first, then earlier ones, for 60 days.
export function mergeArchive(previous, items, now = Date.now()) {
  const fresh = items
    .filter((it) => it.visual?.compare)
    .map((it) => ({ key: it.visual.compare.key, id: it.id, title: it.title, category: it.category, place: it.place, sources: (it.sources ?? []).slice(0, 3), compare: it.visual.compare }));
  const keys = new Set(fresh.map((e) => e.key));
  const cutoff = dayOf(now - 60 * DAY);
  return [...fresh, ...previous.filter((e) => !keys.has(e.key) && e.compare?.firstReport?.day >= cutoff)]
    .sort((a, b) => b.compare.firstReport.day.localeCompare(a.compare.firstReport.day))
    .slice(0, 40);
}

export async function writeArchive(previous, items, now = Date.now()) {
  const entries = mergeArchive(previous, items, now);
  await writeFile(OUT, JSON.stringify({ updated: new Date(now).toISOString(), entries }) + "\n");
  console.log(`before and after: ${entries.length} comparison(s) kept, ${items.filter((i) => i.visual?.compare).length} today`);
}
