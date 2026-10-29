import { test } from "node:test";
import assert from "node:assert/strict";
import { makePuzzle, mergeGames, puzzleNumber, regionOf } from "../scripts/game.mjs";

const NOW = Date.parse("2026-10-30T09:00:00Z");
const story = (place, rank, source = "A") => ({
  id: `${place}-${rank}`.toLowerCase(),
  title: `${place} story ${rank}`,
  link: `https://example.com/${place}/${rank}`,
  image: `https://img.example.com/${place}-${rank}.jpg`,
  source,
  category: "world",
  rank,
  published: new Date(NOW - 3600_000).toISOString(),
  place,
});

test("puzzle: five rounds from five different countries, each with the answer among four choices", () => {
  const stories = ["France", "France", "Japan", "Brazil", "Kenya", "India", "Canada", null].map((p, i) => (p ? story(p, i) : { ...story("X", i), place: undefined }));
  const p = makePuzzle(stories, NOW);
  assert.equal(p.date, "2026-10-30");
  assert.equal(p.number, 2);
  assert.equal(p.rounds.length, 5);
  assert.equal(new Set(p.rounds.map((r) => r.answer)).size, 5);
  for (const r of p.rounds) {
    assert.equal(r.choices.length, 4);
    assert.equal(new Set(r.choices).size, 4);
    assert.ok(r.choices.includes(r.answer), JSON.stringify(r));
  }
  assert.deepEqual(makePuzzle(stories, NOW), p, "same stories and day give the same puzzle");
});

test("puzzle: spells out map labels and picks nearby wrong answers", () => {
  const p = makePuzzle([story("United States of America", 0)], NOW);
  assert.equal(p.rounds[0].answer, "United States");
  assert.equal(regionOf("Dem. Rep. Congo"), "africa");
  assert.equal(puzzleNumber("2026-10-29"), 1);
});

test("games: a full day's puzzle stays fixed; earlier days are kept", () => {
  const full = { date: "2026-10-30", number: 2, rounds: [1, 2, 3, 4, 5] };
  const later = { date: "2026-10-30", number: 2, rounds: [9, 9, 9, 9, 9] };
  const yesterday = { date: "2026-10-29", number: 1, rounds: [1] };
  assert.deepEqual(mergeGames([full, yesterday], later), [full, yesterday]);
  const partial = { ...full, rounds: [1, 2] };
  assert.deepEqual(mergeGames([partial], later)[0], later);
  assert.deepEqual(mergeGames([later], { ...full, rounds: [] }), [later]);
});
