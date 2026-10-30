import { test } from "node:test";
import assert from "node:assert/strict";
import { kindOf, sameCountry, placeCandidates, bboxAround, skyStats, windows, clearestDay, beforeAfter, mergeArchive, eventLikeTitle, wmsUrl, usable } from "../scripts/compare.mjs";
import { compareHtml, relation, panelsOf, panelHtml } from "../public/visual-lib.js";
import { explainerPage } from "../api/explain.js";

const flood = [
  { source: "BBC", link: "https://b/1", title: "Floods sweep through Paiporta as rivers burst their banks", summary: "Rescuers reached Paiporta on Wednesday. Valencia's regional government said dozens had died.", published: "2026-10-26T09:00:00Z" },
  { source: "Guardian", link: "https://g/1", title: "Spain flooding: death toll rises in Valencia region", summary: "Residents of Paiporta cleared mud from streets.", published: "2026-10-27T06:00:00Z" },
];

test("kind: disasters in the headlines, not figures of speech", () => {
  assert.equal(kindOf(flood).kind, "flood");
  assert.equal(kindOf([{ title: "Wildfire forces thousands to flee near Athens" }]).kind, "fire");
  assert.equal(kindOf([{ title: "Hurricane Melissa slams Jamaica" }]).kind, "storm");
  assert.equal(kindOf([{ title: "Political earthquake as ruling party loses" }]), null);
  assert.equal(kindOf([{ title: "Shops flooded with orders after sale" }, { title: "A flood of complaints" }]), null);
  assert.equal(kindOf([{ title: "Factory blaze injures three" }]), null, "a building fire is too small to see from orbit");
  // Only the lead headline, or two outlets, decide it.
  assert.equal(kindOf([{ title: "Budget vote delayed" }, { title: "Also: floods in Kerala" }]), null);
});

test("place: GeoNames spelling of world-atlas countries, names most outlets use first", () => {
  assert.ok(sameCountry("United States of America", "United States"));
  assert.ok(sameCountry("Spain", "spain"));
  assert.ok(!sameCountry("Spain", "Mexico"));
  assert.ok(!sameCountry(null, "Spain"));
  const names = placeCandidates(flood, kindOf(flood));
  assert.equal(names[0], "Paiporta");
  assert.ok(!names.includes("Spain"));
  assert.ok(eventLikeTitle("2024 Spanish floods"));
  assert.ok(!eventLikeTitle("Pedro Sánchez"));
});

test("box: 4:3, centred, wider in degrees away from the equator", () => {
  const [w, s, e, n] = bboxAround({ lat: 60, lon: 10 }, 0.2);
  assert.ok(Math.abs((n + s) / 2 - 60) < 1e-6 && Math.abs((w + e) / 2 - 10) < 1e-6);
  assert.ok(Math.abs(e - w - (0.2 * 4) / 3 / 0.5) < 1e-3);
  const url = new URL(wmsUrl("S30", [1, 2, 3, 4], "2026-10-01"));
  assert.equal(url.searchParams.get("BBOX"), "1,2,3,4");
  assert.equal(url.searchParams.get("TIME"), "2026-10-01");
  assert.equal(url.searchParams.get("LAYERS"), "HLS_S30_Nadir_BRDF_Adjusted_Reflectance");
});

test("sky: no-data and cloud measured separately", () => {
  const px = (r, g, b, a = 255) => [r, g, b, a];
  const data = Uint8Array.from([...px(0, 0, 0, 0), ...px(230, 232, 235), ...px(60, 90, 40), ...px(70, 100, 50)]);
  const s = skyStats(data, 4);
  assert.equal(s.nodata, 0.25);
  assert.equal(s.cloud, 0.3333);
  assert.ok(!usable(s));
  assert.ok(usable(skyStats(Uint8Array.from([...px(60, 90, 40), ...px(70, 100, 50)]), 4)));
});

test("windows: before ends three days ahead of the first report; after runs to today", () => {
  const w = windows("2026-10-26", "2026-10-30");
  assert.equal(w.before[0], "2026-10-23");
  assert.equal(w.before.length, 24);
  assert.deepEqual(w.after, ["2026-10-30", "2026-10-29", "2026-10-28", "2026-10-27", "2026-10-26"]);
  const k = windows("2023-08-08", "2026-10-30", { known: true });
  assert.equal(k.before[0], "2023-08-07");
  assert.equal(k.after[0], "2023-08-09");
  assert.equal(k.after.length, 21);
});

// A fake GIBS: clear on the given days for the given layers, cloudy otherwise.
const sky = (clear) => async (url) => {
  const q = new URL(url).searchParams;
  const key = `${q.get("LAYERS").slice(0, 8)} ${q.get("TIME")}`;
  return clear.some((c) => key.startsWith(c.split(" ")[0]) && key.endsWith(c.split(" ")[1])) ? { nodata: 0, cloud: 0.01, score: 0.01 } : { nodata: 0, cloud: 0.8, score: 0.8 };
};

test("clearest day: the nearest clear one, never a cloudy one", async () => {
  const days = ["2026-10-23", "2026-10-22", "2026-10-21", "2026-10-20", "2026-10-19"];
  const pick = await clearestDay("fine", [0, 0, 1, 1], days, { fetchImage: sky(["HLS_L30_ 2026-10-21", "HLS_S30_ 2026-10-19"]) });
  assert.equal(pick.date, "2026-10-21");
  assert.equal(pick.layer, "L30");
  assert.equal(await clearestDay("fine", [0, 0, 1, 1], days, { fetchImage: sky([]) }), null);
});

const geo = async (url) => {
  if (url.includes("open-meteo")) {
    return new URL(url).searchParams.get("name") === "Paiporta"
      ? { results: [{ id: 2513040, name: "Paiporta", latitude: 39.428, longitude: -0.418, feature_code: "PPLA3", country: "Spain", admin1: "Valencia" }] }
      : { results: [{ id: 1, name: "Valencia", latitude: 10.16, longitude: -68, feature_code: "PPLA", country: "Venezuela" }] };
  }
  return {};
};

test("before and after: real dates from the satellite, place from GeoNames, credited", async () => {
  const item = { id: "abc", place: "Spain", members: flood };
  const c = await beforeAfter(item, { fetchJson: geo, fetchImage: sky(["HLS_S30_ 2026-10-18", "HLS_L30_ 2026-10-29"]), now: Date.parse("2026-10-30T09:00:00Z") });
  assert.equal(c.kind, "flood");
  assert.equal(c.place.name, "Paiporta");
  assert.equal(c.place.from, "GeoNames");
  assert.equal(c.before.date, "2026-10-18");
  assert.equal(c.after.date, "2026-10-29");
  assert.equal(c.before.sat, "Sentinel-2");
  assert.equal(c.after.sat, "Landsat 8/9");
  assert.equal(c.firstReport.day, "2026-10-26");
  assert.match(c.before.url, /TIME=2026-10-18/);
  assert.match(c.worldview, /worldview\.earthdata\.nasa\.gov/);
  assert.ok(c.credits.some((x) => /Copernicus Sentinel/.test(x)));
  // Without a clear 30 m view it falls back to the wide one; without any, nothing.
  const wide = await beforeAfter(item, { fetchJson: geo, fetchImage: sky(["VIIRS_NO 2026-10-20", "VIIRS_NO 2026-10-30"]), now: Date.parse("2026-10-30T09:00:00Z") });
  assert.equal(wide.family, "wide");
  assert.equal(wide.after.date, "2026-10-30");
  assert.equal(await beforeAfter(item, { fetchJson: geo, fetchImage: sky([]), now: Date.parse("2026-10-30T09:00:00Z") }), null);
  // No country to check against, or a town abroad with the same name: no guess.
  assert.equal(await beforeAfter({ ...item, place: null }, { fetchJson: geo, fetchImage: sky(["HLS_S30_ 2026-10-18", "HLS_L30_ 2026-10-29"]) }), null);
  assert.equal(await beforeAfter({ id: "x", place: "Spain", members: [{ title: "Election in Spain", published: "2026-10-26T00:00:00Z" }] }, { fetchJson: geo, fetchImage: sky([]) }), null);
});

test("before and after: a recent check is reused, an older one keeps its before view", async () => {
  const now = Date.parse("2026-10-30T09:00:00Z");
  const item = { id: "abc", place: "Spain", members: flood };
  const c = await beforeAfter(item, { fetchJson: geo, fetchImage: sky(["HLS_S30_ 2026-10-18", "HLS_L30_ 2026-10-29"]), now });
  const archive = [{ key: c.key, compare: c }];
  let calls = 0;
  const counting = async (u) => (calls++, sky(["HLS_S30_ 2026-10-18", "HLS_L30_ 2026-10-30"])(u));
  assert.equal(await beforeAfter(item, { fetchJson: geo, fetchImage: counting, now: now + 3600_000, archive }), c);
  assert.equal(calls, 0);
  const later = await beforeAfter(item, { fetchJson: geo, fetchImage: counting, now: now + 5 * 3600_000, archive });
  assert.equal(later.before.date, "2026-10-18");
  assert.equal(later.after.date, "2026-10-30");
  assert.ok(calls <= 8, "only the after window is searched again");
  const merged = mergeArchive(archive, [{ id: "abc", title: "Floods", visual: { compare: later } }], now);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].compare.after.date, "2026-10-30");
});

test("slider: dates, relation to the event, place and imagery credited; escaped", async () => {
  const c = await beforeAfter({ id: "abc", place: "Spain", members: flood }, { fetchJson: geo, fetchImage: sky(["HLS_S30_ 2026-10-18", "HLS_L30_ 2026-10-29"]), now: Date.parse("2026-10-30T09:00:00Z") });
  assert.equal(relation("2026-10-18", c), "8 days before the first report");
  assert.equal(relation("2026-10-29", c), "3 days after the first report");
  assert.equal(relation("2026-10-26", c), "the day of the first report");
  const html = compareHtml({ ...c, firstReport: { ...c.firstReport, title: "<b>x</b>" } });
  assert.match(html, /Before · 18 Oct 2026/);
  assert.match(html, /After · 29 Oct 2026/);
  assert.match(html, /Paiporta, Valencia, Spain/);
  assert.match(html, /type="range"/);
  assert.match(html, /GeoNames/);
  assert.match(html, /Copernicus Sentinel/);
  assert.ok(!html.includes("<b>x</b>"));
  const item = { id: "abc", title: "Floods", sources: [], visual: { compare: c } };
  assert.deepEqual(panelsOf(item.visual).map(([k]) => k), ["compare"]);
  assert.match(panelHtml("compare", item), /vx-ba/);
  assert.match(explainerPage("https://x", item), /Before &amp; after/);
});
