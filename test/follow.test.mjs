import { test } from "node:test";
import assert from "node:assert/strict";
import { keywords as serverKeywords } from "../scripts/briefing.mjs";
import { keywords, matches, developments } from "../public/follow.js";

test("browser and build agree on keywords", () => {
  for (const t of ["Federal Reserve holds U.S. interest rates", "Erin Patterson's appeal rejected", "Quake hits Turkey: thousands homeless"]) {
    assert.deepEqual(keywords(t), serverKeywords(t));
  }
});

const s = (title, extra = {}) => ({ title, source: "BBC", published: "2026-10-30T10:00:00Z", link: "https://x/" + title.length, ...extra });

test("follows match by story words, place, name and section", () => {
  const story = { type: "story", words: ["erin", "patterson", "appeal"] };
  assert.ok(matches(story, s("Erin Patterson to take appeal to the High Court")));
  assert.ok(!matches(story, s("Mushroom season begins")));
  assert.ok(matches({ type: "place", value: "Spain" }, s("x", { place: "Spain" })));
  assert.ok(matches({ type: "name", value: "Christine Lagarde" }, s("What Christine Lagarde does next")));
  assert.ok(matches({ type: "topic", value: "tech" }, s("x", { category: "tech" })));
});

test("developments: only new ones, same update from several outlets folded", () => {
  const f = { type: "place", value: "Spain" };
  const list = [
    s("Spain train crash: drivers' union calls strike", { place: "Spain", source: "BBC", published: "2026-10-30T11:00:00Z" }),
    s("Train drivers' union in Spain calls strike after crash", { place: "Spain", source: "The Guardian", published: "2026-10-30T10:30:00Z" }),
    s("Spain heatwave record", { place: "Spain", published: "2026-10-30T09:00:00Z" }),
    s("Old Spain story", { place: "Spain", published: "2026-10-29T01:00:00Z" }),
  ];
  const d = developments(f, list, Date.parse("2026-10-30T00:00:00Z"));
  assert.equal(d.length, 2);
  assert.deepEqual(d[0].also, ["The Guardian"]);
});
