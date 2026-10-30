import { test } from "node:test";
import assert from "node:assert/strict";
import { parseGeocode, readPlace, parseWeather, newsQueries, usesFahrenheit, placeReport } from "../api/place.js";
import { addPlace, removePlace, movePlace, markSeen, suggestTag, fromMainFeed, mergeStories, reportQuery, placeId, loadPlaces, MAX_PLACES } from "../public/places-lib.js";

const hyd = { name: "Hyderabad", region: "Telangana", country: "India", cc: "IN", lat: 17.38, lon: 78.46, kind: "city" };

test("place search keeps towns and countries, with US zips", () => {
  const out = parseGeocode({
    results: [
      { name: "India", feature_code: "PCLI", country: "India", country_code: "IN", admin1: "x", latitude: 22, longitude: 79 },
      { name: "Austin", feature_code: "PPLA", country: "United States", country_code: "US", admin1: "Texas", latitude: 30.26715, longitude: -97.74306, postcodes: ["78701", "78702"] },
      { name: "Austin", feature_code: "PPLA", country: "United States", country_code: "US", admin1: "Texas", latitude: 30.2, longitude: -97.7 },
      { name: "Paris", feature_code: "PPLC", country: "France", country_code: "FR", admin1: "Île-de-France", latitude: 48.85341, longitude: 2.3488 },
    ],
  });
  assert.deepEqual(out.map((p) => [p.name, p.kind, p.region, p.zip]), [["India", "country", null, null], ["Austin", "city", "Texas", "78701"], ["Paris", "city", "Île-de-France", null]]);
  assert.equal(out[1].lat, 30.27);
  assert.deepEqual(parseGeocode({}), []);
});

test("a place report needs a name and real coordinates", () => {
  assert.equal(readPlace(new URLSearchParams("name=X&lat=91&lon=0")), null);
  assert.equal(readPlace(new URLSearchParams("lat=1&lon=2")), null);
  assert.deepEqual(readPlace(new URLSearchParams("name=Hyderabad&region=Telangana&country=India&cc=in&lat=17.38&lon=78.46")), hyd);
});

test("weather in the place's own units", () => {
  assert.ok(usesFahrenheit("US") && !usesFahrenheit("IN"));
  const w = parseWeather({ timezone: "Asia/Kolkata", current: { time: "2026-10-30T15:00", temperature_2m: 29.6, apparent_temperature: 33.2, weather_code: 2, is_day: 1 }, daily: { temperature_2m_max: [31.2], temperature_2m_min: [21.8], precipitation_probability_max: [20] } }, "IN");
  assert.deepEqual(w, { unit: "C", time: "2026-10-30T15:00", timezone: "Asia/Kolkata", temp: 30, feels: 33, code: 2, isDay: 1, hi: 31, lo: 22, rain: 20 });
});

test("news searches name a town with its state or country", () => {
  assert.deepEqual(newsQueries(hyd), { bing: ['"Hyderabad" Telangana', "Hyderabad India"], google: '"Hyderabad" Telangana', cc: "IN" });
  assert.equal(newsQueries({ name: "Singapore", region: "Singapore", country: "Singapore", cc: "SG", kind: "city" }).google, '"Singapore" Singapore');
  assert.deepEqual(newsQueries({ name: "Japan", country: "Japan", cc: "JP", kind: "country" }).bing, ['"Japan"', "Japan news"]);
});

test("a report still comes back when the outside services fail", async () => {
  const real = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: false, status: 503 });
  try {
    const r = await placeReport({ ...hyd, country: "United States", cc: "US" });
    assert.equal(r.mapCountry, "United States of America");
    assert.equal(r.weather, null);
    assert.deepEqual(r.news, []);
    assert.ok(r.errors.weather);
  } finally {
    globalThis.fetch = real;
  }
});

test("adding, retagging, moving and removing places", () => {
  let list = addPlace([], hyd, "home", 1000);
  assert.equal(list.length, 1);
  assert.equal(list[0].seen, 1000);
  list = addPlace(list, { ...hyd }, "college");
  assert.equal(list.length, 1);
  assert.equal(list[0].tag, "college");
  const paris = { name: "Paris", region: "Île-de-France", country: "France", cc: "FR", lat: 48.85, lon: 2.35, kind: "city" };
  list = addPlace(list, paris, "trip");
  assert.deepEqual(movePlace(list, paris, -1).map((p) => p.name), ["Paris", "Hyderabad"]);
  assert.equal(movePlace(list, paris, 1), list);
  assert.deepEqual(removePlace(list, hyd).map((p) => p.name), ["Paris"]);
  let full = [];
  for (let i = 0; i < MAX_PLACES; i++) full = addPlace(full, { ...paris, name: `P${i}` }, "curious");
  assert.equal(addPlace(full, hyd, "home"), null);
});

test("first guess at why: hometown, then home country, then curious", () => {
  assert.equal(suggestTag(hyd, []), "home");
  assert.equal(suggestTag(hyd, [{ tag: "home" }]), "curious");
  assert.equal(suggestTag({ kind: "country" }, []), "country");
});

test("what's new is measured from the last visit, steady for half an hour", () => {
  const h = 60 * 60 * 1000;
  const p = { seen: 0, prevSeen: 0 };
  const first = markSeen(p, 10 * h);
  assert.equal(first.prevSeen, 0);
  // A reload ten minutes later keeps the same starting point.
  assert.equal(markSeen(first, 10 * h + 10 * 60 * 1000).prevSeen, 0);
  // Coming back the next day counts from the last look.
  assert.equal(markSeen(first, 34 * h).prevSeen, 10 * h);
});

test("main-feed stories match a country by place and a town by name", () => {
  const stories = [
    { title: "Floods in Hyderabad leave thousands stranded", link: "a", place: "India" },
    { title: "Hyderabadi biryani wins prize", link: "b", place: "India" },
    { title: "Election in Delhi", link: "c", place: "India" },
  ];
  assert.deepEqual(fromMainFeed(hyd, "India", stories).map((s) => s.link), ["a"]);
  assert.deepEqual(fromMainFeed({ name: "India", kind: "country" }, "India", stories).map((s) => s.link), ["a", "b", "c"]);
  assert.deepEqual(fromMainFeed({ name: "India", kind: "country" }, null, stories), []);
});

test("one copy of each story, main feed first", () => {
  const out = mergeStories([{ title: "Floods in Hyderabad leave thousands stranded", link: "a" }], [{ title: "Floods in Hyderabad leave thousands stranded overnight", link: "x" }, { title: "Metro line opens", link: "y" }, { title: "Metro", link: "y" }]);
  assert.deepEqual(out.map((s) => s.link), ["a", "y"]);
});

test("report links are rounded and stable", () => {
  assert.equal(reportQuery({ ...hyd, lat: 17.38504, lon: 78.48667 }), "name=Hyderabad&lat=17.39&lon=78.49&kind=city&region=Telangana&country=India&cc=IN");
  assert.equal(placeId(hyd), "hyderabad, telangana, india");
});

test("a broken saved list reads as empty", () => {
  assert.deepEqual(loadPlaces({ getItem: () => "{oops" }), []);
  assert.deepEqual(loadPlaces({ getItem: () => JSON.stringify([{ name: "X" }, hyd]) }), [hyd]);
});
