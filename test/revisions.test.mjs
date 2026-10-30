import { test } from "node:test";
import assert from "node:assert/strict";
import { markRevisions } from "../scripts/revisions.mjs";

const NOW = Date.parse("2026-10-30T12:00:00Z");

test("a changed headline gets a corrections note", () => {
  const stories = [{ id: "a", title: "Ten dead in train crash" }, { id: "b", title: "Same story" }, { id: "c", title: "Brand new" }];
  const previous = { stories: [{ id: "a", title: "Five dead in train crash" }, { id: "b", title: "Same story." }] };
  assert.equal(markRevisions(stories, previous, NOW), 1);
  assert.deepEqual(stories[0].revised, { at: "2026-10-30T12:00:00.000Z", was: "Five dead in train crash" });
  assert.equal(stories[1].revised, undefined, "punctuation-only changes are ignored");
  assert.equal(stories[2].revised, undefined);
});

test("notes carry over for a day, then drop", () => {
  const note = { at: "2026-10-30T02:00:00Z", was: "Old" };
  const keep = [{ id: "a", title: "New" }];
  markRevisions(keep, { stories: [{ id: "a", title: "New", revised: note }] }, NOW);
  assert.deepEqual(keep[0].revised, note);
  const drop = [{ id: "a", title: "New" }];
  markRevisions(drop, { stories: [{ id: "a", title: "New", revised: note }] }, NOW + 24 * 3600e3);
  assert.equal(drop[0].revised, undefined);
});

test("no previous snapshot means no notes", () => {
  assert.equal(markRevisions([{ id: "a", title: "x" }], null, NOW), 0);
});
