import { test } from "node:test";
import assert from "node:assert/strict";
import { findEvent, explainerPage } from "../api/explain.js";

const item = {
  id: "abcdef0123",
  storyIds: ["abcdef0123", "0123456789"],
  title: 'Quake <b>"hits"</b> Turkey',
  image: "https://img.example.com/q.jpg",
  category: "world",
  place: "Turkey",
  summary: "Rescuers worked through the night.",
  summarySource: { source: "BBC", link: "https://bbc.example/1" },
  why: "Disasters put lives at risk.",
  sources: [{ source: "BBC", title: "Quake hits Turkey", link: "https://bbc.example/1" }, { source: "Al Jazeera", title: "Deadly quake", link: "https://aj.example/1" }],
  sourceCount: 2,
  latest: "2026-10-30T10:00:00Z",
};

test("finds an event by its id or any of its stories, in the ten or the extra pool", () => {
  assert.equal(findEvent({ items: [item] }, "0123456789"), item);
  assert.equal(findEvent({ items: [], extra: [item] }, "abcdef0123"), item);
  assert.equal(findEvent({ items: [item] }, "ffffffffff"), null);
});

test("explainer page: escaped, preview card, context, sources and link back", () => {
  const html = explainerPage("https://a.b", item);
  assert.ok(!html.includes("<b>\"hits\"</b>"));
  assert.match(html, /og:image" content="https:\/\/img.example.com\/q.jpg"/);
  assert.match(html, /Why it matters/);
  assert.match(html, /Reported by 2 outlets/);
  assert.match(html, /href="https:\/\/a.b\/#b-abcdef0123"/);
  assert.match(html, /Read on BBC/);
  assert.match(html, /Fri,? 30 October 2026/);
});
