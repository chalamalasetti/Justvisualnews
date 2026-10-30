// My places: the towns, cities and countries a reader follows, kept in
// localStorage ("myPlaces") so there's nothing to sign up for. Pure helpers,
// shared by the My places page, the home page card and the Local page.

const KEY = "myPlaces";
export const MAX_PLACES = 8;
// A visit is anything within half an hour, so reloading doesn't wipe what's new.
const VISIT_GAP_MS = 30 * 60 * 1000;

export const TAGS = [
  ["home", "🏡", "Hometown"],
  ["country", "🌏", "Home country"],
  ["college", "🎓", "College town"],
  ["family", "👪", "Family"],
  ["work", "💼", "Work"],
  ["trip", "✈️", "Next trip"],
  ["curious", "📍", "Just curious"],
];
export const tagOf = (id) => TAGS.find((t) => t[0] === id) ?? TAGS.at(-1);

export const placeId = (p) => [p.name, p.region, p.country].filter(Boolean).join(", ").toLowerCase();
export const placeLabel = (p) => (p.kind === "country" ? p.name : [p.name, p.region && p.region !== p.name ? p.region : null, p.cc === "US" ? null : p.country].filter(Boolean).join(", "));

// A good first guess at why someone is adding a place.
export function suggestTag(p, list) {
  if (p.kind === "country") return list.some((x) => x.tag === "country") ? "curious" : "country";
  return list.some((x) => x.tag === "home") ? "curious" : "home";
}

export function loadPlaces(storage = globalThis.localStorage) {
  try {
    const list = JSON.parse(storage.getItem(KEY) || "[]");
    return Array.isArray(list) ? list.filter((p) => p?.name && Number.isFinite(p.lat)) : [];
  } catch {
    return [];
  }
}

export function savePlaces(list, storage = globalThis.localStorage) {
  try {
    storage.setItem(KEY, JSON.stringify(list.slice(0, MAX_PLACES)));
  } catch {}
  globalThis.dispatchEvent?.(new CustomEvent("places-changed"));
}

// Adds a place (or updates its tag if it's already there). Returns the new list,
// or null when the list is full.
export function addPlace(list, p, tag, now = Date.now()) {
  const id = placeId(p);
  const have = list.find((x) => placeId(x) === id);
  if (have) return list.map((x) => (x === have ? { ...x, tag } : x));
  if (list.length >= MAX_PLACES) return null;
  const { name, region = null, country = null, cc = null, lat, lon, kind = "city", zip = null } = p;
  return [...list, { name, region, country, cc, lat, lon, kind, zip, tag, added: now, seen: now, prevSeen: now }];
}

export const removePlace = (list, p) => list.filter((x) => placeId(x) !== placeId(p));

export function movePlace(list, p, by) {
  const i = list.findIndex((x) => placeId(x) === placeId(p));
  const j = i + by;
  if (i < 0 || j < 0 || j >= list.length) return list;
  const next = [...list];
  [next[i], next[j]] = [next[j], next[i]];
  return next;
}

// Marks a place as looked at now. Stories newer than `prevSeen` count as new:
// that's the last look before this visit, kept steady for half an hour.
export function markSeen(p, now = Date.now()) {
  const prevSeen = now - (p.seen ?? 0) > VISIT_GAP_MS ? p.seen ?? now : p.prevSeen ?? p.seen ?? now;
  return { ...p, seen: now, prevSeen };
}

export const isNew = (s, since) => Boolean(s.published) && Date.parse(s.published) > since;

// The day's big stories from the main feed that are about this place: by country
// for a country, by the town's name in the headline or summary for a town.
export function fromMainFeed(place, mapCountry, stories) {
  if (place.kind === "country") return mapCountry ? stories.filter((s) => s.place === mapCountry) : [];
  const name = place.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`(^|[^\\p{L}])${name}($|[^\\p{L}])`, "iu");
  return stories.filter((s) => re.test(s.title ?? "") || re.test(s.summary ?? ""));
}

// Main-feed photos first, then the search results, one copy of each story.
export function mergeStories(main, searched) {
  const seen = new Set();
  const key = (s) => String(s.title ?? "").toLowerCase().replace(/[^\p{L}\p{N} ]/gu, "").split(" ").filter((w) => w.length > 3 || /\d/.test(w)).slice(0, 5).join(" ");
  return [...main.map((s) => ({ ...s, site: s.site ?? null })), ...searched].filter((s) => {
    const k = key(s);
    if (!s.link || seen.has(s.link) || (k && seen.has(k))) return false;
    seen.add(s.link);
    if (k) seen.add(k);
    return true;
  });
}

// The query string for /api/place, rounded so every reader of a place shares the CDN copy.
export function reportQuery(p) {
  const q = new URLSearchParams({ name: p.name, lat: p.lat.toFixed(2), lon: p.lon.toFixed(2), kind: p.kind ?? "city" });
  for (const k of ["region", "country", "cc"]) if (p[k]) q.set(k, p[k]);
  return q.toString();
}
