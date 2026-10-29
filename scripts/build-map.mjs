// Builds public/map/world.json: one SVG path and a label point per country,
// projected once here so the map page needs no mapping library.
// Only needs re-running if the projection or the source atlas changes:
//
//   node scripts/build-map.mjs

import { writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { feature } from "topojson-client";
import { geoNaturalEarth1, geoPath, geoCentroid } from "d3-geo";

const require = createRequire(import.meta.url);
const atlas = require("world-atlas/countries-110m.json");
const WIDTH = 960;
const HEIGHT = 470;

const countries = feature(atlas, atlas.objects.countries).features.filter((f) => f.properties.name !== "Antarctica");
const projection = geoNaturalEarth1().fitSize([WIDTH, HEIGHT], { type: "FeatureCollection", features: countries });
const path = geoPath(projection).digits(1);

// The centroid of a country's largest piece, so France's dot sits in France rather than out at sea.
function labelPoint(f) {
  const g = f.geometry;
  if (g.type !== "MultiPolygon") return projection(geoCentroid(f));
  const biggest = g.coordinates
    .map((coordinates) => ({ type: "Polygon", coordinates }))
    .sort((a, b) => geoPath(projection).area(b) - geoPath(projection).area(a))[0];
  return projection(geoCentroid(biggest));
}

const out = {
  width: WIDTH,
  height: HEIGHT,
  countries: countries.map((f) => {
    const [x, y] = labelPoint(f);
    return { name: f.properties.name, d: path(f), x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 };
  }),
};

await writeFile(new URL("../public/map/world.json", import.meta.url), JSON.stringify(out));
console.log(`wrote ${out.countries.length} countries`);
