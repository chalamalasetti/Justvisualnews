// "Guess Where?": a daily game of five news photos. For each one the player
// picks the country it came from out of four. Writes public/data/games.json
// with today's puzzle and the last two weeks.
//
// Everyone gets the same puzzle all day, so once a day has five rounds it is
// kept as is. Builds don't keep state, so earlier days are read back from the
// live site, like the daily digest.

import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { siteOrigin } from "./seo.mjs";
import { COUNTRIES } from "./places.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "public/data/games.json");
const ROUNDS = 5;
const CHOICES = 4;
const KEEP_DAYS = 14;
const DAY_MS = 24 * 60 * 60 * 1000;
// Puzzle #1 is the launch day.
const FIRST_DAY = Date.parse("2026-10-29T00:00:00Z");

// Map labels from world-atlas, spelled out for people.
const NAMES = {
  "Bosnia and Herz.": "Bosnia and Herzegovina",
  "Dem. Rep. Congo": "DR Congo",
  "Dominican Rep.": "Dominican Republic",
  "S. Sudan": "South Sudan",
  "United States of America": "United States",
};
export const displayName = (country) => NAMES[country] ?? country;

// Rough regions, so the wrong answers are neighbours rather than giveaways.
const REGIONS = {
  europe: ["Albania", "Austria", "Belarus", "Belgium", "Bosnia and Herz.", "Bulgaria", "Croatia", "Cyprus", "Czechia", "Denmark", "Estonia", "Finland", "France", "Germany", "Greece", "Greenland", "Hungary", "Iceland", "Ireland", "Italy", "Kosovo", "Latvia", "Lithuania", "Moldova", "Netherlands", "Norway", "Poland", "Portugal", "Romania", "Russia", "Serbia", "Slovakia", "Slovenia", "Spain", "Sweden", "Switzerland", "Ukraine", "United Kingdom"],
  mideast: ["Afghanistan", "Armenia", "Azerbaijan", "Egypt", "Iran", "Iraq", "Israel", "Jordan", "Kuwait", "Lebanon", "Oman", "Palestine", "Qatar", "Saudi Arabia", "Syria", "Turkey", "United Arab Emirates", "Yemen"],
  africa: ["Algeria", "Angola", "Botswana", "Burkina Faso", "Cameroon", "Congo", "Dem. Rep. Congo", "Eritrea", "Ethiopia", "Ghana", "Kenya", "Libya", "Madagascar", "Malawi", "Mali", "Morocco", "Mozambique", "Namibia", "Niger", "Nigeria", "Rwanda", "S. Sudan", "Senegal", "Sierra Leone", "Somalia", "South Africa", "Sudan", "Tanzania", "Tunisia", "Uganda", "Zambia", "Zimbabwe"],
  asia: ["Australia", "Bangladesh", "Cambodia", "China", "India", "Indonesia", "Japan", "Kazakhstan", "Laos", "Malaysia", "Mongolia", "Myanmar", "Nepal", "New Zealand", "North Korea", "Pakistan", "Papua New Guinea", "Philippines", "South Korea", "Sri Lanka", "Taiwan", "Thailand", "Uzbekistan", "Vietnam"],
  americas: ["Argentina", "Bahamas", "Bolivia", "Brazil", "Canada", "Chile", "Colombia", "Costa Rica", "Cuba", "Dominican Rep.", "Ecuador", "El Salvador", "Guatemala", "Haiti", "Honduras", "Jamaica", "Mexico", "Nicaragua", "Panama", "Paraguay", "Peru", "Puerto Rico", "United States of America", "Uruguay", "Venezuela"],
};
const REGION_OF = Object.fromEntries(Object.entries(REGIONS).flatMap(([region, list]) => list.map((c) => [c, region])));
export const regionOf = (country) => REGION_OF[country] ?? null;

// Small seeded generator so a day's puzzle is the same on every build.
function rng(seed) {
  let h = 2166136261;
  for (const ch of seed) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}

function shuffle(list, rand) {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// Two wrong answers from the same region when there are any, the rest from anywhere.
export function choicesFor(answer, rand) {
  const region = regionOf(answer);
  const near = shuffle(COUNTRIES.filter((c) => c !== answer && region && regionOf(c) === region), rand).slice(0, 2);
  const far = shuffle(COUNTRIES.filter((c) => c !== answer && !near.includes(c)), rand).slice(0, CHOICES - 1 - near.length);
  return shuffle([answer, ...near, ...far], rand).map(displayName);
}

const dayOf = (ms) => new Date(ms).toISOString().slice(0, 10);
export const puzzleNumber = (date) => Math.round((Date.parse(`${date}T00:00:00Z`) - FIRST_DAY) / DAY_MS) + 1;

// Five photos from five different countries, biggest stories first, from the last day if possible.
export function makePuzzle(stories, now = Date.now()) {
  const date = dayOf(now);
  const placed = stories.filter((s) => s.place && s.image);
  const recent = placed.filter((s) => s.published && now - Date.parse(s.published) < DAY_MS);
  const pool = (recent.length >= ROUNDS ? recent : placed)
    .slice()
    .sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99) || (b.published ?? "").localeCompare(a.published ?? ""));
  const picked = [];
  for (const s of pool) {
    if (picked.length >= ROUNDS) break;
    if (picked.some((p) => p.place === s.place)) continue;
    picked.push(s);
  }
  const rand = rng(date);
  const rounds = shuffle(picked, rand).map(({ id, title, link, image, source, category, place }) => ({
    id,
    title,
    link,
    image,
    source,
    category,
    answer: displayName(place),
    choices: choicesFor(place, rand),
  }));
  return { date, number: puzzleNumber(date), rounds };
}

// Keeps today's puzzle once it is complete, so players all day see the same five.
export function mergeGames(previous, puzzle) {
  const old = previous.find((g) => g.date === puzzle.date);
  const today = old && old.rounds?.length >= ROUNDS ? old : puzzle.rounds.length >= (old?.rounds?.length ?? 0) ? puzzle : old;
  const earlier = previous
    .filter((g) => g && /^\d{4}-\d{2}-\d{2}$/.test(g.date) && g.date < puzzle.date && Array.isArray(g.rounds) && g.rounds.length)
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, KEEP_DAYS - 1);
  return [today, ...earlier].filter((g) => g.rounds.length);
}

async function loadPrevious(site, offline) {
  if (site && !offline) {
    try {
      const res = await fetch(`${site}/data/games.json`, { signal: AbortSignal.timeout(10000), cache: "no-store" });
      if (res.ok) return (await res.json()).games ?? [];
    } catch {
      // Fall through to the local copy.
    }
  }
  try {
    return JSON.parse(await readFile(OUT, "utf8")).games ?? [];
  } catch {
    return [];
  }
}

export async function writeGame(stories, { offline = false, now = Date.now() } = {}) {
  const puzzle = makePuzzle(stories, now);
  const games = mergeGames(await loadPrevious(siteOrigin(), offline), puzzle);
  if (!games.length) return;
  await writeFile(OUT, JSON.stringify({ updated: new Date(now).toISOString(), games }, null, 1) + "\n");
  console.log(`wrote Guess Where #${games[0].number} (${games[0].rounds.length} rounds) and ${games.length} days of games`);
}
