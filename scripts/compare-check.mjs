// Runs the before-and-after search for real (Wikipedia, GeoNames and NASA GIBS) on
// a few landmark events whose dates are on record, and prints what it picked, to
// confirm the free services still answer as expected. With --write it saves them
// as public/landmarks.json for the Before & after page.
//   node scripts/compare-check.mjs [--write]

import { readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { KINDS, kindOf, findViews, geocode, wikipediaCoords, LAYERS, dayOf } from "./compare.mjs";

// Event dates are from each event's Wikipedia article (linked).
export const LANDMARKS = [
  { title: "Kakhovka Dam destroyed", day: "2023-06-06", kind: "flood", place: { wiki: "Kakhovka Hydroelectric Power Plant", name: "Kakhovka Dam", country: "Ukraine" }, link: "https://en.wikipedia.org/wiki/Destruction_of_the_Kakhovka_Dam" },
  { title: "Dams burst above Derna", day: "2023-09-11", kind: "flood", place: { geo: "Derna", country: "Libya" }, link: "https://en.wikipedia.org/wiki/2023_Derna_dam_collapses" },
  { title: "Lahaina wildfire", day: "2023-08-08", kind: "fire", place: { geo: "Lahaina", country: "United States of America" }, link: "https://en.wikipedia.org/wiki/2023_Lahaina_wildfire" },
  { title: "Valencia floods", day: "2024-10-29", kind: "flood", place: { geo: "Paiporta", country: "Spain" }, link: "https://en.wikipedia.org/wiki/2024_Spanish_floods" },
  { title: "Eaton fire", day: "2025-01-07", kind: "fire", place: { geo: "Altadena", country: "United States of America" }, link: "https://en.wikipedia.org/wiki/Eaton_Fire" },
  { title: "Hunga Tonga eruption", day: "2022-01-15", kind: "volcano", place: { wiki: "Hunga Tonga–Hunga Haʻapai", name: "Hunga Tonga–Hunga Haʻapai", country: "Tonga" }, link: "https://en.wikipedia.org/wiki/2022_Hunga_Tonga%E2%80%93Hunga_Ha%CA%BBapai_eruption_and_tsunami", note: "The volcano had been erupting on and off since 20 December 2021; the huge blast that destroyed most of the island was on 15 January 2022." },
];

async function place(p) {
  if (p.wiki) {
    const c = await wikipediaCoords(p.wiki);
    return c && { name: p.name, region: null, country: p.country, ...c, wide: false, from: "Wikipedia", link: `https://en.wikipedia.org/wiki/${encodeURIComponent(p.wiki.replace(/ /g, "_"))}` };
  }
  return geocode(p.geo, p.country);
}

async function main() {
  const out = [];
  let failed = false;
  for (const l of LANDMARKS) {
    const kind = KINDS.find((k) => k.kind === l.kind);
    const where = await place(l.place);
    if (!where) {
      console.log(`${l.title}: place not found`);
      failed = true;
      continue;
    }
    const today = dayOf(Date.now());
    const views = await findViews(where, kind.wide ? "storm" : where.wide ? "region" : "fine", l.day, today, { known: true });
    console.log(`\n=== ${l.title} (${l.day}) at ${where.name}, ${where.country} ${where.lat},${where.lon} via ${where.from}`);
    if (!views) {
      console.log("no clear before and after found");
      failed = true;
      continue;
    }
    for (const v of [views.before, views.after]) {
      const res = await fetch(v.url, { signal: AbortSignal.timeout(20000) }).catch((e) => ({ ok: false, status: e.message, headers: new Map() }));
      const bytes = res.ok ? (await res.arrayBuffer()).byteLength : 0;
      console.log(`  ${v.date} ${v.sat} cloud ${v.cloud} · display ${res.status} ${res.headers.get?.("content-type")} ${bytes} bytes`);
      console.log(`  ${v.url}`);
    }
    console.log(`  ${views.worldview}`);
    out.push({
      title: l.title,
      link: l.link,
      ...(l.note && { note: l.note }),
      compare: {
        key: `landmark|${l.title}`,
        kind: l.kind,
        look: kind.look,
        place: { name: where.name, region: where.region, country: where.country, lat: where.lat, lon: where.lon, from: where.from, link: where.link },
        firstReport: { day: l.day, title: l.title, source: "Wikipedia", link: l.link },
        ...views,
        credits: [...new Set([views.before.layer, views.after.layer].map((k) => LAYERS[k].credit))],
      },
    });
  }
  if (process.argv.includes("--write")) await writeFile(new URL("../public/landmarks.json", import.meta.url), JSON.stringify({ landmarks: out }, null, 1) + "\n");
  console.log("\nLANDMARKS_JSON " + JSON.stringify({ landmarks: out }));
  // What the live feed check before this step found in today's news.
  try {
    const { items = [], extra = [] } = JSON.parse(await readFile(new URL("../public/data/briefing.json", import.meta.url), "utf8"));
    const disasters = [...items, ...extra].map((it) => [it, kindOf(it.sources ?? [])]).filter(([, k]) => k);
    console.log(`\ntoday's briefing: ${disasters.length} disaster stor${disasters.length === 1 ? "y" : "ies"}`);
    for (const [it, k] of disasters) console.log(`  ${k.kind} · ${it.place ?? "no country"} · ${it.title} · ${it.visual?.compare ? "has before/after" : "none"}`);
  } catch {}
  try {
    const { entries } = JSON.parse(await readFile(new URL("../public/data/compare.json", import.meta.url), "utf8"));
    console.log(`\ntoday's archive: ${entries.length} comparison(s)`);
    for (const e of entries) console.log(`  ${e.compare.firstReport.day} ${e.title} · ${e.compare.place.name}, ${e.compare.place.country} · ${e.compare.before.date} ${e.compare.before.sat} / ${e.compare.after.date} ${e.compare.after.sat}`);
  } catch {
    console.log("\nno data/compare.json from the feed check");
  }
  process.exitCode = failed ? 1 : 0;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) await main();
