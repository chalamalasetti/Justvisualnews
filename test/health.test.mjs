// Health tab of For My Life: the fixed condition list, matching, the reader's
// list, the parsers for each public source, and the privacy rules.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import * as H from "../public/health-lib.js";
import { PRIVATE_KEYS } from "../public/private-storage.js";
import { SHARED_KEYS } from "../public/life-share.js";
import { parseFeed, parseMedline, parsePubmedSummary, parseTrials, writeHealth, FEEDS, allowHosts, urls } from "../scripts/health.mjs";

const fx = (f) => readFileSync(new URL(`./fixtures/health/${f}`, import.meta.url), "utf8");
const NOW = Date.parse("2026-11-06T12:00:00Z");

test("every condition is complete, and every watch line links to a public health source", () => {
  const ids = Object.keys(H.CONDITIONS);
  assert.ok(ids.length >= 40);
  for (const [id, c] of Object.entries(H.CONDITIONS)) {
    assert.match(id, /^[a-z0-9-]+$/);
    assert.ok(H.GROUPS[c.group], `${id} group`);
    assert.ok(c.name && c.icon && c.pubmed && c.trials, id);
    assert.match(c.medline, /^https:\/\/medlineplus\.gov\/[a-z0-9]+\.html$/, id);
    assert.ok(c.match.length > 0, id);
    assert.ok(c.watch.length >= 2, `${id} has at least two watch lines`);
    for (const w of c.watch) {
      assert.ok(H.WATCH_KINDS[w.kind], `${id} kind ${w.kind}`);
      const host = new URL(w.src).hostname;
      assert.ok(/(^|\.)(medlineplus\.gov|cdc\.gov|fda\.gov|airnow\.gov|988lifeline\.org)$/.test(host), `${id}: ${w.src}`);
      assert.equal(new URL(w.src).protocol, "https:");
    }
    for (const s of c.season ?? []) assert.ok(H.SEASONS[s], `${id} season ${s}`);
  }
});

test("conditions that can be life-threatening say when to get help now", () => {
  for (const id of ["heart-failure", "coronary-heart-disease", "stroke", "type-1-diabetes", "type-2-diabetes", "asthma", "copd", "depression", "epilepsy", "food-allergy", "pregnancy"]) {
    assert.ok(H.CONDITIONS[id].watch.some((w) => w.kind === "urgent"), id);
  }
  assert.ok(H.CONDITIONS.depression.watch.some((w) => /988/.test(w.text)));
});

test("the reader's list keeps only known conditions, without repeats, up to the limit", () => {
  assert.deepEqual(H.cleanConditions(["asthma", "asthma", "<img>", 3, "copd", "__proto__", "toString"]), ["asthma", "copd"]);
  assert.deepEqual(H.cleanConditions("asthma"), []);
  let list = [];
  for (const id of Object.keys(H.CONDITIONS)) list = H.toggle(list, id);
  assert.equal(list.length, H.MAX_CONDITIONS);
  assert.deepEqual(H.toggle(["asthma"], "asthma"), []);
  assert.deepEqual(H.toggle(["asthma"], "not-a-condition"), ["asthma"]);
});

test("search filters the fixed list by name, group and common words", () => {
  assert.deepEqual(H.search("sugar"), ["type-1-diabetes", "type-2-diabetes", "prediabetes"]);
  assert.ok(H.search("ALZHEIMER").includes("dementia"));
  assert.ok(H.search("a fib").includes("afib"));
  assert.deepEqual(H.search("ms"), ["multiple-sclerosis"]);
  assert.equal(H.search("").length, Object.keys(H.CONDITIONS).length);
  assert.deepEqual(H.search("zzz"), []);
});

test("news is matched on word starts, and short words only as whole words", () => {
  const news = [
    { id: "a", title: "New rules for hearing aids" },
    { id: "b", title: "FDA approves drug for type 2 diabetes" },
    { id: "c", title: "Programs help families prepare for winter" },
    { id: "d", title: "Recall: undeclared peanut in cookies" },
    { id: "e", title: "PSA screening study" },
    { id: "f", title: "Birthday party food safety" },
  ];
  const m = H.matchNews(news);
  assert.deepEqual(m["type-2-diabetes"], ["b"]);
  assert.deepEqual(m["hearing-loss"], ["a"]);
  assert.equal(m.hiv, undefined, "'aids' in hearing aids and 'prepare' are not HIV news");
  assert.equal(m["multiple-sclerosis"], undefined);
  assert.deepEqual(m["food-allergy"], ["d"]);
  assert.deepEqual(m["prostate-cancer"], ["e"]);
  assert.equal(m.pregnancy, undefined, "'birth' must be the whole word");
});

test("a condition's feed puts safety alerts first, then newest", () => {
  const data = {
    news: [
      { id: "1", kind: "news", date: "2026-11-05" },
      { id: "2", kind: "safety", date: "2026-10-01" },
      { id: "3", kind: "news", date: "2026-11-06" },
    ],
    matches: { asthma: ["1", "2", "3", "missing"] },
    conditions: { asthma: { research: [{ id: "9" }], trials: [] } },
  };
  const f = H.feedFor(data, "asthma");
  assert.deepEqual(f.news.map((n) => n.id), ["2", "3", "1"]);
  assert.deepEqual([...H.itemIds(data, ["asthma"])].sort(), ["n:1", "n:2", "n:3", "r:9"]);
  assert.deepEqual(H.feedFor(null, "asthma"), { about: null, news: [], research: [], trials: [], retrievedAt: null });
});

test("seasonal reminders show only in season and only for conditions they apply to", () => {
  assert.deepEqual(H.seasonal(["asthma"], 11).map((s) => s.key), ["respiratory"]);
  assert.deepEqual(H.seasonal(["asthma"], 7), []);
  assert.deepEqual(H.seasonal(["heart-failure"], 7).map((s) => s.key), ["heat"]);
  assert.deepEqual(H.seasonal(["migraine"], 11), []);
});

test("feeds: links must be https, old items are dropped, text is plain", () => {
  const items = parseFeed(fx("fda-recalls.xml"), FEEDS.find((f) => f.id === "fda-recalls"), { now: NOW });
  assert.equal(items.length, 1, "the javascript: link is dropped");
  assert.equal(items[0].kind, "safety");
  assert.match(items[0].url, /^https:\/\/www\.fda\.gov\//);
  const press = parseFeed(fx("fda-press.xml"), FEEDS.find((f) => f.id === "fda-press"), { now: NOW });
  assert.ok(press.every((n) => n.url.startsWith("https://www.fda.gov/")), "http links are upgraded to https");
  const nih = parseFeed(fx("nih-news.xml"), FEEDS[0], { now: NOW });
  assert.equal(nih.length, 1, "the 2025 item is older than 60 days");
  assert.doesNotMatch(nih[0].text, /</);
});

test("MedlinePlus: picks the page we link to and keeps a short plain summary", () => {
  const about = parseMedline(fx("medline.xml"), H.CONDITIONS["type-2-diabetes"]);
  assert.equal(about.url, "https://medlineplus.gov/diabetestype2.html");
  assert.equal(about.title, "Diabetes Type 2");
  assert.ok(about.text.length <= 430 && about.text.endsWith("."));
  assert.doesNotMatch(about.text, /<|&lt;/);
  // A search that doesn't return this condition's page gives nothing, not the wrong page.
  assert.equal(parseMedline(fx("medline.xml"), H.CONDITIONS.asthma), null);
});

test("PubMed and ClinicalTrials.gov: typed records with safe links", () => {
  const sum = parsePubmedSummary(JSON.parse(fx("pubmed-summary.json")));
  assert.deepEqual(Object.values(sum).map((r) => [r.type, r.date, r.url]), [
    ["Randomized trial", "2026-10-28", "https://pubmed.ncbi.nlm.nih.gov/41000001/"],
    ["Meta-analysis", "2026-10-15", "https://pubmed.ncbi.nlm.nih.gov/41000002/"],
  ]);
  const trials = parseTrials(JSON.parse(fx("trials.json")));
  assert.equal(trials.length, 1, "a study without a real NCT id is dropped");
  assert.deepEqual(trials[0], { id: "NCT07000001", title: "Study of a New Approach for Adults", phase: "Phase 3", type: "Interventional study", updated: "2026-11-02", sites: 3, usSites: 2, url: "https://clinicaltrials.gov/study/NCT07000001" });
});

test("every source URL is on the allowlist, and no lookup carries anything about a reader", () => {
  const hosts = allowHosts();
  const c = H.CONDITIONS.asthma;
  for (const u of [...FEEDS.map((f) => f.url), urls.medline(c), urls.pubmedSearch(c), urls.pubmedSummary(["1"]), urls.trials(c)]) {
    assert.ok(hosts.has(new URL(u).hostname), u);
  }
});

test("writeHealth builds one file for every condition; a failing source keeps its last items", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "health-"));
  const out = path.join(dir, "health.json");
  const first = await writeHealth({ offline: true, prev: null, out, now: NOW });
  assert.equal(Object.keys(first.conditions).length, Object.keys(H.CONDITIONS).length);
  assert.ok(first.matches["type-2-diabetes"].length >= 1);
  assert.ok(first.news.every((n) => Object.values(first.matches).flat().includes(n.id)), "only matched news is kept");
  assert.deepEqual(JSON.parse(await readFile(out, "utf8")).matches, first.matches);

  // The next hour: every network call fails.
  const get = async () => {
    throw new Error("HTTP 503");
  };
  const second = await writeHealth({ prev: first, out, now: NOW + 3600e3, get, gap: 0 });
  assert.deepEqual(second.matches, first.matches, "news kept from the last good run");
  assert.deepEqual(second.conditions["type-2-diabetes"].research, first.conditions["type-2-diabetes"].research);
  const nih = second.sources.find((s) => s.id === "fda-press");
  assert.equal(nih.failures, 1);
  assert.equal(nih.lastSuccess, first.sources.find((s) => s.id === "fda-press").lastSuccess);
  // Research is not looked up again before it is due.
  let calls = 0;
  await writeHealth({ prev: first, out, now: NOW + 3600e3, get: async (u) => (calls++, fx(u.includes("nih.gov/news") ? "nih-news.xml" : "who-news.xml")), gap: 0 });
  assert.equal(calls, FEEDS.length, "only the news feeds are fetched within six hours");
});

test("privacy: conditions are private, never shared or sent; the page asks for nothing personal", () => {
  assert.ok(PRIVATE_KEYS.includes("healthConditions") && PRIVATE_KEYS.includes("healthSeen"));
  assert.ok(!SHARED_KEYS.includes("healthConditions"), "not part of a shared household");
  const ui = readFileSync(new URL("../public/health-ui.js", import.meta.url), "utf8");
  const fetches = [...ui.matchAll(/fetch\(([^,)]+)/g)].map((m) => m[1]);
  assert.deepEqual(fetches, ['"data/health.json"'], "the only request is the public file");
  assert.doesNotMatch(ui, /sendBeacon|XMLHttpRequest|api\//);
  assert.doesNotMatch(ui, /<textarea|"textarea"/);
  // The one input is the search box, and its value is never stored.
  assert.equal([...ui.matchAll(/el\("input"/g)].length, 1);
  assert.match(ui, /type: "search"/);
  assert.doesNotMatch(ui, /store\.set\([^)]*query/);
  const html = readFileSync(new URL("../public/life.html", import.meta.url), "utf8");
  assert.match(html, /id="tab-health"/);
  assert.match(html, /id="panel-health"/);
  assert.match(ui, /Not medical advice/);
});
