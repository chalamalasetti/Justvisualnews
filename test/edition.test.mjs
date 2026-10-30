import { test } from "node:test";
import assert from "node:assert/strict";
import { buildEdition, describeEdition, DEFAULT } from "../public/edition.js";

const it = (id, category, place) => ({ id, category, ...(place && { place }) });
const data = {
  items: [it("w1", "world", "Spain"), it("w2", "world", "Israel"), it("b1", "business"), it("w3", "world", "Japan"), it("t1", "tech"), it("s1", "science"), it("w4", "world"), it("n1", "nature"), it("sp1", "sport"), it("c1", "culture")],
  extra: [it("t2", "tech"), it("w5", "world", "India"), it("t3", "tech"), it("f1", "food"), it("w6", "world", "India")],
};

test("default edition is the day's ten", () => {
  assert.deepEqual(buildEdition(data, DEFAULT).map((i) => i.id), data.items.map((i) => i.id));
});

test("personal edition keeps the top three, then countries, then interests", () => {
  const ids = buildEdition(data, { interests: ["tech"], countries: ["India"], minutes: 3 }).map((i) => i.id);
  assert.deepEqual(ids.slice(0, 3), ["w1", "w2", "b1"]);
  assert.deepEqual(ids.slice(3, 5), ["w5", "w6"]);
  assert.deepEqual(ids.slice(5, 8), ["t1", "t2", "t3"]);
  assert.equal(ids.length, 10);
  assert.equal(new Set(ids).size, 10);
});

test("reading time sets the length", () => {
  assert.equal(buildEdition(data, { ...DEFAULT, minutes: 1 }).length, 5);
  assert.equal(buildEdition(data, { ...DEFAULT, minutes: 10 }).length, 15);
});

test("edition label", () => {
  assert.equal(describeEdition(DEFAULT), "");
  assert.equal(describeEdition({ interests: ["tech", "science"], countries: ["India"], minutes: 3 }), "Your edition: Tech, Science · India");
});
