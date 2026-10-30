import { test } from "node:test";
import assert from "node:assert/strict";

// saved.js keeps boards in localStorage and announces changes with an event.
const mem = new Map();
globalThis.localStorage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
globalThis.dispatchEvent ??= () => true;
globalThis.CustomEvent ??= class extends Event {};

const { loadSaved, saveTo, unsave, savedEntry, addBoard, renameBoard, deleteBoard, snapshot, search, searchPool, DEFAULT_BOARD } = await import("../public/saved.js");

const event = {
  id: "abc1234567",
  title: "Fed holds interest rates as inflation cools",
  image: "https://img/1.jpg",
  category: "business",
  place: "United States",
  latest: "2026-10-29T10:00:00Z",
  summary: "The Federal Reserve kept rates unchanged.",
  summarySource: { source: "BBC", link: "https://bbc/1" },
  why: "Borrowing costs shape mortgages worldwide.",
  sources: [{ source: "BBC", title: "Fed holds rates", link: "https://bbc/1", extra: "dropped" }],
  reports: [{ long: "not kept" }],
  storyIds: ["x"],
};

test("snapshot keeps the explainer, not the working data", () => {
  const s = snapshot(event);
  assert.equal(s.kind, "explainer");
  assert.equal(s.published, event.latest);
  assert.equal(s.why, event.why);
  assert.equal(s.reports, undefined);
  assert.deepEqual(Object.keys(s.sources[0]), ["source", "title", "link"]);
  const photo = snapshot({ id: "p1", title: "Storm", link: "https://g/1", source: "Guardian", image: "i", published: "2026-10-28T00:00:00Z" });
  assert.equal(photo.kind, "photo");
  assert.deepEqual(photo.sources, [{ source: "Guardian", title: "Storm", link: "https://g/1" }]);
});

test("save, move between boards, rename and delete boards", () => {
  mem.clear();
  assert.deepEqual(loadSaved(), { boards: [DEFAULT_BOARD], items: [] });
  saveTo(event);
  assert.equal(savedEntry(event.id).board, DEFAULT_BOARD);
  const first = savedEntry(event.id).savedAt;
  addBoard("  Economy   watch ");
  saveTo(event, "Economy watch");
  assert.equal(loadSaved().items.length, 1, "moving doesn't duplicate");
  assert.equal(savedEntry(event.id).savedAt, first, "keeps when it was first saved");
  renameBoard("Economy watch", "Money");
  assert.deepEqual(loadSaved().boards, [DEFAULT_BOARD, "Money"]);
  assert.equal(savedEntry(event.id).board, "Money");
  renameBoard(DEFAULT_BOARD, "Other");
  assert.ok(loadSaved().boards.includes(DEFAULT_BOARD), "the default board stays");
  deleteBoard("Money");
  assert.equal(savedEntry(event.id).board, DEFAULT_BOARD, "stories survive their board");
  unsave(event.id);
  assert.equal(savedEntry(event.id), null);
});

test("a broken store starts fresh", () => {
  mem.set("saved", "{oops");
  assert.deepEqual(loadSaved(), { boards: [DEFAULT_BOARD], items: [] });
});

const docs = [
  { id: "1", title: "Election results in Brazil", published: "2026-10-20T00:00:00Z" },
  { id: "2", title: "Markets rally", summary: "Investors cheer the Brazil election outcome", published: "2026-10-29T00:00:00Z" },
  { id: "3", title: "Federal Reserve holds rates", published: "2026-10-28T00:00:00Z" },
  { id: "4", title: "Café owners in São Paulo", published: "2026-10-27T00:00:00Z" },
];

test("search: every word must match, headline hits first, partial words and accents ok", () => {
  assert.deepEqual(search("brazil election", docs).map((d) => d.id), ["1", "2"]);
  assert.deepEqual(search("elec", docs).map((d) => d.id), ["1", "2"]);
  assert.deepEqual(search("elections", docs).map((d) => d.id), ["1", "2"]);
  assert.deepEqual(search("the fed", docs).map((d) => d.id), ["3"], "aliases and stopwords");
  assert.deepEqual(search("sao paulo cafe", docs).map((d) => d.id), ["4"]);
  assert.deepEqual(search("brazil tariffs", docs), []);
  assert.deepEqual(search("  ", docs), []);
});

test("searchPool: one entry per story, saved copy first", () => {
  const pool = searchPool({
    saved: [{ ...snapshot(event), board: "Saved" }],
    briefing: { items: [event], extra: [] },
    news: [{ id: "n1", title: "Fed holds rates", link: "https://bbc/1" }, { id: "n2", title: "Storm", link: "https://g/2" }],
    digests: [{ date: "2026-10-28", photos: [{ id: "n2", title: "Storm", link: "https://g/2" }, { id: "d1", title: "Quake", link: "https://g/3" }] }],
    history: [{ date: "2026-10-20", places: { Japan: [{ id: "h1", title: "Typhoon", link: "https://g/4" }] } }],
  });
  assert.deepEqual(pool.map((d) => [d.id, d.from]), [
    [event.id, "saved"],
    ["n2", "today"],
    ["d1", "earlier"],
    ["h1", "earlier"],
  ]);
  assert.equal(pool.at(-1).place, "Japan");
});
