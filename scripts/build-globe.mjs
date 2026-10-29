// Builds the files the 3D globe page needs, so it loads no third-party script:
//   public/map/globe.json   country outlines in longitude/latitude plus a label point each
//   public/vendor/d3-geo.js d3-array + d3-geo (ISC licence, headers kept) for the orthographic projection
// Only needs re-running if the source atlas or d3 versions change:
//
//   node scripts/build-globe.mjs

import { readFile, writeFile, mkdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { feature } from "topojson-client";
import { geoCentroid, geoArea } from "d3-geo";

const require = createRequire(import.meta.url);
const atlas = require("world-atlas/countries-110m.json");
const round = (n) => Math.round(n * 100) / 100;
const roundCoords = (c) => (typeof c[0] === "number" ? c.map(round) : c.map(roundCoords));

// The centroid of a country's largest piece, so France's dot sits in France rather than out at sea.
function labelPoint(f) {
  const g = f.geometry;
  if (g.type !== "MultiPolygon") return geoCentroid(f);
  const biggest = g.coordinates.map((coordinates) => ({ type: "Polygon", coordinates })).sort((a, b) => geoArea(b) - geoArea(a))[0];
  return geoCentroid(biggest);
}

const countries = feature(atlas, atlas.objects.countries).features.map((f) => ({
  type: "Feature",
  properties: { name: f.properties.name, at: labelPoint(f).map(round) },
  geometry: { type: f.geometry.type, coordinates: roundCoords(f.geometry.coordinates) },
}));
await writeFile(new URL("../public/map/globe.json", import.meta.url), JSON.stringify({ type: "FeatureCollection", features: countries }));

await mkdir(new URL("../public/vendor/", import.meta.url), { recursive: true });
const lib = await Promise.all(["d3-array/dist/d3-array.min.js", "d3-geo/dist/d3-geo.min.js"].map((p) => readFile(new URL(`../node_modules/${p}`, import.meta.url), "utf8")));
await writeFile(new URL("../public/vendor/d3-geo.js", import.meta.url), lib.join("\n"));
console.log(`wrote ${countries.length} countries for the globe`);
