import { test } from "node:test";
import assert from "node:assert/strict";
import { pickTop, mergeDigests, renderRss, siteUrl } from "../scripts/digest.mjs";

const NOW = Date.parse("2026-10-29T20:00:00Z");
const hoursAgo = (h) => new Date(NOW - h * 3600_000).toISOString();
const story = (source, category, rank, h = 1) => ({
  title: `${source} ${category} ${rank}`,
  link: `https://example.com/${source}/${category}/${rank}`,
  image: `https://img.example.com/${source}-${category}-${rank}.jpg`,
  source,
  category,
  rank,
  published: hoursAgo(h),
});

test("pickTop: leads with each feed's top stories and keeps sources and categories varied", () => {
  const stories = [];
  for (const source of ["A", "B", "C", "D", "E"]) for (let r = 0; r < 5; r++) stories.push(story(source, source === "E" ? "tech" : "world", r));
  const top = pickTop(stories, NOW);
  assert.equal(top.length, 10);
  const perSource = {};
  for (const p of top) perSource[p.source] = (perSource[p.source] ?? 0) + 1;
  assert.ok(Object.values(perSource).every((n) => n <= 3), JSON.stringify(perSource));
  assert.ok(top.slice(0, 3).every((p) => p.title.endsWith(" 0")));
  assert.ok(top.some((p) => p.category === "tech"));
  assert.equal(new Set(top.map((p) => p.link)).size, 10);
});

test("pickTop: prefers the last 24 hours and fills up when the day is thin", () => {
  const fresh = [story("A", "world", 5, 2)];
  const old = Array.from({ length: 12 }, (_, i) => story("B", `c${i}`, 0, 40));
  assert.equal(pickTop([...fresh, ...old], NOW).length, 10);
  const plenty = Array.from({ length: 12 }, (_, i) => story(`S${i}`, `c${i}`, 3, 2));
  assert.ok(pickTop([...plenty, ...old], NOW).every((p) => p.source !== "B"));
});

test("mergeDigests: refreshes today, keeps earlier days and when today was first made", () => {
  const photos = [story("A", "world", 0)];
  const previous = [
    { date: "2026-10-29", created: "2026-10-29T01:00:00.000Z", photos },
    { date: "2026-10-28", created: "x", photos },
    { date: "2026-10-27", photos: [] },
    { date: "junk", photos },
  ];
  const out = mergeDigests(previous, photos, NOW);
  assert.deepEqual(out.map((d) => d.date), ["2026-10-29", "2026-10-28"]);
  assert.equal(out[0].created, "2026-10-29T01:00:00.000Z");
  assert.equal(out[0].updated, new Date(NOW).toISOString());
});

test("renderRss: one item per day with escaped pictures", () => {
  const photos = [{ ...story("A&B", "world", 0), title: 'Say "hi" <now>' }];
  const xml = renderRss(mergeDigests([], photos, NOW), "https://site.example");
  assert.match(xml, /<guid isPermaLink="false">justvisualnews-daily-2026-10-29<\/guid>/);
  assert.match(xml, /<link>https:\/\/site.example\/today.html\?d=2026-10-29<\/link>/);
  assert.match(xml, /media:title>Say &quot;hi&quot; &lt;now&gt;</);
  assert.doesNotMatch(xml, /<now>/);
});

test("siteUrl: uses SITE_URL, then Vercel's production domain", () => {
  assert.equal(siteUrl({ SITE_URL: "https://a.example/" }), "https://a.example");
  assert.equal(siteUrl({ VERCEL_PROJECT_PRODUCTION_URL: "jvn.vercel.app" }), "https://jvn.vercel.app");
  assert.equal(siteUrl({}), null);
});
