import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_LOCAL, localPlace, weatherSummary, topCountries, photosFrom, playStreak, buildPreview, homePreview, slideOrder, wrap, PREVIEW_KEYS } from "../public/spotlight-lib.js";

const wx = {
  current: { temperature_2m: 51.6, apparent_temperature: 48.2, weather_code: 2, is_day: 1, wind_speed_10m: 9.4, relative_humidity_2m: 61 },
  daily: {
    time: ["2026-11-06", "2026-11-07", "2026-11-08"],
    weather_code: [2, 61, 0],
    temperature_2m_max: [55.2, 50.1, 58],
    temperature_2m_min: [44, 41.6, 45],
    precipitation_probability_max: [10, 80, 0],
    sunrise: ["2026-11-06T06:35"],
    sunset: ["2026-11-06T16:42"],
  },
};
const stories = [
  { image: "a.jpg", title: "One", source: "BBC", place: "France" },
  { image: "b.jpg", title: "Two", source: "NPR", place: "France" },
  { image: "a.jpg", title: "Dup", source: "BBC", place: "Japan" },
  { image: "c.jpg", title: "Three", source: "Guardian" },
];
const tile = { name: "Local", icon: "📍", href: "local.html" };

test("readers without a zip get New York City, and nothing else changes", () => {
  assert.equal(localPlace(null).zip, "10001");
  assert.equal(localPlace(null).isDefault, true);
  assert.equal(localPlace({ city: "Austin" }).isDefault, true, "a card without coordinates falls back");
  const mine = localPlace({ zip: "78701", city: "Austin", lat: "30.27", lon: "-97.74" });
  assert.equal(mine.isDefault, false);
  assert.equal(mine.lat, 30.27);
  assert.ok(Object.isFrozen(DEFAULT_LOCAL));
});

test("weather summary reads Open-Meteo's answer", () => {
  const w = weatherSummary(wx);
  assert.equal(w.temp, 52);
  assert.equal(w.label, "Partly cloudy");
  assert.equal(w.days.length, 3);
  assert.equal(w.days[0].day, "Today");
  assert.equal(w.days[1].day, "Sat");
  assert.equal(w.days[1].rain, 80);
  assert.equal(w.sunset, "4:42 pm");
  assert.equal(weatherSummary(null), null);
  assert.equal(weatherSummary({ current: {} }), null);
});

test("Local preview names New York City for the default", () => {
  const p = buildPreview("local", tile, { wx });
  assert.match(p.title, /52° and partly cloudy in New York City/);
  assert.match(p.sub, /until you set your zip/);
  assert.equal(p.days.length, 3);
  const q = buildPreview("local", tile, { localCard: { zip: "78701", city: "Austin", lat: 30, lon: -97 } });
  assert.match(q.title, /Austin/);
  assert.equal(q.cta, "Open Austin");
});

test("countries, photos and streaks", () => {
  assert.deepEqual(topCountries(stories, 1), { total: 2, top: [{ label: "France", value: 2 }] });
  assert.deepEqual(photosFrom(stories).map((p) => p.image), ["a.jpg", "b.jpg", "c.jpg"]);
  const now = Date.parse("2026-11-06T12:00:00Z");
  assert.equal(playStreak({ "2026-11-05": { done: true }, "2026-11-04": { done: true }, "2026-11-02": { done: true } }, now), 2);
  assert.equal(playStreak(null, now), 0);
});

test("every builder copes with empty data", () => {
  for (const k of PREVIEW_KEYS) {
    const p = buildPreview(k, { name: k, icon: "", href: `${k}.html` }, {});
    if (p) {
      assert.equal(typeof p.title, "string", k);
      assert.ok(Array.isArray(p.photos) && Array.isArray(p.chips), k);
    }
  }
  assert.equal(buildPreview("lang", tile, {}), null);
  assert.equal(homePreview({ stories: [] }), null);
});

test("calendar preview lists what's coming", () => {
  const events = [{ id: "x", name: "Diwali", emoji: "🪔", kind: "festival", dates: [{ date: "2026-11-08" }], terms: ["diwali"] }];
  const p = buildPreview("cal", { name: "Calendar", icon: "📅", href: "calendar.html" }, { events, now: Date.parse("2026-11-06T12:00:00") });
  assert.equal(p.list[0].label, "Diwali");
  assert.equal(p.list[0].note, "In 2 days");
});

test("the slideshow comes back to the front page every few tiles", () => {
  assert.deepEqual(slideOrder(["a", "b", "c", "d", "e"], { every: 2 }), ["home", "a", "b", "home", "c", "d", "home", "e"]);
  assert.deepEqual(slideOrder(["a", "b"], { home: false }), ["a", "b"]);
  assert.equal(wrap(-1, 5), 4);
  assert.equal(wrap(5, 5), 0);
  const h = homePreview({ stories, updated: new Date(Date.now() - 5 * 60e3).toISOString() });
  assert.match(h.sub, /4 photos from 3 newsrooms · updated 5 min ago/);
});
