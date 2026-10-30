import { test } from "node:test";
import assert from "node:assert/strict";
import { tone } from "../scripts/tone.mjs";

test("good news needs a bright word and nothing grim", () => {
  assert.deepEqual(tone("Rare turtle hatchlings return to the wild after conservation push", "", "nature"), { good: true });
  assert.deepEqual(tone("James Webb telescope spots the most distant galaxy yet", "", "science"), { good: true });
  assert.deepEqual(tone("Record heat warning as wildfire spreads", "", "world"), {});
  assert.deepEqual(tone("Miners rescued after collapse kills two", "", "world"), {});
});

test("sport only counts records as good news", () => {
  assert.deepEqual(tone("Dream win WNBA finals Game 7", "", "sport"), {});
  assert.deepEqual(tone("Sprinter sets world record in Tokyo", "", "sport"), { good: true });
});

test("graphic stories are flagged, and never good news", () => {
  assert.deepEqual(tone("Airstrikes hit market, dozens wounded", ""), { graphic: true });
  assert.deepEqual(tone("Gunman opens fire at festival", ""), { graphic: true });
  assert.deepEqual(tone("Train crash in Spain kills 21", ""), {}, "a crash headline alone isn't assumed graphic");
});
