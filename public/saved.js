// Save and search. Readers keep stories and explainers in personal boards
// ("Saved" plus any they make), stored in localStorage ("saved") with a copy of
// the story, so a saved explainer still opens after it leaves the briefing.
// Search runs over the saved stories, today's news and the last few weeks of
// top photos, all in the browser.

import { keywords } from "./follow.js";

const KEY = "saved";
export const DEFAULT_BOARD = "Saved";
const MAX_ITEMS = 300;
const MAX_BOARDS = 30;

const empty = () => ({ boards: [DEFAULT_BOARD], items: [] });

export function loadSaved() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || "null");
    if (s && Array.isArray(s.boards) && Array.isArray(s.items)) {
      return { boards: s.boards.includes(DEFAULT_BOARD) ? s.boards : [DEFAULT_BOARD, ...s.boards], items: s.items };
    }
  } catch {}
  return empty();
}

function store(s) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {}
  dispatchEvent(new CustomEvent("saved-changed"));
  return s;
}

const keyOf = (x) => x.id || x.link;

// The parts of a briefing event or a photo worth keeping: enough to show it again, never the article.
export function snapshot(x) {
  const sources = x.sources ?? (x.link ? [{ source: x.source, title: x.title, link: x.link }] : []);
  return {
    id: keyOf(x),
    kind: x.why || x.sources ? "explainer" : "photo",
    title: x.title,
    image: x.image,
    ...(x.color && { color: x.color }),
    category: x.category,
    place: x.place,
    published: x.latest ?? x.published,
    ...(x.summary && { summary: x.summary, summarySource: x.summarySource }),
    ...(x.why && { why: x.why }),
    ...(x.background && { background: { topic: x.background.topic, text: x.background.text, link: x.background.link } }),
    sources: sources.slice(0, 6).map(({ source, title, link }) => ({ source, title, link })),
  };
}

export function savedEntry(id, s = loadSaved()) {
  return s.items.find((x) => x.id === id) ?? null;
}

// Puts a story on a board (moving it if it's already saved elsewhere).
export function saveTo(x, board = DEFAULT_BOARD, s = loadSaved()) {
  const snap = snapshot(x);
  const boards = s.boards.includes(board) ? s.boards : [...s.boards, board].slice(0, MAX_BOARDS);
  const old = s.items.find((i) => i.id === snap.id);
  const items = [{ ...snap, board, savedAt: old?.savedAt ?? Date.now() }, ...s.items.filter((i) => i.id !== snap.id)];
  return store({ boards, items: items.slice(0, MAX_ITEMS) });
}

export function unsave(id, s = loadSaved()) {
  return store({ ...s, items: s.items.filter((i) => i.id !== id) });
}

export function cleanBoardName(name) {
  return String(name ?? "").replace(/\s+/g, " ").trim().slice(0, 40);
}

export function addBoard(name, s = loadSaved()) {
  const n = cleanBoardName(name);
  if (!n || s.boards.includes(n) || s.boards.length >= MAX_BOARDS) return s;
  return store({ ...s, boards: [...s.boards, n] });
}

export function renameBoard(from, to, s = loadSaved()) {
  const n = cleanBoardName(to);
  if (!n || from === DEFAULT_BOARD || !s.boards.includes(from) || s.boards.includes(n)) return s;
  return store({
    boards: s.boards.map((b) => (b === from ? n : b)),
    items: s.items.map((i) => (i.board === from ? { ...i, board: n } : i)),
  });
}

// Deleting a board keeps its stories: they go back to "Saved".
export function deleteBoard(name, s = loadSaved()) {
  if (name === DEFAULT_BOARD) return s;
  return store({
    boards: s.boards.filter((b) => b !== name),
    items: s.items.map((i) => (i.board === name ? { ...i, board: DEFAULT_BOARD } : i)),
  });
}

// ---- Search ----

const fold = (t) => String(t ?? "").toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");

// Every word typed must appear (as a word or the start of one) somewhere in the
// story; headline hits count most. Returns the matches, best and newest first.
export function search(query, docs) {
  // Typed words, minus "the", "and" and the like. A word can be typed fully
  // ("elections") or not ("elec"); either finds "election".
  const terms = queryTerms(query);
  if (!terms.length) return [];
  const out = [];
  for (const d of docs) {
    const title = words(d.title);
    const rest = words([d.summary, d.why, d.background?.text, d.place, d.category, d.board, d.source, ...(d.sources ?? []).map((s) => `${s.source} ${s.title}`)].join(" "));
    let score = 0;
    for (const { word, stem } of terms) {
      const hit = (set) => [...set].some((w) => w.startsWith(word) || w.startsWith(stem));
      if (hit(title)) score += 3;
      else if (hit(rest)) score += 1;
      else {
        score = 0;
        break;
      }
    }
    if (score) out.push({ doc: d, score });
  }
  return out
    .sort((a, b) => b.score - a.score || String(b.doc.published ?? "").localeCompare(String(a.doc.published ?? "")))
    .map((r) => r.doc);
}

export function queryTerms(query) {
  return fold(query)
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length > 1)
    .map((word) => ({ word, stem: keywords(word)[0] }))
    .filter((t) => t.stem || t.word.length < 3)
    .map((t) => ({ word: t.word, stem: fold(t.stem ?? t.word) }));
}

function words(text) {
  return new Set([...fold(text).split(/[^\p{L}\p{N}]+/u).filter(Boolean), ...keywords(text)]);
}

// One list of everything searchable, without repeats: the saved copy wins, then
// today's explainers, today's photos, then earlier days.
export function searchPool({ saved = [], briefing = null, news = [], digests = [], history = [] }) {
  const seen = new Set();
  const out = [];
  const add = (d, from) => {
    const k = keyOf(d);
    if (!k || !d.title || seen.has(k) || (d.link && seen.has(d.link))) return;
    seen.add(k);
    if (d.link) seen.add(d.link);
    for (const s of d.sources ?? []) if (s.link) seen.add(s.link);
    out.push({ ...d, id: k, from, published: d.published ?? d.latest });
  };
  for (const d of saved) add(d, "saved");
  for (const d of [...(briefing?.items ?? []), ...(briefing?.extra ?? [])]) add(d, "today");
  for (const d of news) add(d, "today");
  for (const day of digests) for (const p of day.photos ?? []) add(p, "earlier");
  for (const day of history) for (const [place, list] of Object.entries(day.places ?? {})) for (const p of list) add({ ...p, place }, "earlier");
  return out;
}

// ---- The save chip on briefing cards and in the photo viewer ----

function el(tag, props = {}, children = []) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter((c) => c != null && c !== false));
  return node;
}

// "☆ Save" until saved, then "★ Saved" plus a board picker (with "New board…").
export function saveControl(x) {
  const id = keyOf(x);
  const wrap = el("span", { className: "save-ctl" });
  const btn = el("button", { type: "button", className: "follow-chip save-btn" });
  const pick = el("select", { className: "save-board", ariaLabel: "Board" });
  const paint = () => {
    // Cards are redrawn often; a control that left the page stops listening.
    if (wrap.isConnected === false && wrap.dataset.shown) return removeEventListener("saved-changed", paint);
    const s = loadSaved();
    const entry = savedEntry(id, s);
    btn.textContent = entry ? "★ Saved" : "☆ Save";
    btn.ariaPressed = String(Boolean(entry));
    btn.title = entry ? "Remove from your boards" : "Save to your boards";
    pick.hidden = !entry;
    if (entry) {
      pick.replaceChildren(...s.boards.map((b) => new Option(b, b, false, b === entry.board)), new Option("New board…", "\u0000new"));
    }
  };
  btn.onclick = () => {
    if (savedEntry(id)) unsave(id);
    else saveTo(x);
    paint();
  };
  pick.onchange = () => {
    let board = pick.value;
    if (board === "\u0000new") {
      board = cleanBoardName(prompt("Name your new board", "") ?? "");
      if (!board) return paint();
    }
    saveTo(x, board);
  };
  paint();
  addEventListener("saved-changed", paint);
  wrap.append(btn, pick);
  requestAnimationFrame(() => (wrap.dataset.shown = "1"));
  return wrap;
}

export const savedCount = () => loadSaved().items.length;
