import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { parseFeed, pickStories, normalizeLink, looksLikeNonPhoto, upgradeImage } from "../scripts/aggregate.mjs";

const fixture = (name) => readFile(new URL(`./fixtures/${name}`, import.meta.url), "utf8");
const feed = { source: "Test", category: "world", url: "https://example.com/feed" };

test("RSS: picks the best image from each common location", async () => {
  const items = parseFeed(await fixture("rss.xml"), feed);
  const byLink = Object.fromEntries(items.map((i) => [i.link, i]));

  assert.equal(byLink["https://example.com/a"].image, "https://img.example.com/a-big.jpg");
  assert.equal(byLink["https://example.com/a"].title, "Media content & width");
  assert.equal(byLink["https://example.com/a"].published, "2026-10-29T08:00:00.000Z");
  assert.equal(byLink["https://example.com/b"].image, "https://ichef.bbci.co.uk/ace/standard/976/cpsprodpb/x.jpg");
  assert.equal(byLink["https://example.com/c"].image, "https://img.example.com/c.png");
  assert.equal(byLink["https://example.com/d"].image, "https://example.com/rel/d.webp");
  assert.equal(byLink["https://example.com/e"].image, null);
  assert.equal(byLink["https://example.com/f"].image, null);
  assert.equal(byLink["https://example.com/a"].source, "Test");
});

test("Atom: reads alternate links, html titles and inline images", async () => {
  const items = parseFeed(await fixture("atom.xml"), feed);
  assert.equal(items.length, 2);
  assert.deepEqual(
    items.map((i) => [i.link, i.title, i.image]),
    [
      ["https://example.org/1", "Atom story", "https://cdn.example.org/1.jpg"],
      ["https://example.org/2", "Single link", "https://cdn.example.org/2.jpg"],
    ],
  );
});

test("Skips logos and tiny thumbnails, reads bare <image> tags", () => {
  const xml = `<?xml version="1.0"?><rss version="2.0" xmlns:media="http://search.yahoo.com/mrss/"><channel>
    <item><title>Logo only</title><link>https://example.com/g</link><media:content url="https://cdn.example.com/brand/logo.png" medium="image" width="1200"/></item>
    <item><title>Tiny</title><link>https://example.com/h</link><media:thumbnail url="https://cdn.example.com/h.jpg" width="90"/></item>
    <item><title>Bare image</title><link>http://example.com/i?utm_source=rss&amp;id=7#top</link><image>http://cdn.example.com/i.jpg</image></item>
  </channel></rss>`;
  const items = parseFeed(xml, feed);
  assert.deepEqual(
    items.map((i) => [i.link, i.image]),
    [
      ["https://example.com/g", null],
      ["https://example.com/h", null],
      ["https://example.com/i?id=7", "https://cdn.example.com/i.jpg"],
    ],
  );
});

test("pickStories drops repeats by link, picture or headline and stale stories", () => {
  const now = Date.parse("2026-10-29T12:00:00Z");
  const s = (link, image, title, hoursAgo) => ({ link, image, title, published: new Date(now - hoursAgo * 3600e3).toISOString() });
  const picked = pickStories(
    [
      s("https://a.com/1", "https://img/1.jpg", "Storm hits coast", 1),
      s("https://a.com/1", "https://img/x.jpg", "Other", 2),
      s("https://b.com/9", "https://img/1.jpg?w=200", "Different words", 3),
      s("https://c.com/5", "https://img/5.jpg", "Storm hits coast!", 4),
      s("https://d.com/6", "https://img/6.jpg", "Fresh and unique", 5),
      s("https://e.com/7", "https://img/7.jpg", "Too old", 24 * 5),
      { link: "https://f.com/8", image: null, title: "No picture", published: null },
    ],
    { now },
  );
  assert.deepEqual(picked.map((p) => p.link), ["https://a.com/1", "https://d.com/6"]);
});

test("normalizeLink and looksLikeNonPhoto", () => {
  assert.equal(normalizeLink("http://x.com/a/?utm_medium=rss&CMP=feed&q=1"), "https://x.com/a/?q=1");
  assert.equal(normalizeLink("https://x.com/a/"), "https://x.com/a");
  assert.equal(looksLikeNonPhoto("https://x.com/img/site-logo.png"), true);
  assert.equal(looksLikeNonPhoto("https://x.com/spinner.gif"), true);
  assert.equal(looksLikeNonPhoto("https://i.guim.co.uk/img/media/abc/0_0_5000_3000/master/5000.jpg?width=1200"), false);
});

test("asks BBC Sounds/iPlayer image URLs for a large rendition", () => {
  assert.equal(
    upgradeImage("https://ichef.bbci.co.uk/images/ic/240x135/p0m1ww2j.jpg"),
    "https://ichef.bbci.co.uk/images/ic/1024x576/p0m1ww2j.jpg",
  );
});

test("placeOf prefers place names over people and nationality words", async () => {
  const { placeOf } = await import("../scripts/places.mjs");
  assert.equal(placeOf("Israeli strikes hit Gaza as talks stall"), "Palestine");
  assert.equal(placeOf("Trump meets Xi in Seoul"), "South Korea");
  assert.equal(placeOf("French chef opens restaurant in Tokyo"), "Japan");
  assert.equal(placeOf("Storm batters UK coast"), "United Kingdom");
  assert.equal(placeOf("us and them: a new album"), null);
  assert.equal(placeOf("Turkey recipes for the holidays"), null);
  assert.equal(placeOf("A quiet morning", "Fishermen at dawn near Hanoi"), "Vietnam");
});

test("describeImage finds the main colour and shape", async () => {
  const sharp = (await import("sharp")).default;
  const { describeImage } = await import("../scripts/colors.mjs");
  const png = await sharp({ create: { width: 200, height: 100, channels: 3, background: "#d02020" } }).png().toBuffer();
  const look = await describeImage(png);
  assert.equal(look.ratio, 0.5);
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(look.color.slice(i, i + 2), 16));
  assert.ok(r > 180 && g < 70 && b < 70, look.color);
});

test("history keeps each country's top photos per day and drops old days", async () => {
  const { placesToday, mergeHistory } = await import("../scripts/history.mjs");
  const s = (id, place, rank) => ({ id, place, rank, title: id, link: id, image: id, source: "T", published: "2026-10-29T10:00:00Z" });
  const places = placesToday([s("a", "Japan", 3), s("b", "Japan", 0), s("c", "Japan", 1), s("d", "Japan", 2), s("e", null, 0)]);
  assert.deepEqual(places.Japan.map((p) => p.id), ["b", "c", "d"]);
  assert.equal(Object.keys(places).length, 1);

  const now = Date.parse("2026-10-29T12:00:00Z");
  const previous = Array.from({ length: 40 }, (_, i) => ({ date: new Date(now - (i + 1) * 864e5).toISOString().slice(0, 10), places: { Japan: [] } }));
  previous.push({ date: "2026-10-29", places: { Peru: [] } }, { date: "bad" });
  const days = mergeHistory(previous, places, now);
  assert.equal(days.length, 30);
  assert.equal(days[0].date, "2026-10-29");
  assert.deepEqual(Object.keys(days[0].places), ["Japan"]);
  assert.equal(days[1].date, "2026-10-28");
});

test("signed image URLs are left exactly as the feed gave them", () => {
  const signed = "https://i.guim.co.uk/img/media/abc/master/1.jpg?width=460&quality=85&auto=format&fit=max&s=0123456789abcdef0123456789abcdef";
  assert.equal(upgradeImage(signed), signed);
  assert.equal(upgradeImage("https://img.example.com/x.jpg?width=300"), "https://img.example.com/x.jpg?width=1200");
});
