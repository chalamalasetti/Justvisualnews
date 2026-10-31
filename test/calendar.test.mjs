import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  fromNager, expandItems, mergeAll, monthGrid, dayIndex, upcoming, countdown, guessCountry, cleanCountries, flag,
  photosFor, staleItems, toICS, nationalFallback, termsFrom, dateRange, filterKinds, MAX_COUNTRIES,
} from "../public/calendar-lib.js";
import { readQuery, cleanHolidays, cleanCountries as apiCountries, holidaysUrl } from "../api/holidays.js";

const events = JSON.parse(readFileSync(new URL("../public/events.json", import.meta.url), "utf8"));

test("US national public holidays are called federal; state ones are marked", () => {
  const t = fromNager({ date: "2026-11-26", name: "Thanksgiving Day", localName: "Thanksgiving Day", global: true, types: ["Public"] }, "US");
  assert.equal(t.badge, "Federal holiday");
  assert.equal(t.dayOff, true);
  assert.equal(t.emoji, "🦃");
  const s = fromNager({ date: "2026-03-31", name: "César Chávez Day", global: false, counties: ["US-CA", "US-TX"], types: ["Observance"] }, "US");
  assert.equal(s.badge, "Observance");
  assert.equal(s.dayOff, false);
  assert.deepEqual(s.regions, ["CA", "TX"]);
  const r = fromNager({ date: "2026-08-03", name: "Summer Bank Holiday", global: false, counties: ["GB-SCT"], types: ["Public"] }, "GB");
  assert.equal(r.badge, "In some regions");
  assert.equal(fromNager({ date: "bad", name: "x" }, "US"), null);
  assert.equal(fromNager({ date: "2026-01-01", name: "New Year's Day", localName: "Neujahr", types: ["Public"] }, "DE").local, "Neujahr");
});

test("festivals expand for the years asked, yearly ones repeat", () => {
  const out = expandItems(events.items, [2026, 2027]);
  const diwali = out.filter((e) => e.name === "Diwali").map((e) => e.date);
  assert.deepEqual(diwali, ["2026-11-08", "2027-10-29"]);
  const xmas = out.filter((e) => e.name === "Christmas").map((e) => e.date);
  assert.deepEqual(xmas, ["2026-12-25", "2027-12-25"]);
  const hanukkah = out.find((e) => e.id === "hanukkah-2027");
  assert.equal(hanukkah.end, "2028-01-01");
  assert.ok(out.every((e) => e.end >= e.date));
});

test("every events.json item is well formed", () => {
  const ids = new Set();
  for (const it of events.items) {
    assert.ok(it.id && !ids.has(it.id), `unique id ${it.id}`);
    ids.add(it.id);
    assert.ok(it.name && it.emoji && ["festival", "event", "day", "sky"].includes(it.kind), it.id);
    assert.ok(it.md || it.dates?.length, `${it.id} has a date`);
    if (it.md) assert.match(it.md, /^\d{2}-\d{2}$/);
    for (const d of it.dates ?? []) {
      assert.ok(!Number.isNaN(Date.parse(d.date)), `${it.id} ${d.date}`);
      if (d.end) assert.ok(d.end >= d.date, `${it.id} end after start`);
    }
    for (const cc of [...(it.where ?? []), ...(it.off ?? [])]) assert.match(cc, /^[A-Z]{2}$/);
    assert.ok(it.terms?.length, `${it.id} has terms`);
  }
});

test("moving festivals have a date in the next 60 days' worth of listing", () => {
  // Fails once a year as a reminder to add next year's lunar dates to events.json.
  const today = new Date().toISOString().slice(0, 10);
  assert.deepEqual(staleItems(events.items, today, 60), []);
  assert.deepEqual(staleItems([{ id: "x", kind: "festival", dates: [{ date: "2026-01-01" }] }], "2026-11-01"), ["x"]);
});

test("a festival that is also a public holiday shows once, with the day off", () => {
  const items = expandItems(events.items, [2026]);
  const sg = fromNager({ date: "2026-11-08", name: "Deepavali", types: ["Public"] }, "SG");
  const us = fromNager({ date: "2026-12-25", name: "Christmas Day", types: ["Public"] }, "US");
  const gb = fromNager({ date: "2026-12-25", name: "Christmas Day", types: ["Public"] }, "GB");
  const nyUS = fromNager({ date: "2026-01-01", name: "New Year's Day", types: ["Public"] }, "US");
  const nyIN = fromNager({ date: "2026-01-01", name: "New Year's Day", types: ["Public"] }, "IN");
  const all = mergeAll([sg, us, gb, nyUS, nyIN], items, ["US", "GB", "SG"]);
  const diwali = all.filter((e) => e.date === "2026-11-08");
  assert.equal(diwali.length, 1);
  assert.deepEqual(diwali[0].holidayIn, ["SG"]);
  assert.deepEqual(diwali[0].alsoNamed, ["Deepavali"]);
  const xmas = all.filter((e) => e.date === "2026-12-25");
  assert.equal(xmas.length, 1);
  assert.deepEqual(xmas[0].holidayIn.sort(), ["GB", "US"]);
  const ny = all.filter((e) => e.date === "2026-01-01" && e.kind === "holiday");
  assert.equal(ny.length, 1);
  assert.deepEqual(ny[0].ccs, ["US", "IN"]);
  // India's gazetted festival days come from events.json when Nager.Date has nothing.
  const holi = mergeAll([], items, ["IN"]).find((e) => e.name === "Holi");
  assert.deepEqual(holi.holidayIn, ["IN"]);
});

test("India gets its national days from the built-in list", () => {
  const list = nationalFallback(events.national, "IN", 2027);
  assert.deepEqual(list.map((h) => h.date), ["2027-01-26", "2027-08-15", "2027-10-02"]);
  assert.equal(list[0].badge, "Public holiday");
  assert.deepEqual(nationalFallback(events.national, "US", 2027), []);
});

test("month grid pads to whole weeks", () => {
  const nov = monthGrid(2026, 10);
  assert.equal(nov[0][0], "2026-11-01"); // a Sunday
  assert.ok(nov.every((w) => w.length === 7));
  assert.equal(nov.flat().filter(Boolean).length, 30);
  const novMon = monthGrid(2026, 10, { mondayFirst: true });
  assert.deepEqual(novMon[0].slice(0, 7), [null, null, null, null, null, null, "2026-11-01"]);
  assert.equal(monthGrid(2027, 1).flat().filter(Boolean).length, 28);
});

test("day index spreads short runs and marks only ends of long ones", () => {
  const items = [
    { id: "a", date: "2026-11-09", end: "2026-11-20", name: "COP", kind: "event" },
    { id: "b", date: "2026-12-04", end: "2026-12-06", name: "H", kind: "festival" },
  ];
  const idx = dayIndex(items, "2026-11-01", "2026-12-31");
  assert.ok(idx.has("2026-11-09") && idx.has("2026-11-20") && !idx.has("2026-11-15"));
  assert.ok(idx.has("2026-12-05"));
});

test("upcoming and countdowns", () => {
  const items = expandItems(events.items, [2026, 2027]);
  const up = upcoming(items, "2026-10-31", 14);
  assert.equal(up[0].name, "Halloween");
  assert.ok(up.some((e) => e.name === "Diwali"));
  assert.ok(!up.some((e) => e.name === "Christmas"));
  assert.equal(countdown({ date: "2026-11-01", end: "2026-11-01" }, "2026-10-31"), "Tomorrow");
  assert.equal(countdown({ date: "2026-11-08", end: "2026-11-08" }, "2026-10-31"), "In 8 days");
  assert.equal(countdown({ date: "2026-10-31", end: "2026-10-31" }, "2026-10-31"), "Today");
  assert.equal(countdown({ date: "2026-11-09", end: "2026-11-20" }, "2026-11-10"), "On now · until Nov 20");
  assert.equal(dateRange({ date: "2026-11-09", end: "2026-11-20" }), "Nov 9 – 20");
  assert.equal(dateRange({ date: "2026-12-25", end: "2026-12-25" }), "Fri, Dec 25");
  assert.equal(filterKinds(items, ["sky"]).every((e) => e.kind === "sky"), true);
});

test("country is guessed from the language setting, never asked", () => {
  assert.equal(guessCountry(["en-IN", "en"]), "IN");
  assert.equal(guessCountry(["fr"]), "US");
  assert.equal(guessCountry(["en-XX", "de-DE"], new Set(["DE", "US"])), "DE");
  assert.deepEqual(cleanCountries(["us", "IN", "us", "nope", "GB", "DE"]), ["US", "IN", "GB"].slice(0, MAX_COUNTRIES));
  assert.equal(flag("US"), "🇺🇸");
});

test("news photos match whole words only", () => {
  const stories = [
    { title: "Diwali lights up Mumbai", image: "a.jpg" },
    { title: "Halloweeny vibes", image: "b.jpg" },
    { title: "Diwali shoppers", image: null },
  ];
  assert.deepEqual(photosFor({ terms: ["diwali"] }, stories).map((s) => s.image), ["a.jpg"]);
  assert.deepEqual(photosFor({ terms: ["halloween"] }, stories), []);
  assert.deepEqual(termsFrom("Thanksgiving Day"), ["thanksgiving day", "thanksgiving"]);
});

test(".ics has all-day events ending the day after", () => {
  const ics = toICS([{ id: "x", date: "2026-12-04", end: "2026-12-12", name: "Hanukkah", emoji: "🕎", approx: false, note: "Begins at sundown; really" }], Date.UTC(2026, 9, 31));
  assert.match(ics, /DTSTART;VALUE=DATE:20261204/);
  assert.match(ics, /DTEND;VALUE=DATE:20261213/);
  assert.match(ics, /SUMMARY:🕎 Hanukkah/);
  assert.ok(ics.includes(String.raw`DESCRIPTION:Begins at sundown\; really`));
  assert.ok(ics.endsWith("END:VCALENDAR\r\n"));
});

test("holiday API checks its input and trims Nager.Date answers", () => {
  assert.deepEqual(readQuery(new URLSearchParams("cc=us&year=2026")), { cc: "US", year: 2026 });
  assert.equal(readQuery(new URLSearchParams("cc=USA&year=2026")), null);
  assert.equal(readQuery(new URLSearchParams("cc=US&year=1900")), null);
  assert.deepEqual(readQuery(new URLSearchParams("list=countries")), { list: true });
  assert.equal(holidaysUrl("US", 2026), "https://date.nager.at/api/v3/PublicHolidays/2026/US");
  const h = cleanHolidays([{ date: "2026-07-04", localName: "Independence Day", name: "Independence Day", countryCode: "US", fixed: false, global: true, counties: null, launchYear: 1776, types: ["Public"] }, { date: "x" }]);
  assert.deepEqual(h, [{ date: "2026-07-04", name: "Independence Day", localName: "Independence Day", global: true, counties: null, types: ["Public"] }]);
  assert.deepEqual(apiCountries([{ countryCode: "US", name: "United States" }, { countryCode: "?" }]), [{ cc: "US", name: "United States" }]);
});
