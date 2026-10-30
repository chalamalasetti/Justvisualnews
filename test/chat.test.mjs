import { test } from "node:test";
import assert from "node:assert/strict";
import { buildIndex, reply, replyAbout, search, terms } from "../public/chat-lib.js";
import { conversationStarter, pickFact, pickQuestion } from "../scripts/starter.mjs";

const event = (id, title, extra = {}) => ({
  id,
  title,
  image: `https://img.example.com/${id}.jpg`,
  category: "world",
  summary: "",
  summarySource: null,
  why: "Why line.",
  sources: [{ source: "BBC", title, link: `https://bbc.example/${id}` }],
  sourceCount: 1,
  storyIds: [id],
  keywords: [],
  ...extra,
});

const briefing = {
  updated: "2026-10-30T10:00:00Z",
  items: [
    event("a1", "Ukraine and Russia agree to talks on prisoner swap", {
      place: "Ukraine",
      sourceCount: 4,
      summary: "Officials from both sides will meet in Istanbul next week.",
      summarySource: { source: "BBC", link: "https://bbc.example/a1" },
      starter: { fact: { text: "More than 1,000 prisoners were swapped in May.", source: "Reuters", link: "https://r.example/a1" }, question: "What would it take for a ceasefire in Ukraine to actually hold?" },
    }),
    event("b2", "OpenAI unveils new AI model for schools", { category: "tech" }),
    event("c3", "Liverpool beat Arsenal in late thriller", { category: "sport" }),
  ],
  extra: [event("d4", "UK inflation falls to 2.1%", { category: "business", place: "United Kingdom" })],
};
const news = {
  updated: "2026-10-30T10:00:00Z",
  categories: ["world", "tech", "sport", "business"],
  stories: [
    { id: "a1", title: "Ukraine and Russia agree to talks on prisoner swap", link: "https://bbc.example/a1", image: "x", source: "BBC", category: "world" },
    { id: "s9", title: "Rescued otter pups return to the wild", link: "https://npr.example/s9", image: "y", source: "NPR", category: "nature", good: true },
    { id: "s10", title: "Kyiv residents rebuild a bombed school", link: "https://g.example/s10", image: "z", source: "Guardian", category: "world", place: "Ukraine" },
  ],
};
const idx = buildIndex(briefing, news);
const fixed = { random: () => 0, now: Date.parse("2026-10-30T10:30:00Z") };

test("short topic words like AI and UK still count", () => {
  assert.ok(terms("what's new with AI?").includes("ai"));
  assert.ok(terms("news from Britain").includes("uk"));
});

test("search finds the event, and loose stories on the same topic", () => {
  const r = search(idx, "anything on ukraine?");
  assert.deepEqual(r.events.map((e) => e.id), ["a1"]);
  assert.deepEqual(r.stories.map((s) => s.id), ["s10"]);
});

test("events matching more of the question win", () => {
  assert.deepEqual(search(idx, "liverpool ukraine talks").events.map((e) => e.id), ["a1"]);
  assert.deepEqual(search(idx, "kyiv school").stories.map((s) => s.id), ["s10"]);
});

test("top stories, numbered explain, and ranges", () => {
  assert.equal(reply("what's happening", idx, fixed).cards.length, 3);
  const ex = reply("explain #1", idx, fixed);
  assert.equal(ex.cards[0].id, "a1");
  assert.ok(ex.cards[0].lines.some((l) => l.label === "Talk about it"));
  assert.match(reply("explain #9", idx, fixed).text, /only 3 stories/);
  assert.equal(reply("📰 Show me #4 to #6", idx, fixed).cards.length, 0);
});

test("good news, sections, starters and AI", () => {
  assert.deepEqual(reply("🌱 Good news only", idx, fixed).cards.map((c) => c.id), ["s9"]);
  assert.deepEqual(reply("sports", idx, fixed).cards.map((c) => c.id), ["c3"]);
  const starter = reply("give me a conversation starter about ukraine", idx, fixed);
  assert.equal(starter.cards[0].id, "a1");
  assert.equal(starter.cards[0].lines.at(-1).label, "Ask");
  assert.equal(reply("tell me about AI", idx, fixed).cards[0].id, "b2");
});

test("every card links out to an outlet", () => {
  for (const q of ["top stories", "ukraine", "explain 1", "good news", "tech"]) {
    for (const c of reply(q, idx, fixed).cards) assert.match(c.link, /^https:\/\//, `${q}: ${c.title}`);
  }
});

test("unknown topics say so instead of guessing", () => {
  assert.match(reply("quantum zebras", idx, fixed).text, /nothing on "quantum zebras"/);
  assert.match(replyAbout("nope", idx).text, /left today's briefing/);
  assert.equal(replyAbout("d4", idx).cards[0].title, "UK inflation falls to 2.1%");
});

// Conversation starters, built with the briefing.
const member = (source, summary, title = "Quake hits eastern Turkey") => ({ source, summary, title, link: `https://${source}.example/x` });

test("the fact prefers a figure from the reporting over what the card already says", () => {
  const item = {
    id: "q1",
    title: "Quake hits eastern Turkey",
    summary: "A strong earthquake struck eastern Turkey on Thursday morning, shaking buildings.",
    summarySource: { source: "BBC", link: "https://BBC.example/x" },
    members: [
      member("BBC", "A strong earthquake struck eastern Turkey on Thursday morning, shaking buildings."),
      member("Reuters", "The magnitude 6.1 quake damaged 140 buildings across three provinces. The cause could be a new fault."),
    ],
  };
  assert.deepEqual(pickFact(item), { text: "The magnitude 6.1 quake damaged 140 buildings across three provinces.", source: "Reuters", link: "https://Reuters.example/x" });
});

test("hedged sentences are never the fact", () => {
  const item = { id: "x", title: "Fire", members: [member("BBC", "Officials say the fire may have been started deliberately by someone nearby.")] };
  assert.equal(pickFact(item), null);
});

test("Wikipedia background is used when the outlets add no figure", () => {
  const item = {
    id: "x",
    title: "Climate summit opens",
    summary: "",
    members: [],
    background: { topic: "COP31", text: "COP31 is the 31st United Nations climate change conference, held in Antalya.", link: "https://en.wikipedia.org/wiki/COP31" },
  };
  assert.equal(pickFact(item).source, "Wikipedia: COP31");
});

test("questions follow the topic and place, and stay the same all day", () => {
  const q = pickQuestion({ id: "z", title: "Ceasefire talks resume", place: "Gaza", category: "world" });
  assert.match(q, /\?$/);
  assert.equal(q, pickQuestion({ id: "z", title: "Ceasefire talks resume", place: "Gaza", category: "world" }));
  assert.equal(pickQuestion({ id: "z", title: "New phone launches", category: "tech" }), "Would this change how you use your phone or apps? Why or why not?");
  assert.match(pickQuestion({ id: "z", title: "Odd thing happens", category: "world", sourceCount: 3 }), /^3 outlets cover this/);
  assert.equal(conversationStarter({ id: "z", title: "Odd", category: "sport", members: [] }).fact, undefined);
});
