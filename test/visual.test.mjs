import { test } from "node:test";
import assert from "node:assert/strict";
import { figuresIn, numbers, actors, mapPins, datedSentences, timeline, visualize, bareName } from "../scripts/visual.mjs";
import { placesIn } from "../scripts/places.mjs";
import { panelsOf, panelHtml, gapLabel, viewFor } from "../public/visual-lib.js";
import { explainerPage } from "../api/explain.js";

const members = [
  { source: "BBC", link: "https://b/1", title: "Hurricane Melissa kills at least 25 in Jamaica and Haiti", summary: "The storm hit Jamaica as a category 5 hurricane. Prime Minister Andrew Holness said 25 people died. Cuba is bracing for landfall.", published: "2026-10-30T01:00:00Z" },
  { source: "Guardian", link: "https://g/1", title: "Melissa death toll rises to 30 as storm heads for Cuba", summary: "Andrew Holness declared Jamaica a disaster area. The UN appealed for $74m in aid. At least 30 people have died.", published: "2026-10-30T06:00:00Z" },
  { source: "NPR", link: "https://n/1", title: "Cuba braces for Melissa", summary: "Miguel Díaz-Canel ordered the evacuation of 500,000 residents in Santiago de Cuba as Andrew Holness asked for help. Some 700,000 people lost power.", published: "2026-10-30T07:00:00Z" },
];

test("figures: quantities with what they count, never years, dates, times or ages", () => {
  const f = figuresIn("At least 14 people were killed and 300 homes destroyed on 30 October 2026 at 7pm, aged 86.");
  assert.deepEqual(f.map((x) => [x.display, x.label, x.outcome]), [["14", "people", "dead"], ["300", "home", null]]);
  assert.equal(figuresIn("Prices rose 5 per cent, $500bn in tariffs")[0].display, "5%");
  assert.equal(figuresIn("Melissa death toll rises to 30 as storm heads for Cuba")[0].label, "people");
  assert.equal(figuresIn("Kills at least 25 in Jamaica")[0].label, "people");
  assert.deepEqual(figuresIn("Game 7 and No 10 in 2024"), []);
});

test("numbers: bars only when outlets count the same thing differently", () => {
  const n = numbers(members);
  assert.equal(n.bars.length, 1);
  assert.deepEqual(n.bars[0].facts.map((f) => [f.display, f.source]), [["30", "Guardian"], ["25", "BBC"]]);
  // Power cuts are people too, but not deaths, so they stay a separate card.
  assert.ok(n.stats.some((s) => s.display === "700,000" && !s.outcome));
  assert.ok(n.stats.some((s) => s.display === "500,000" && s.outcome === "displaced"));
});

test("map pins: the event's place first, every pin credited, longest place name wins", () => {
  assert.deepEqual(placesIn("residents in Santiago de Cuba"), ["Cuba"]);
  assert.deepEqual(placesIn("Trump flew to Seoul"), ["South Korea"]);
  const pins = mapPins(members, "Jamaica");
  assert.equal(pins[0].country, "Jamaica");
  assert.ok(pins[0].main);
  assert.ok(pins.every((p) => p.source && p.link && p.note));
  assert.ok(!pins.some((p) => p.country === "Chile"));
  assert.deepEqual(mapPins(members, "Spain"), [], "no map if the event's own place isn't mentioned");
});

test("actors: titles dropped, short names merged, shared sentences linked", () => {
  assert.equal(bareName("Prime Minister Andrew Holness"), "Andrew Holness");
  const a = actors(members);
  const names = a.people.map((p) => p.name);
  assert.ok(names.includes("Andrew Holness") && names.includes("Miguel Díaz-Canel"));
  assert.ok(!names.some((n) => /Minister|Jamaica|Cuba/.test(n)));
  assert.ok(a.links.some((l) => [l.a, l.b].sort().join() === "Andrew Holness,Miguel Díaz-Canel" && l.source === "NPR"));
});

test("dated sentences from Wikipedia, oldest first, nothing from the future", () => {
  const d = datedSentences("Erin Patterson (born 1974) is Australian. She was arrested in November 2023. On 29 July 2023, she served lunch. It ends in 2099.", { now: Date.parse("2026-10-30") });
  assert.deepEqual(d.map((x) => x.when), ["2023-07-29", "2023-11"]);
});

test("timeline needs a past, not just today's reports", () => {
  const item = { members, keywords: ["melissa", "hurricane"], place: "Jamaica" };
  assert.equal(timeline(item, {}), null);
  const t = timeline(item, { dated: [{ when: "2026-10-21", text: "Melissa formed." }], background: { topic: "Hurricane Melissa", link: "https://w" } });
  assert.deepEqual(t.map((e) => e.kind), ["background", "first", "latest"]);
  assert.equal(t[0].source, "Wikipedia: Hurricane Melissa");
});

test("visualize marks complex stories only, and stays offline when asked", async () => {
  const rich = Object.defineProperty({ place: "Jamaica", sourceCount: 3 }, "members", { value: members });
  const thin = Object.defineProperty({ sourceCount: 1 }, "members", { value: [{ source: "X", link: "l", title: "Cat wins prize" }] });
  let fetched = 0;
  await visualize([rich, thin], { offline: true, fetchJson: async () => fetched++ });
  assert.equal(fetched, 0);
  assert.deepEqual(Object.keys(rich.visual).sort(), ["actors", "map", "numbers"]);
  assert.equal(thin.visual, undefined);
});

test("renderer: escaped, credited, and the /e/ page includes every panel", () => {
  const world = { width: 960, height: 470, countries: [{ name: "Jamaica", d: "M271.8,213.1L277.4,215.7Z", x: 274.5, y: 214.3 }, { name: "Cuba", d: "M260,200L290,205Z", x: 275, y: 203 }] };
  const item = { id: "abcdef0123", title: "T", place: "Jamaica", sources: [], visual: {} };
  item.visual.map = mapPins(members, "Jamaica");
  item.visual.numbers = numbers(members);
  item.visual.actors = actors(members);
  item.visual.timeline = [
    { when: "2020", text: "<b>x</b>", source: "Wikipedia: X", link: "https://w", kind: "background" },
    { when: "2026-10-30T01:00:00Z", text: "Now", source: "BBC", link: "https://b", kind: "first" },
  ];
  assert.deepEqual(panelsOf(item.visual).map(([k]) => k), ["timeline", "map", "numbers", "actors"]);
  const tl = panelHtml("timeline", item, { timeZone: "UTC" });
  assert.ok(!tl.includes("<b>x</b>") && tl.includes("6 years later") && tl.includes("01:00 UTC"));
  const map = panelHtml("map", item, { world });
  assert.match(map, /<svg class="vx-map"/);
  assert.match(map, /Where it happened/);
  assert.equal(panelHtml("map", item, {}), "", "no map without the world outline");
  assert.match(panelHtml("numbers", item), /Outlets give different counts: people dead/);
  assert.match(panelHtml("actors", item), /Andrew Holness/);
  const page = explainerPage("https://a.b", item, { world });
  for (const h of ["Timeline", "Map", "Numbers", "Who&#39;s involved"]) assert.ok(page.includes(`<h2>${h}</h2>`), h);
  assert.equal(gapLabel("2026-10-21", "2026-10-26"), "5 days later");
  const v = viewFor(world.countries, world);
  assert.ok(v.w / v.h > 1.5 && v.x >= 0);
});
