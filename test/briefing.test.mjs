import { test } from "node:test";
import assert from "node:assert/strict";
import { keywords, sameEvent, cleanSummary, whyItMatters, groupEvents, pickBriefing, readingMinutes } from "../scripts/briefing.mjs";

const NOW = Date.parse("2026-10-30T12:00:00Z");
const hoursAgo = (h) => new Date(NOW - h * 3_600_000).toISOString();
let n = 0;
const story = (title, extra = {}) => ({
  id: `id${++n}`,
  title,
  link: `https://example.com/${n}`,
  image: `https://img.example.com/${n}.jpg`,
  source: "BBC",
  category: "world",
  published: hoursAgo(2),
  rank: 0,
  ...extra,
});
const withWords = (s) => ({ ...s, words: keywords(s.title), wordSet: new Set(keywords(s.title)) });

test("keywords drop filler and fold plurals", () => {
  assert.deepEqual(keywords("The Fed raises interest rates again, says Powell"), ["fed", "raise", "interest", "rate", "powell"]);
});

test("same event across outlets, different events kept apart", () => {
  const a = withWords(story("Powerful earthquake strikes eastern Turkey, killing dozens", { place: "Turkey" }));
  const b = withWords(story("Turkey earthquake: rescuers search rubble after deadly quake", { place: "Turkey" }));
  const c = withWords(story("Apple unveils new iPhone with faster chip", { category: "tech" }));
  assert.ok(sameEvent(a, b));
  assert.ok(!sameEvent(a, c));
});

test("two common words are not enough to join stories", () => {
  const a = withWords(story("Polymarket investigating suspicious bets on Israeli election"));
  const b = withWords(story("Israeli opposition accuses Netanyahu over election"));
  const common = (w) => (["israel", "election"].includes(w) ? 20 : 1);
  assert.ok(!sameEvent(a, b, common));
  assert.ok(sameEvent(a, b));
});

test("aliases join different names for the same thing", () => {
  const a = withWords(story("Fed holds interest rates steady as inflation cools"));
  const b = withWords(story("Federal Reserve keeps rates on hold, signals patience"));
  assert.ok(sameEvent(a, b));
});

test("cleanSummary keeps decimals inside a sentence", () => {
  assert.equal(cleanSummary("The 6.8-magnitude quake toppled buildings in the region. More follows.", "x"), "The 6.8-magnitude quake toppled buildings in the region. More follows.");
});

test("cleanSummary trims boilerplate and keeps whole sentences", () => {
  const s = cleanSummary("Rescuers worked through the night in the town of Malatya. Officials said the toll could rise. Continue reading...", "x");
  assert.equal(s, "Rescuers worked through the night in the town of Malatya. Officials said the toll could rise.");
  assert.equal(cleanSummary("Too short.", "x"), "");
  assert.equal(cleanSummary("Same as the title", "Same as the title"), "");
  const long = cleanSummary("word ".repeat(120).trim(), "x");
  assert.ok(long.length <= 262 && long.endsWith("…"));
});

test("why it matters uses topic rules, then section, then coverage", () => {
  assert.match(whyItMatters({ title: "Ceasefire talks resume in Cairo", members: [], category: "world", place: "Egypt", sources: [] }), /fighting in Egypt/);
  assert.match(whyItMatters({ title: "Chipmaker posts record quarter", members: [], category: "business", sources: [] }), /Business/);
  assert.match(whyItMatters({ title: "Royal visit draws crowds", members: [], category: "world", sources: [{}, {}, {}] }), /3 newsrooms/);
});

test("briefing picks distinct events, ranks wide coverage first and keeps breadth", () => {
  const stories = [
    story("Powerful earthquake strikes eastern Turkey, killing dozens", { source: "BBC", place: "Turkey", rank: 1, summary: "Rescuers worked through the night in the town of Malatya. Officials said the toll could rise." }),
    story("Turkey earthquake: rescuers search rubble after deadly quake", { source: "Al Jazeera", place: "Turkey", rank: 0 }),
    story("Deadly earthquake in Turkey leaves thousands homeless", { source: "The Guardian", place: "Turkey", rank: 2 }),
    story("Local council approves new bike lanes", { source: "NPR", rank: 0 }),
    ...Array.from({ length: 8 }, (_, i) => story(["Sudan aid convoy reaches Darfur", "Japan picks new premier", "Brazil floods displace thousands", "France pension reform protests grow", "India launches lunar probe", "Canada wildfire smoke drifts south", "Kenya teachers end strike", "Peru copper mine reopens"][i], { source: `Outlet${i}`, rank: i + 1 })),
    story("Fed holds interest rates steady", { category: "business", source: "NYTimes", rank: 0 }),
    story("Banks rally as markets cheer earnings", { category: "business", source: "BBC", rank: 1 }),
    story("Tech giant cuts jobs", { category: "business", source: "The Guardian", rank: 2 }),
    story("New pasta recipe for autumn", { category: "food", source: "Bon Appétit", rank: 0 }),
    story("Old story from last week", { published: hoursAgo(80), source: "CNN" }),
  ];
  const items = pickBriefing(stories, NOW);
  assert.equal(items.length, 10);
  assert.match(items[0].title, /earthquake/i);
  assert.equal(items[0].sourceCount, 3);
  assert.equal(items[0].storyIds.length, 3);
  assert.match(items[0].summary, /Malatya/);
  assert.equal(items[0].place, "Turkey");
  assert.equal(new Set(items.map((i) => i.id)).size, 10);
  assert.ok(items.filter((i) => i.category === "business").length >= 2);
  assert.ok(!items.some((i) => /last week/.test(i.title)));
  assert.ok(!items.some((i) => i.category === "food"));
  assert.ok(items.every((i) => i.why && i.image && i.sources.length));
  assert.ok(readingMinutes(items) >= 1);
});

test("groupEvents ignores stories with no picture", () => {
  assert.equal(groupEvents([story("No photo here at all", { image: null })], NOW).length, 0);
});

test("event keywords prefer words several outlets use", async () => {
  const { eventKeywords } = await import("../scripts/briefing.mjs");
  const k = eventKeywords([
    { title: "Erin Patterson loses appeal in mushroom murders case" },
    { title: "Court rejects Erin Patterson appeal" },
  ]);
  assert.deepEqual(k.slice(0, 3), ["erin", "patterson", "appeal"]);
});
