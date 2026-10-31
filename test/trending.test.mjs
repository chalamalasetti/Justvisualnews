import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { parseTrendsRss, parseWikiTop, parseTraffic, upcomingEvents, buildTopics, matcher, calendarEvents, holidayTerms } from "../scripts/trending.mjs";

const events = JSON.parse(await readFile(new URL("../public/events.json", import.meta.url), "utf8"));
// Nager.Date's shape for US federal holidays (only what the code reads).
const usHolidays = [
  { date: "2026-11-11", name: "Veterans Day", localName: "Veterans Day", global: true, types: ["Public"] },
  { date: "2026-11-26", name: "Thanksgiving Day", localName: "Thanksgiving Day", global: true, types: ["Public"] },
  { date: "2026-12-25", name: "Christmas Day", localName: "Christmas Day", global: true, types: ["Public"] },
];
const calendar = calendarEvents({ events, usHolidays, now: Date.parse("2026-10-30T02:00:00Z") });
const NOW = Date.parse("2026-10-30T02:00:00Z");

const rss = `<?xml version="1.0" encoding="UTF-8"?>
<rss xmlns:atom="http://www.w3.org/2005/Atom" xmlns:ht="https://trends.google.com/trending/rss" version="2.0"><channel>
  <item><title>halloween costumes</title><ht:approx_traffic>200K+</ht:approx_traffic><pubDate>Wed, 29 Oct 2026 20:00:00 -0700</pubDate>
    <ht:picture>https://t0.gstatic.com/hall.jpg</ht:picture>
    <ht:news_item><ht:news_item_title>Best costumes of 2026</ht:news_item_title><ht:news_item_url>https://news.example.com/costumes</ht:news_item_url><ht:news_item_picture>https://t0.gstatic.com/c.jpg</ht:news_item_picture><ht:news_item_source>Example News</ht:news_item_source></ht:news_item>
  </item>
  <item><title>lakers vs warriors</title><ht:approx_traffic>50,000+</ht:approx_traffic>
    <ht:news_item><ht:news_item_title>Lakers beat Warriors &amp; more</ht:news_item_title><ht:news_item_url>https://sport.example.com/lw</ht:news_item_url><ht:news_item_source>Sport</ht:news_item_source></ht:news_item>
  </item>
  <item><title>obscure thing</title><ht:approx_traffic>2000+</ht:approx_traffic></item>
</channel></rss>`;

test("parses Google Trends RSS with traffic and news items", () => {
  const t = parseTrendsRss(rss, "US");
  assert.equal(t.length, 3);
  assert.equal(t[0].title, "halloween costumes");
  assert.equal(t[0].traffic, 200000);
  assert.equal(t[1].traffic, 50000);
  assert.equal(t[1].news[0].title, "Lakers beat Warriors & more");
  assert.equal(t[0].news[0].image, "https://t0.gstatic.com/c.jpg");
  assert.equal(parseTraffic("1M+"), 1000000);
});

test("Wikipedia chart skips the main page, special pages and death lists", () => {
  const w = parseWikiTop({
    items: [{ articles: [
      { article: "Main_Page", views: 5e6 },
      { article: "Special:Search", views: 1e6 },
      { article: "Deaths_in_2026", views: 3e5 },
      { article: "Zohran_Mamdani", views: 2e5 },
    ] }],
  });
  assert.deepEqual(w, [{ title: "Zohran Mamdani", article: "Zohran_Mamdani", views: 2e5 }]);
});

test("upcoming events: Halloween, midterms and Diwali are in, Christmas is too far off", () => {
  const names = upcomingEvents(calendar, NOW).map((e) => `${e.name}:${e.daysAway}`);
  assert.ok(names.includes("Halloween:1"), names.join());
  assert.ok(names.includes("US midterm elections:4"));
  assert.ok(names.includes("Diwali:9"));
  assert.ok(!names.some((n) => n.startsWith("Christmas")));
  // A multi-day event under way stays in the list and says so.
  const cop = upcomingEvents(calendar, Date.parse("2026-11-15T12:00:00Z")).find((e) => e.name.startsWith("COP31"));
  assert.equal(cop.ongoing, true);
});

test("event phrases match whole words only", () => {
  const m = matcher({ terms: ["holi"] });
  assert.ok(m("Colours fly as India celebrates Holi"));
  assert.ok(!m("A holiday weekend"));
  assert.ok(matcher({ terms: ["diwali"] })("Diwali lights up Delhi"));
  assert.ok(matcher({ title: "lakers vs warriors" })("Warriors fall to the Lakers"));
  assert.ok(!matcher({ title: "lakers vs warriors" })("Lakers sign a guard"));
});

test("ranks events first, folds matching searches into them and attaches our photos", () => {
  const stories = [
    { id: "s1", title: "Pumpkins and ghosts: Halloween across America", link: "https://a.com/1", image: "https://img/1.jpg", color: "#333" },
    { id: "s2", title: "Diwali lights go up in Mumbai", link: "https://a.com/2", image: "https://img/2.jpg" },
    { id: "s3", title: "Warriors edge Lakers in overtime", link: "https://a.com/3", image: "https://img/3.jpg" },
    { id: "s4", title: "Mamdani sworn in", link: "https://a.com/4", image: "https://img/4.jpg" },
  ];
  const topics = buildTopics({
    events: calendar,
    trends: [...parseTrendsRss(rss, "US"), ...parseTrendsRss(rss, "IN").slice(1, 2)],
    wiki: [{ title: "Halloween", article: "Halloween", views: 400000 }, { title: "Zohran Mamdani", article: "Zohran_Mamdani", views: 200000 }, { title: "Some page", article: "Some_page", views: 900000 }],
    stories,
    now: NOW,
  });
  const byLabel = Object.fromEntries(topics.map((t) => [t.label, t]));

  // "halloween costumes" became part of the Halloween event, with its traffic and articles.
  assert.ok(!byLabel["Halloween Costumes"]);
  const hw = byLabel.Halloween;
  assert.equal(hw.searches, 200000);
  assert.equal(hw.views, 400000);
  assert.deepEqual(hw.storyIds, ["s1"]);
  assert.equal(hw.image, "https://img/1.jpg");
  assert.equal(hw.date, "2026-10-31");

  // Searched in both countries counts once, with both flags.
  assert.deepEqual(byLabel["Lakers vs Warriors"].geos, ["US", "IN"]);
  assert.deepEqual(byLabel["Lakers vs Warriors"].storyIds, ["s3"]);
  // Wikipedia-only pages need a photo of ours to make the list.
  assert.ok(byLabel["Zohran Mamdani"]);
  assert.ok(!byLabel["Some page"]);
  // No photo anywhere: dropped.
  assert.ok(!byLabel["Obscure Thing"]);

  // Events lead: the next big dates are all in the first four.
  const lead = topics.slice(0, 4).map((t) => t.label);
  for (const name of ["Halloween", "US midterm elections", "Diwali"]) assert.ok(lead.includes(name), lead.join());
});

test("the calendar comes from the Calendar page's events plus US federal holidays, without doubles", () => {
  const names = calendar.map((e) => `${e.name} ${e.date}`);
  assert.ok(names.includes("Thanksgiving Day 2026-11-26"));
  assert.ok(names.includes("Veterans Day 2026-11-11"));
  assert.ok(names.includes("Republic Day 2027-01-26"));
  // Christmas Day the holiday folds into Christmas the festival.
  assert.ok(!names.some((n) => n.startsWith("Christmas Day")));
  assert.equal(calendar.find((e) => e.name === "Diwali").region, "India");
  assert.equal(calendar.find((e) => e.name === "US midterm elections").region, "US");
  assert.equal(calendar.find((e) => e.name === "Nowruz").away, true);
  // Thanksgiving shows two weeks ahead and matches plain "Thanksgiving" headlines.
  const soon = upcomingEvents(calendar, Date.parse("2026-11-13T12:00:00Z")).map((e) => e.name);
  assert.ok(soon.includes("Thanksgiving Day"), soon.join());
  assert.deepEqual(holidayTerms("Thanksgiving Day"), ["thanksgiving day", "thanksgiving"]);
  assert.deepEqual(holidayTerms("Labor Day"), ["labor day"]);
});
