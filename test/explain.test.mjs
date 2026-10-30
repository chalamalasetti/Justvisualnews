import { test } from "node:test";
import assert from "node:assert/strict";
import { reports, uncertainties, namesIn, backgroundTopic, wikipediaBackground, explain } from "../scripts/explain.mjs";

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
  assert.equal(backgroundTopic([{ title: "Floods hit the south", summary: "" }], "Brazil"), "Brazil");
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
