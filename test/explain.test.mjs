import { test } from "node:test";
import assert from "node:assert/strict";
import { reports, uncertainties, namesIn, backgroundTopic, wikipediaBackground, wikipediaEvent, isEventArticle, explain } from "../scripts/explain.mjs";

const members = [
  { source: "The Guardian", link: "https://g/1", title: "Erin Patterson to die in prison after losing appeal against mushroom murder convictions", summary: "The court of appeal in Victoria upheld all three murder convictions on Thursday." },
  { source: "NYTimes", link: "https://n/1", title: "Court Rejects Erin Patterson’s Appeal in Mushroom Murders Case", summary: "Her lawyers said it was not yet clear whether she would take the case to the High Court of Australia." },
  { source: "ABC Australia", link: "https://a/1", title: "Mushroom killer must never be released from prison, court says", summary: "" },
];

test("names come from sentence-case headlines only", () => {
  assert.deepEqual(namesIn("Erin Patterson to die in prison after losing appeal"), ["Erin Patterson"]);
  assert.deepEqual(namesIn("Mushroom killer must never be released, court says"), []);
  assert.deepEqual(namesIn("Court Rejects Erin Patterson’s Appeal in Mushroom Murders Case"), []);
  assert.deepEqual(namesIn("Sir Patrick Stewart: Actor who moved between Star Trek and Shakespeare"), ["Patrick Stewart", "Star Trek", "Shakespeare"]);
});

test("background topic is the name the outlets share", () => {
  assert.equal(backgroundTopic(members, "Australia"), "Erin Patterson");
  // A country alone is never the background: it says where, not what happened.
  assert.equal(backgroundTopic([{ title: "Floods hit the south", summary: "" }], "Brazil"), null);
  assert.equal(backgroundTopic([{ title: "Train crash in Spain kills 21" }, { title: "Spain mourns after high-speed train crash" }], "Spain"), null);
  const stewart = [
    { title: "Sir Patrick Stewart: Actor who moved between Star Trek and Shakespeare" },
    { title: "Patrick Stewart, Star Trek actor and thespian, dies aged 86" },
  ];
  assert.equal(backgroundTopic(stewart), "Patrick Stewart");
  const wnba = [{ title: "Dream force historic WNBA finals Game 7", summary: "The game was played at lunchtime." }, { title: "Dream win to set up WNBA finals decider" }];
  assert.notEqual(backgroundTopic(wnba), "Game");
});

test("reports skip the outlet already summarised and credit each other one", () => {
  const r = reports(members, "https://g/1");
  assert.deepEqual(r.map((x) => x.source), ["NYTimes", "ABC Australia"]);
  assert.match(r[0].text, /High Court/);
  assert.equal(r[1].text, undefined);
});

test("uncertainties keep only hedged sentences, credited", () => {
  const u = uncertainties(members);
  assert.equal(u.length, 1);
  assert.equal(u[0].source, "NYTimes");
  assert.match(u[0].text, /not yet clear/);
});

test("wikipedia background: first sentences, link, and no disambiguation pages", async () => {
  const fake = async (url) =>
    url.includes("opensearch")
      ? ["Erin Patterson", ["Erin Patterson"]]
      : { title: "Erin Patterson", type: "standard", extract: "Erin Patterson is an Australian woman. She was convicted in 2025. More text here that is long. ".repeat(3), content_urls: { desktop: { page: "https://en.wikipedia.org/wiki/Erin_Patterson" } } };
  const bg = await wikipediaBackground("Erin Patterson", { fetchJson: fake });
  assert.equal(bg.topic, "Erin Patterson");
  assert.ok(bg.text.startsWith("Erin Patterson is an Australian woman.") && bg.text.length <= 341);
  assert.equal(bg.link, "https://en.wikipedia.org/wiki/Erin_Patterson");
  const dis = async (url) => (url.includes("opensearch") ? ["Dream", ["Dream"]] : { type: "disambiguation", extract: "Dream may refer to" });
  assert.equal(await wikipediaBackground("Dream", { fetchJson: dis }), null);
  assert.equal(await wikipediaBackground("X", { fetchJson: async () => { throw new Error("down"); } }), null);
});

test("explain fills every layer and stays offline when asked", async () => {
  const items = [{ summarySource: { link: "https://g/1" }, place: "Australia" }];
  await explain(items, [members], { offline: true });
  assert.equal(items[0].reports.length, 2);
  assert.equal(items[0].uncertain.length, 1);
  assert.equal(items[0].background, undefined);
});

test("event articles need the place and matching words, not just the country", () => {
  const ctx = { keywords: ["train", "crash", "spain", "kill"], place: "Spain", year: 2026 };
  assert.ok(isEventArticle({ title: "2026 Adamuz train derailment", snippet: "high-speed train derailed near Adamuz, <span>Spain</span>" }, ctx));
  assert.ok(!isEventArticle({ title: "Spain", snippet: "Spain is a country" }, ctx));
  assert.ok(!isEventArticle({ title: "Rail transport in Spain", snippet: "Spain has a train network" }, ctx));
  assert.ok(!isEventArticle({ title: "2026 Lisbon train crash", snippet: "Portugal" }, ctx), "wrong place");
  assert.ok(isEventArticle({ title: "Santiago de Compostela train crash", snippet: "Spain, 2013" }, ctx), "two shared words is enough");
});

test("event background prefers Wikipedia's article on the event", async () => {
  const fake = async (url) =>
    url.includes("list=search")
      ? { query: { search: [{ title: "Spain", snippet: "" }, { title: "2026 Adamuz train derailment", snippet: "in Spain" }] } }
      : { title: "2026 Adamuz train derailment", type: "standard", extract: "On 18 January 2026 a high-speed train derailed near Adamuz, Spain.", content_urls: { desktop: { page: "https://en.wikipedia.org/wiki/2026_Adamuz_train_derailment" } } };
  const bg = await wikipediaEvent({ keywords: ["train", "crash", "spain"], place: "Spain" }, { fetchJson: fake, now: Date.parse("2026-10-30") });
  assert.equal(bg.topic, "2026 Adamuz train derailment");
  const none = async () => ({ query: { search: [{ title: "Spain", snippet: "" }] } });
  assert.equal(await wikipediaEvent({ keywords: ["train", "crash"], place: "Spain" }, { fetchJson: none }), null);
});
