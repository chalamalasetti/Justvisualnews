import { test } from "node:test";
import assert from "node:assert/strict";
import { QUOTES, quoteFor, brightEvents, pictureOfDay, buildLift } from "../scripts/lift.mjs";
import handler, { moodOf, skyFor } from "../api/sky.js";

test("quote of the day is the same all day and changes the next day", () => {
  assert.deepEqual(quoteFor("2026-10-30"), quoteFor("2026-10-30"));
  assert.notDeepEqual(quoteFor("2026-10-30"), quoteFor("2026-10-31"));
  assert.ok(QUOTES.every(([text, author]) => text.length > 10 && author));
});

test("on this day keeps hopeful events and drops grim ones", () => {
  const events = [
    { year: 1914, text: "A battle begins near the river, killing hundreds." },
    { year: 1961, text: "The Soviet Union detonates a bomb." },
    { year: 1888, text: "John Loud patents the ballpoint pen." },
    { year: 1969, text: "The first message is sent over ARPANET.", pages: [{ thumbnail: { source: "t.jpg" }, content_urls: { desktop: { page: "https://en.wikipedia.org/wiki/ARPANET" } } }] },
  ];
  const out = brightEvents(events);
  assert.deepEqual(out.map((e) => e.year), [1969, 1888]);
  assert.equal(out[0].image, "t.jpg");
  assert.equal(out[0].link, "https://en.wikipedia.org/wiki/ARPANET");
});

test("picture of the day is credited and linked", () => {
  const p = pictureOfDay({
    title: "File:Lake.jpg",
    thumbnail: { source: "https://upload.wikimedia.org/lake.jpg", width: 640, height: 427 },
    description: { text: "A <i>calm</i> lake at dawn" },
    artist: { text: "Jane Doe" },
    license: { type: "CC BY-SA 4.0" },
    file_page: "https://commons.wikimedia.org/wiki/File:Lake.jpg",
  });
  assert.equal(p.caption, "A calm lake at dawn");
  assert.equal(p.artist, "Jane Doe");
  assert.equal(p.license, "CC BY-SA 4.0");
  assert.equal(pictureOfDay({}), null);
});

test("a failed feed still leaves the quote", async () => {
  const lift = await buildLift({ date: "2026-10-30", fetchFeatured: async () => { throw new Error("down"); } });
  assert.ok(lift.quote.text);
  assert.equal(lift.picture, undefined);
});

test("weather codes map to page moods", () => {
  assert.equal(moodOf(0, true), "sunny");
  assert.equal(moodOf(0, false), "starry");
  assert.equal(moodOf(3), "cloudy");
  assert.equal(moodOf(45), "mist");
  assert.equal(moodOf(63), "rain");
  assert.equal(moodOf(73), "snow");
  assert.equal(moodOf(95), "storm");
});

test("sky uses Fahrenheit in the US and Celsius elsewhere", async () => {
  const fetchJson = async () => ({ current: { temperature_2m: 20, weather_code: 61, is_day: 1 } });
  assert.deepEqual(await skyFor({ lat: 40, lon: -74, city: "New York", country: "US" }, { fetchJson }), { mood: "rain", label: "Rainy", city: "New York", temp: 68, unit: "°F", isDay: true });
  assert.equal((await skyFor({ lat: 51, lon: 0, country: "GB" }, { fetchJson })).unit, "°C");
});

test("sky API answers without a location and is never shared-cached", async () => {
  let status, headers, body;
  const res = { writeHead: (s, h) => ((status = s), (headers = h), res), end: (b) => (body = JSON.parse(b)) };
  await handler({ url: "/api/sky", headers: {} }, res);
  assert.equal(status, 200);
  assert.deepEqual(body, { mood: null });
  assert.match(headers["cache-control"], /^private/);
});
