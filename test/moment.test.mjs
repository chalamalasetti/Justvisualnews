import test from "node:test";
import assert from "node:assert/strict";
import { QUOTES, quoteFor, phaseFor, conditionFor, skyFor, brightEvents, stripHtml } from "../public/moment-lib.js";

test("quote changes daily and cycles through the list", () => {
  const a = quoteFor(new Date(2026, 9, 30, 9));
  assert.deepEqual(a, quoteFor(new Date(2026, 9, 30, 23)));
  assert.notDeepEqual(a, quoteFor(new Date(2026, 9, 31, 9)));
  assert.ok(QUOTES.every(([t, by]) => t.length > 10 && by));
  assert.equal(new Set(QUOTES.map((q) => q[0])).size, QUOTES.length);
});

test("time of day and weather moods", () => {
  assert.equal(phaseFor(6), "dawn");
  assert.equal(phaseFor(12), "day");
  assert.equal(phaseFor(18), "golden");
  assert.equal(phaseFor(20), "dusk");
  assert.equal(phaseFor(2), "night");
  assert.equal(conditionFor(0), "clear");
  assert.equal(conditionFor(3), "cloudy");
  assert.equal(conditionFor(61), "rain");
  assert.equal(conditionFor(73), "snow");
  assert.equal(conditionFor(95), "storm");
  assert.equal(conditionFor(undefined), null);
});

test("sky falls back to the clock and trusts is_day", () => {
  assert.equal(skyFor({ hour: 13 }).phase, "day");
  assert.equal(skyFor({ hour: 13, code: 0, isDay: 0 }).phase, "dusk");
  const rain = skyFor({ hour: 13, code: 63, isDay: 1 });
  assert.equal(rain.cond, "rain");
  assert.match(rain.a, /^\d+ \d+ \d+$/);
});

test("on this day prefers bright events and drops grim ones", () => {
  const out = brightEvents([
    { year: 1914, text: "A battle begins near the river." },
    { year: 1950, text: "The city library opens to the public.", pages: [{ thumbnail: { source: "x" } }] },
    { year: 1990, text: "A new bakery is built." },
    { year: 2001, text: "Dozens killed in a crash." },
  ]);
  assert.deepEqual(out.map((e) => e.year), [1950, 1990]);
  assert.equal(stripHtml("<p>Sun &amp; sea</p>"), "Sun & sea");
});
