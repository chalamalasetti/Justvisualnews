import { test } from "node:test";
import assert from "node:assert/strict";
import { cardKey, arrange, move, loadOrder, saveOrder, KEY } from "../public/card-order-lib.js";

const memory = () => {
  const m = new Map();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), m };
};

test("card keys come from the colour class", () => {
  assert.equal(cardKey(["feature", "f-play"]), "play");
  assert.equal(cardKey(["feature", "f-ba", "dragging"]), "ba");
  assert.equal(cardKey(["feature"]), null);
});

test("with nothing saved the page order stands", () => {
  assert.deepEqual(arrange(["a", "b", "c"], null), ["a", "b", "c"]);
  assert.deepEqual(arrange(["a", "b", "c"], []), ["a", "b", "c"]);
});

test("a saved order is kept, and retired cards drop out", () => {
  assert.deepEqual(arrange(["a", "b", "c"], ["c", "a", "b"]), ["c", "a", "b"]);
  assert.deepEqual(arrange(["a", "c"], ["c", "b", "a", "a"]), ["c", "a"]);
});

test("new cards land next to their default neighbour, or first", () => {
  // "x" is new and leads the page, so it goes first.
  assert.deepEqual(arrange(["x", "a", "b", "c"], ["c", "b", "a"]), ["x", "c", "b", "a"]);
  // "y" sits after "b" on the page, so it follows "b" wherever the reader put it.
  assert.deepEqual(arrange(["a", "b", "y", "c"], ["c", "b", "a"]), ["c", "b", "y", "a"]);
  // Two new cards in a row stay together.
  assert.deepEqual(arrange(["a", "y", "z", "b"], ["b", "a"]), ["b", "a", "y", "z"]);
});

test("moving stops at the ends", () => {
  assert.deepEqual(move(["a", "b", "c"], "c", -1), ["a", "c", "b"]);
  assert.deepEqual(move(["a", "b", "c"], "a", 1), ["b", "a", "c"]);
  assert.deepEqual(move(["a", "b", "c"], "a", -1), ["a", "b", "c"]);
  assert.deepEqual(move(["a", "b", "c"], "c", 1), ["a", "b", "c"]);
  assert.deepEqual(move(["a", "b"], "q", 1), ["a", "b"]);
});

test("saving the default order clears it, junk reads as nothing", () => {
  const s = memory();
  saveOrder(s, ["b", "a"], ["a", "b"]);
  assert.deepEqual(loadOrder(s), ["b", "a"]);
  saveOrder(s, ["a", "b"], ["a", "b"]);
  assert.equal(s.m.has(KEY), false);
  s.setItem(KEY, "{oops");
  assert.equal(loadOrder(s), null);
  s.setItem(KEY, JSON.stringify(["a", 3]));
  assert.deepEqual(loadOrder(s), ["a"]);
});
