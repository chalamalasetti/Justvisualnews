// saved.html: the reader's boards of saved stories and explainers, and a search
// over those boards, today's news and the last few weeks of top photos.
// ?q=<words> opens on a search, ?board=<name> on one board.

import { loadSaved, saveControl, search, searchPool, addBoard, renameBoard, deleteBoard, unsave, cleanBoardName, DEFAULT_BOARD } from "./saved.js";

const ICONS = { world: "🌍", business: "📈", tech: "💻", science: "🔭", sport: "⚽", nature: "🌿", culture: "🎭", travel: "✈️", food: "🍜" };
const MAX_RESULTS = 12;
const $ = (id) => document.getElementById(id);

function el(tag, props = {}, children = []) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter((c) => c != null && c !== false));
  return node;
}

const link = (href, text, className) => el("a", { href, target: "_blank", rel: "noopener", textContent: text, ...(className && { className }) });
const day = (iso) => (iso ? new Date(iso).toLocaleDateString([], { day: "numeric", month: "short", year: new Date(iso).getFullYear() === new Date().getFullYear() ? undefined : "numeric" }) : "");

function photo(item, className) {
  const img = el("img", { src: item.image ?? "", alt: "", loading: "lazy", decoding: "async" });
  img.referrerPolicy = "no-referrer";
  img.addEventListener("load", () => img.classList.add("loaded"), { once: true });
  const box = el("a", { className, href: item.sources?.[0]?.link ?? item.link ?? "#", target: "_blank", rel: "noopener", tabIndex: -1, ariaHidden: "true" }, [img]);
  img.addEventListener("error", () => box.classList.add("no-photo"), { once: true });
  if (item.color) box.style.backgroundColor = item.color;
  return box;
}

let page = { boards: [], items: [] };
const params = new URLSearchParams(location.search);
let board = params.get("board") || "";

function setParam(k, v) {
  const url = new URL(location);
  v ? url.searchParams.set(k, v) : url.searchParams.delete(k);
  history.replaceState(null, "", url);
}

// A saved story, shown the way it was in the briefing.
function savedCard(item) {
  const lead = item.sources?.[0];
  return el("article", { className: "brief-card saved-card" }, [
    photo(item, "brief-photo"),
    el("div", { className: "brief-body" }, [
      el("p", { className: "brief-kicker" }, [
        item.category ? el("span", { className: "brief-cat", textContent: `${ICONS[item.category] ?? ""} ${item.category}` }) : null,
        [item.place, day(item.published)].filter(Boolean).map((x) => ` · ${x}`).join(""),
      ]),
      el("h3", {}, [lead ? link(lead.link, item.title) : item.title]),
      item.summary
        ? el("p", { className: "brief-summary" }, [item.summary, " ", item.summarySource ? link(item.summarySource.link, `(${item.summarySource.source})`, "brief-attr") : null])
        : null,
      item.why ? el("p", { className: "brief-why" }, [el("span", { className: "brief-label", textContent: "Why it matters" }), " ", item.why]) : null,
      item.background
        ? el("p", { className: "brief-muted" }, [el("b", { textContent: `${item.background.topic}: ` }), item.background.text, " ", link(item.background.link, "Wikipedia ↗", "brief-attr")])
        : null,
      item.sources?.length
        ? el("p", { className: "brief-sources" }, [
            el("span", { className: "brief-label", textContent: item.sources.length > 1 ? `${item.sources.length} sources` : "Source" }),
            ...item.sources.flatMap((s, i) => [i ? " · " : " ", link(s.link, s.source)]),
          ])
        : null,
      el("p", { className: "saved-actions" }, [saveControl(item)]),
    ]),
  ]);
}

function boardsView() {
  const s = loadSaved();
  if (board && !s.boards.includes(board)) board = "";
  const shown = s.items.filter((i) => !board || i.board === board);
  const count = (b) => s.items.filter((i) => i.board === b).length;
  const tab = (label, value, n) =>
    el("button", {
      type: "button",
      className: "follow-chip",
      ariaPressed: String(board === value),
      textContent: `${label} ${n}`,
      onclick: () => {
        board = value;
        setParam("board", value);
        boardsView();
      },
    });

  const tools = [
    el("button", {
      type: "button",
      className: "link",
      textContent: "+ New board",
      onclick: () => {
        const name = cleanBoardName(prompt("Name your new board", "") ?? "");
        if (!name) return;
        addBoard(name);
        board = name;
        setParam("board", name);
        boardsView();
      },
    }),
  ];
  if (board && board !== DEFAULT_BOARD) {
    tools.push(
      " · ",
      el("button", {
        type: "button",
        className: "link",
        textContent: "Rename",
        onclick: () => {
          const name = cleanBoardName(prompt("Rename this board", board) ?? "");
          if (!name || name === board) return;
          renameBoard(board, name);
          board = name;
          setParam("board", name);
          boardsView();
        },
      }),
      " · ",
      el("button", {
        type: "button",
        className: "link",
        textContent: "Delete board",
        onclick: () => {
          if (!confirm(`Delete the board "${board}"? Its stories move to ${DEFAULT_BOARD}.`)) return;
          deleteBoard(board);
          board = "";
          setParam("board", "");
          boardsView();
        },
      }),
    );
  }

  $("boards").replaceChildren(
    el("header", { className: "follow-top" }, [
      el("h2", { textContent: "Your boards" }),
      el("span", { className: "brief-muted", textContent: "Kept on this device. No account needed." }),
    ]),
    el("div", { className: "edition-chips saved-tabs", role: "group", ariaLabel: "Boards" }, [
      tab("All", "", s.items.length),
      ...s.boards.map((b) => tab(b, b, count(b))),
    ]),
    el("p", { className: "saved-tools brief-muted" }, tools),
    shown.length
      ? el("div", { className: "brief-list" }, shown.map(savedCard))
      : el("div", { className: "saved-empty" }, [
          el("p", { textContent: board ? `Nothing on "${board}" yet.` : "Nothing saved yet." }),
          el("p", { className: "brief-muted", textContent: "Tap ☆ Save on any briefing story or photo to keep it here, then use the board menu next to it to file it." }),
          el("p", {}, [el("a", { className: "chip on", href: "./", textContent: "Open today's briefing" })]),
        ]),
    backupRow(),
  );
}

// Boards live in this browser only, so offer a file copy for moving devices.
function backupRow() {
  const file = el("input", { type: "file", accept: "application/json,.json", hidden: true });
  file.onchange = async () => {
    try {
      const data = JSON.parse(await file.files[0].text());
      if (!Array.isArray(data.items) || !Array.isArray(data.boards)) throw new Error("not a boards file");
      const s = loadSaved();
      const ids = new Set(s.items.map((i) => i.id));
      const boards = [...new Set([...s.boards, ...data.boards.map(cleanBoardName).filter(Boolean)])];
      const items = [...s.items, ...data.items.filter((i) => i && i.id && i.title && !ids.has(i.id))];
      localStorage.setItem("saved", JSON.stringify({ boards, items }));
      boardsView();
    } catch {
      alert("That file isn't a Just Visual News boards file.");
    }
  };
  return el("p", { className: "brief-muted saved-backup" }, [
    el("button", {
      type: "button",
      className: "link",
      textContent: "Download a copy",
      onclick: () => {
        const blob = new Blob([JSON.stringify(loadSaved(), null, 1)], { type: "application/json" });
        el("a", { href: URL.createObjectURL(blob), download: "justvisualnews-boards.json" }).click();
      },
    }),
    " · ",
    el("button", { type: "button", className: "link", textContent: "Add from a copy", onclick: () => file.click() }),
    file,
  ]);
}

function resultRow(d) {
  const img = el("img", { src: d.image ?? "", alt: "", loading: "lazy" });
  img.referrerPolicy = "no-referrer";
  img.addEventListener("error", () => (img.style.visibility = "hidden"), { once: true });
  const href = d.sources?.[0]?.link ?? d.link;
  const from = d.sources?.length > 1 ? `${d.sources[0].source} +${d.sources.length - 1} more` : (d.sources?.[0]?.source ?? d.source);
  return el("li", {}, [
    img,
    el("span", {}, [
      href ? link(href, d.title) : el("b", { textContent: d.title }),
      el("small", { textContent: ` ${[from, d.place, day(d.published)].filter(Boolean).join(" · ")}${d.from === "saved" ? ` · on ${d.board}` : ""}` }),
      d.why ? el("small", { className: "saved-why", textContent: `Why it matters: ${d.why}` }) : null,
    ]),
    saveControl(d),
  ]);
}

const GROUPS = [
  ["saved", "In your boards"],
  ["today", "In today's news"],
  ["earlier", "Earlier"],
];

function resultsView(q) {
  const box = $("results");
  if (!q.trim()) {
    box.hidden = true;
    $("boards").hidden = false;
    return;
  }
  const found = search(q, searchPool({ ...page, saved: loadSaved().items }));
  $("boards").hidden = true;
  box.hidden = false;
  box.replaceChildren(
    el("header", { className: "follow-top" }, [
      el("h2", { textContent: found.length ? `${found.length} ${found.length === 1 ? "story" : "stories"} for “${q.trim()}”` : `Nothing found for “${q.trim()}”` }),
      el("span", { className: "brief-muted", textContent: found.length ? "" : "Try fewer words, a name or a country." }),
    ]),
    ...GROUPS.flatMap(([key, label]) => {
      const list = found.filter((d) => d.from === key);
      if (!list.length) return [];
      return [
        el("h3", { className: "saved-group", textContent: `${label} · ${list.length}` }),
        el("ul", { className: "follow-list saved-results" }, list.slice(0, MAX_RESULTS).map(resultRow)),
      ];
    }),
  );
}

async function getJson(path) {
  try {
    const res = await fetch(path, { cache: "no-cache" });
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}

const input = $("q");
let timer;
input.addEventListener("input", () => {
  clearTimeout(timer);
  timer = setTimeout(() => {
    setParam("q", input.value.trim());
    resultsView(input.value);
  }, 150);
});
$("searchForm").addEventListener("submit", (e) => {
  e.preventDefault();
  input.blur();
});
addEventListener("saved-changed", () => {
  if ($("boards").hidden) return;
  boardsView();
});

boardsView();
input.value = params.get("q") ?? "";
if (input.value) resultsView(input.value);

const [news, briefing, digests, hist] = await Promise.all([
  getJson("data/news.json"),
  getJson("data/briefing.json"),
  getJson("data/digests.json"),
  getJson("data/history.json"),
]);
page = { news: news?.stories ?? [], briefing, digests: digests?.digests ?? [], history: hist?.days ?? [] };
if (input.value) resultsView(input.value);
