import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { parseFeed, upgradeImage } from "../scripts/aggregate.mjs";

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

test("asks BBC Sounds/iPlayer image URLs for a large rendition", () => {
  assert.equal(
    upgradeImage("https://ichef.bbci.co.uk/images/ic/240x135/p0m1ww2j.jpg"),
    "https://ichef.bbci.co.uk/images/ic/1024x576/p0m1ww2j.jpg",
  );
});
