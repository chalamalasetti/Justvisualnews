import { test } from "node:test";
import assert from "node:assert/strict";
import { weekStart, pickWeek, mergeWeeks, renderWeeklyRss, isReady } from "../scripts/weekly.mjs";

const photo = (date, i, source = `${date}-S${i}`) => ({
  id: `${date}-${i}`.replace(/-/g, "").slice(0, 10),
  title: `${date} #${i}`,
  link: `https://example.com/${date}/${i}`,
  image: `https://img.example.com/${date}-${i}.jpg`,
  source,
  category: "world",
  published: `${date}T08:00:00Z`,
});
const day = (date, n = 10, source) => ({ date, created: `${date}T00:30:00Z`, photos: Array.from({ length: n }, (_, i) => photo(date, i, source)) });

test("weekStart: weeks run Monday to Sunday", () => {
  assert.equal(weekStart("2026-10-26"), "2026-10-26"); // Monday
  assert.equal(weekStart("2026-10-29"), "2026-10-26");
  assert.equal(weekStart("2026-11-01"), "2026-10-26"); // Sunday
  assert.equal(weekStart("2026-11-02"), "2026-11-02");
});

test("pickWeek: every day's lead photo first, newest day first", () => {
  const digests = ["2026-10-26", "2026-10-27", "2026-10-28", "2026-10-29", "2026-10-30", "2026-10-31", "2026-11-01"].map((d) => day(d));
  const week = pickWeek(digests, "2026-10-26");
  assert.equal(week.length, 10);
  for (const d of digests) assert.ok(week.some((p) => p.title === `${d.date} #0`), d.date);
  assert.deepEqual(week.slice(0, 7).map((p) => p.date), digests.map((d) => d.date).reverse());
  assert.ok(week.slice(0, 7).every((p) => p.title.endsWith("#0")));
  assert.equal(new Set(week.map((p) => p.link)).size, 10);
});

test("pickWeek: skips repeats across days and keeps sources varied", () => {
  const a = day("2026-10-27", 10, "BBC");
  const b = { ...day("2026-10-28", 10), photos: [a.photos[0], ...day("2026-10-28", 9).photos] };
  const week = pickWeek([a, b], "2026-10-26");
  assert.equal(week.filter((p) => p.link === a.photos[0].link).length, 1);
  assert.equal(week.length, 10);
  // Only one day of BBC: the cap loosens rather than leave the week short.
  const thin = pickWeek([day("2026-10-27", 10, "BBC")], "2026-10-26");
  assert.equal(thin.length, 10);
});

test("mergeWeeks: rebuilds the running week, keeps finished ones", () => {
  const now = Date.parse("2026-11-03T12:00:00Z"); // Tuesday
  const old = { start: "2026-10-26", end: "2026-11-01", photos: [photo("2026-10-26", 0)] };
  const digests = [day("2026-11-03"), day("2026-11-02"), day("2026-11-01"), day("2026-10-31")];
  const weeks = mergeWeeks([old, { start: "bad" }], digests, now);
  assert.deepEqual(weeks.map((w) => w.start), ["2026-11-02", "2026-10-26"]);
  assert.equal(weeks[1], old);
  assert.equal(weeks[0].end, "2026-11-08");
  assert.equal(weeks[0].photos.length, 10);
  // With nothing saved, last week is rebuilt from the days still on hand.
  assert.equal(mergeWeeks([], digests, now)[1].photos[0].date, "2026-11-01");
});

test("weekly RSS: only weeks that have reached their Sunday", () => {
  const weeks = [
    { start: "2026-11-02", end: "2026-11-08", photos: [photo("2026-11-02", 0)] },
    { start: "2026-10-26", end: "2026-11-01", photos: [{ ...photo("2026-10-26", 0), title: 'A <b> & "c"' }] },
  ];
  const now = Date.parse("2026-11-03T12:00:00Z");
  assert.ok(isReady(weeks[1], now) && !isReady(weeks[0], now));
  const xml = renderWeeklyRss(weeks, "https://a.b", now);
  assert.equal((xml.match(/<item>/g) ?? []).length, 1);
  assert.match(xml, /<link>https:\/\/a.b\/week.html\?w=2026-10-26<\/link>/);
  assert.match(xml, /justvisualnews-weekly-2026-10-26/);
  assert.match(xml, /The week in 1 photos · October 26 to November 1, 2026/);
  assert.doesNotMatch(xml, /<b>/);
  assert.match(xml, /atom:link href="https:\/\/a.b\/weekly.xml"/);
});
