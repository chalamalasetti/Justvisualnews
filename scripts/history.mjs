// "Then and now": keeps the top few photos for each country, one entry per day,
// for the last 30 days, in public/data/history.json. The map uses it to show how
// a place's story has unfolded.
//
// Builds don't keep state, so earlier days are read back from the live site
// (SITE_URL, or Vercel's production URL) or, locally, from the last file written.

import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { siteOrigin } from "./seo.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "public/data/history.json");
const KEEP_DAYS = 30;
const PER_PLACE = 3;

const dayOf = (ms) => new Date(ms).toISOString().slice(0, 10);

// Each country's biggest photos right now: highest in its feed first, then newest.
export function placesToday(stories) {
  const byPlace = {};
  const ranked = stories
    .filter((s) => s.place)
    .slice()
    .sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99) || (b.published ?? "").localeCompare(a.published ?? ""));
  for (const s of ranked) {
    const list = (byPlace[s.place] ??= []);
    if (list.length < PER_PLACE) {
      list.push({ id: s.id, title: s.title, link: s.link, image: s.image, source: s.source, published: s.published, ...(s.color && { color: s.color }) });
    }
  }
  return byPlace;
}

// Replaces today's entry and keeps up to KEEP_DAYS - 1 earlier days as they were.
export function mergeHistory(previous, places, now = Date.now()) {
  const date = dayOf(now);
  const earlier = (Array.isArray(previous) ? previous : [])
    .filter((d) => d && /^\d{4}-\d{2}-\d{2}$/.test(d.date) && d.date < date && d.places && typeof d.places === "object")
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, KEEP_DAYS - 1);
  return [{ date, places }, ...earlier];
}

export async function loadPrevious(offline) {
  const site = siteOrigin();
  if (site && !offline) {
    try {
      const res = await fetch(`${site}/data/history.json`, { signal: AbortSignal.timeout(10000) });
      if (res.ok) return (await res.json()).days ?? [];
    } catch {
      // Fall through to the local copy.
    }
  }
  try {
    return JSON.parse(await readFile(OUT, "utf8")).days ?? [];
  } catch {
    return [];
  }
}

export async function writeHistory(stories, { offline = false, now = Date.now() } = {}) {
  const days = mergeHistory(await loadPrevious(offline), placesToday(stories), now);
  await writeFile(OUT, JSON.stringify({ updated: new Date(now).toISOString(), days }) + "\n");
  console.log(`history: ${days.length} days, ${Object.keys(days[0].places).length} countries today`);
}
