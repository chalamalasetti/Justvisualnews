// "Guess Where?": the daily news photo game. Five photos from data/games.json,
// four countries each. Progress, scores and streaks live in this browser only.
// ?d=YYYY-MM-DD plays an earlier day's puzzle.

const $ = (id) => document.getElementById(id);
const KEY = "guessWhere";
const DAY_MS = 24 * 60 * 60 * 1000;

let game = null;
let games = [];
let round = 0;
let saved = {};

const el = (tag, props = {}, children = []) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};

const today = () => new Date().toISOString().slice(0, 10);
const niceDate = (date) => new Date(`${date}T12:00:00Z`).toLocaleDateString(undefined, { timeZone: "UTC", weekday: "long", month: "long", day: "numeric" });

function load() {
  try {
    return JSON.parse(localStorage.getItem(KEY)) || {};
  } catch {
    return {};
  }
}

function store() {
  try {
    localStorage.setItem(KEY, JSON.stringify(saved));
  } catch {}
}

// The state for the puzzle being played: the country picked for each photo answered so far, by photo id.
const entry = () => (saved[game.date] ??= { picks: {} });
const answered = (e) => game.rounds.filter((r) => r.id in e.picks);
const marks = (e) => answered(e).map((r) => e.picks[r.id] === r.answer);
const nextUnanswered = (e) => game.rounds.findIndex((r) => !(r.id in e.picks));
const finished = (e) => nextUnanswered(e) === -1;

// Days in a row with a finished puzzle, counting back from today (or yesterday, if today isn't played yet).
export function streaks(record, now = Date.now()) {
  const done = new Set(Object.entries(record).filter(([, e]) => e.done).map(([d]) => d));
  const day = (ms) => new Date(ms).toISOString().slice(0, 10);
  let t = done.has(day(now)) ? now : now - DAY_MS;
  let current = 0;
  while (done.has(day(t))) {
    current++;
    t -= DAY_MS;
  }
  let best = 0;
  let run = 0;
  let prev = null;
  for (const d of [...done].sort()) {
    run = prev && Date.parse(d) - Date.parse(prev) === DAY_MS ? run + 1 : 1;
    best = Math.max(best, run);
    prev = d;
  }
  return { current, best };
}

function renderStreakPill() {
  const { current } = streaks(saved);
  $("streakPill").hidden = !current;
  $("streakPill").textContent = `🔥 ${current}`;
}

function show(section) {
  for (const id of ["intro", "round", "results", "empty"]) $(id).hidden = id !== section;
  scrollTo(0, 0);
}

function renderDots() {
  const m = marks(entry());
  $("dots").replaceChildren(
    ...game.rounds.map((_, i) => el("span", { className: i < m.length ? (m[i] ? "hit" : "miss") : i === round ? "now" : "" })),
  );
}

function playRound(i) {
  round = i;
  const r = game.rounds[i];
  show("round");
  $("reveal").hidden = true;
  const img = $("roundImg");
  img.classList.remove("in");
  img.referrerPolicy = "no-referrer";
  img.onload = () => img.classList.add("in");
  img.onerror = () => skipBroken(i);
  img.src = r.image;
  $("credit").textContent = `Photo ${i + 1} of ${game.rounds.length} · via ${r.source}`;
  $("choices").replaceChildren(
    ...r.choices.map((c) => el("button", { type: "button", className: "choice", textContent: c, onclick: () => pick(c) })),
  );
  renderDots();
  if (game.rounds[i + 1]) new Image().src = game.rounds[i + 1].image;
}

// A photo the publisher won't serve can't be guessed: drop it from this puzzle for everyone on this device.
function skipBroken(i) {
  game.rounds.splice(i, 1);
  if (!game.rounds.length) return show("empty");
  i < game.rounds.length ? playRound(i) : finish();
}

function pick(choice) {
  const e = entry();
  const r = game.rounds[round];
  if (r.id in e.picks) return;
  e.picks[r.id] = choice;
  const right = choice === r.answer;
  for (const b of $("choices").children) {
    b.disabled = true;
    if (b.textContent === r.answer) b.classList.add("right");
    else if (b.textContent === choice) b.classList.add("wrong");
  }
  if (navigator.vibrate) navigator.vibrate(right ? 30 : [40, 60, 40]);
  $("verdict").textContent = right ? `✅ Yes! ${r.answer}.` : `❌ It was ${r.answer}.`;
  $("verdict").className = `reveal-verdict ${right ? "hit" : "miss"}`;
  $("revealTitle").textContent = r.title;
  $("revealLink").href = r.link;
  $("nextRound").textContent = round + 1 < game.rounds.length ? "Next photo ›" : "See my score ›";
  $("reveal").hidden = false;
  renderDots();
  if (finished(e)) {
    e.done = true;
    e.score = marks(e).filter(Boolean).length;
    e.of = game.rounds.length;
  }
  store();
  $("nextRound").focus({ preventScroll: true });
}

$("nextRound").onclick = () => (round + 1 < game.rounds.length ? playRound(round + 1) : finish());

const emoji = (m) => m.map((ok) => (ok ? "🟩" : "🟥")).join("");

function verdictFor(score, of) {
  if (score === of) return "Perfect! You know your world. 🌍";
  if (score >= of - 1) return "So close to perfect.";
  if (score >= of / 2) return "Not bad, globetrotter.";
  return "The world is a big place. Try again tomorrow.";
}

function finish() {
  const e = entry();
  const m = marks(e);
  const score = m.filter(Boolean).length;
  show("results");
  renderStreakPill();
  $("resultsLabel").textContent = `Guess Where? #${game.number} · ${niceDate(game.date)}`;
  $("scoreLine").textContent = `${score}/${game.rounds.length} · ${verdictFor(score, game.rounds.length)}`;
  $("emojiRow").textContent = emoji(m);

  const all = Object.values(saved).filter((x) => x.done);
  const { current, best } = streaks(saved);
  $("statPlayed").textContent = all.length;
  $("statAvg").textContent = all.length ? (all.reduce((n, x) => n + (x.score ?? 0), 0) / all.length).toFixed(1) : "0";
  $("statStreak").textContent = current;
  $("statBest").textContent = best;

  $("recap").replaceChildren(
    ...game.rounds.map((r, i) =>
      el("li", {}, [
        el("a", { href: r.link, target: "_blank", rel: "noopener" }, [
          el("img", { src: r.image, alt: "", loading: "lazy", referrerPolicy: "no-referrer" }),
          el("span", { className: "recap-text" }, [
            el("b", { textContent: `${m[i] ? "🟩" : "🟥"} ${r.answer}` }),
            el("span", { textContent: r.title }),
          ]),
        ]),
      ]),
    ),
  );
  renderArchive();
  tick();
}

// Other days' puzzles you haven't finished yet.
function renderArchive() {
  document.querySelector(".archive")?.remove();
  const open = games.filter((g) => g.date !== game.date && !saved[g.date]?.done).slice(0, 7);
  if (!open.length) return;
  $("recap").after(
    el("div", { className: "archive" }, [
      el("h3", { textContent: "Missed a day? Play it now" }),
      el("div", { className: "end-actions" }, open.map((g) => el("a", { className: "chip", href: `?d=${g.date}`, textContent: `#${g.number}` }))),
    ]),
  );
}

function tick() {
  if ($("results").hidden) return;
  const left = Date.parse(`${today()}T00:00:00Z`) + DAY_MS - Date.now();
  const h = Math.floor(left / 3600000);
  const mins = Math.floor((left % 3600000) / 60000);
  $("nextIn").textContent = game.date === today() ? `Next puzzle in ${h}h ${String(mins).padStart(2, "0")}m` : "";
  setTimeout(tick, 30000);
}

function flash(msg) {
  const t = el("div", { className: "toast", textContent: msg });
  document.body.append(t);
  setTimeout(() => t.remove(), 1800);
}

$("shareScore").onclick = async () => {
  const m = marks(entry());
  const { current } = streaks(saved);
  const url = new URL("play.html", location.href).href;
  const text = `Guess Where? #${game.number} 🌍 ${m.filter(Boolean).length}/${game.rounds.length}\n${emoji(m)}${current > 1 ? `\n🔥 ${current}-day streak` : ""}`;
  try {
    if (navigator.share) return await navigator.share({ text: `${text}\n${url}` });
    await navigator.clipboard.writeText(`${text}\n${url}`);
    flash("Score copied. Paste it anywhere!");
  } catch {}
};

$("start").onclick = () => playRound(nextUnanswered(entry()));

async function start() {
  saved = load();
  renderStreakPill();
  try {
    const res = await fetch("data/games.json", { cache: "no-store" });
    games = (await res.json()).games ?? [];
  } catch {
    games = [];
  }
  const want = new URLSearchParams(location.search).get("d");
  game = games.find((g) => g.date === want) ?? games[0];
  if (!game?.rounds?.length) return show("empty");

  $("puzzleLabel").textContent = `#${game.number}`;
  $("introDate").textContent = `Puzzle #${game.number} · ${niceDate(game.date)}`;
  const e = entry();
  if (finished(e)) return finish();
  const done = answered(e).length;
  if (done) $("start").textContent = `Carry on (${done} of ${game.rounds.length} done)`;
  show("intro");
}

addEventListener("keydown", (e) => {
  if ($("round").hidden) return;
  const n = Number(e.key);
  const buttons = [...$("choices").children];
  if (n >= 1 && n <= buttons.length && !buttons[n - 1].disabled) buttons[n - 1].click();
});

start();
