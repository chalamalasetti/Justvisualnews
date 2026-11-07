// Health tab of For My Life (life.html#health). The reader picks conditions from
// a fixed list; the page downloads the same public data/health.json as everyone
// else and shows, for each chosen condition, what to watch for, official news
// and safety alerts, new research and studies looking for volunteers.
// The chosen conditions stay on this device (inside the PIN lock when it is on)
// and are never sent anywhere. All wording and matching live in health-lib.js.

import * as H from "./health-lib.js";
import { privateStorage, vaultMarked } from "./private-storage.js";

const $ = (id) => document.getElementById(id);
function el(tag, props = {}, children = []) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...[children].flat(Infinity).filter((c) => c != null && c !== false));
  return node;
}
const store = {
  get(k, fallback) {
    try {
      return JSON.parse(privateStorage.getItem(k) ?? "null") ?? fallback;
    } catch {
      return fallback;
    }
  },
  set(k, v) {
    try {
      privateStorage.setItem(k, JSON.stringify(v));
    } catch {}
  },
};
const chip = (label, onclick, extra = {}) => el("button", { type: "button", className: extra.ariaPressed === "true" ? "chip on" : "chip", textContent: label, onclick, ...extra });
const ext = (href, text, cls) => el("a", { href, target: "_blank", rel: "noopener noreferrer", textContent: text, className: cls ?? "" });
const day = (iso) => {
  if (!iso) return "";
  const t = Date.parse(iso.length === 10 ? `${iso}T12:00:00` : iso);
  return Number.isFinite(t) ? new Date(t).toLocaleDateString([], { month: "short", day: "numeric", year: new Date(t).getFullYear() === new Date().getFullYear() ? undefined : "numeric" }) : "";
};
const ago = (iso) => {
  if (!iso) return "never";
  const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (m < 2) return "just now";
  if (m < 60) return `${m} min ago`;
  if (m < 48 * 60) return `${Math.round(m / 60)} h ago`;
  return day(iso);
};

const state = {
  data: null,
  failed: false,
  ids: H.cleanConditions(store.get(H.CONDITIONS_KEY, [])),
  picking: false,
  query: "",
  base: null,
};
const panel = () => $("panel-health");

// "New since your last visit": a visit is a 30-minute window.
function visitBaseline() {
  const now = Date.now();
  const current = [...H.itemIds(state.data, state.ids)];
  const s = store.get(H.SEEN_KEY, null);
  if (!s?.at) {
    store.set(H.SEEN_KEY, { at: new Date(now).toISOString(), ids: current, base: null });
    return null;
  }
  const merged = [...new Set([...(s.ids ?? []), ...current])].slice(-3000);
  if (now - Date.parse(s.at) > 30 * 60 * 1000) {
    store.set(H.SEEN_KEY, { at: new Date(now).toISOString(), ids: merged, base: s.ids ?? [] });
    return new Set(s.ids ?? []);
  }
  store.set(H.SEEN_KEY, { ...s, ids: merged });
  return s.base ? new Set(s.base) : null;
}
const isNew = (key) => state.base != null && !state.base.has(key);

function save(ids) {
  state.ids = H.cleanConditions(ids);
  store.set(H.CONDITIONS_KEY, state.ids);
  // Newly added conditions don't count as "new" items: mark what's there as seen.
  const s = store.get(H.SEEN_KEY, null);
  const current = [...H.itemIds(state.data, state.ids)];
  if (s) store.set(H.SEEN_KEY, { ...s, ids: [...new Set([...(s.ids ?? []), ...current])].slice(-3000), base: [...new Set([...(s.base ?? []), ...current])] });
  if (state.base) for (const k of current) state.base.add(k);
  render();
}

// ------------------------------------------------------------ pieces

function intro() {
  return el("section", { className: "life-privacy hl-intro" }, [
    el("h2", { textContent: "🩺 Health" }),
    el("p", { textContent: "Follow the medical conditions that matter in your home. For each one: what to watch for, official news and safety alerts, new research and studies looking for volunteers." }),
    el("p", { className: "lc-note", textContent: `Private: you pick from a fixed list, nothing is typed in or sent anywhere. Your list is saved only in this browser${vaultMarked() ? ", encrypted behind your PIN" : ""}; it is not part of a shared household. Everyone downloads the same public file and this page picks out your conditions.` }),
    el("p", { className: "hl-disclaimer", role: "note" }, [
      el("strong", { textContent: "Not medical advice. " }),
      "This is general information from public health agencies, not a diagnosis or a treatment plan. Talk to your doctor, nurse or pharmacist before changing anything. In an emergency call 911; for a mental health crisis call or text 988 (US).",
    ]),
  ]);
}

function picker() {
  const input = el("input", { type: "search", className: "hl-search", placeholder: "Find a condition (for example: diabetes, asthma, thyroid)", autocomplete: "off", spellcheck: false, value: state.query, ariaLabel: "Find a condition in the list" });
  input.setAttribute("aria-describedby", "hl-search-note");
  const groups = el("div", { className: "hl-groups" });
  const fill = () => {
    const ids = new Set(H.search(input.value));
    groups.replaceChildren(
      ...Object.entries(H.GROUPS).map(([g, label]) => {
        const list = Object.entries(H.CONDITIONS).filter(([id, c]) => c.group === g && ids.has(id));
        if (!list.length) return null;
        return el("fieldset", { className: "hl-group" }, [
          el("legend", { textContent: label }),
          el("div", { className: "hl-chips" }, list.map(([id, c]) => {
            const on = state.ids.includes(id);
            const full = !on && state.ids.length >= H.MAX_CONDITIONS;
            const b = chip(`${c.icon} ${c.name}`, () => {
              state.picking = true;
              save(H.toggle(state.ids, id));
              document.querySelector(`#hl-picker [data-id="${id}"]`)?.focus();
            }, { ariaPressed: String(on), disabled: full, title: full ? `You can follow up to ${H.MAX_CONDITIONS}` : "" });
            b.dataset.id = id;
            return b;
          })),
        ]);
      }).filter(Boolean),
    );
    if (!groups.children.length) groups.append(el("p", { className: "lc-note", textContent: "No condition in the list matches. The list is fixed on purpose, so nothing personal is ever typed in. Try another word." }));
  };
  input.oninput = () => {
    state.query = input.value; // kept only while the page is open
    fill();
  };
  fill();
  return el("section", { className: "hl-picker", id: "hl-picker" }, [
    el("h3", { className: "lc-section", textContent: state.ids.length ? `Your conditions (${state.ids.length} of ${H.MAX_CONDITIONS})` : "Pick one or more conditions" }),
    input,
    el("small", { className: "lc-note", id: "hl-search-note", textContent: "Searching only filters the list below. What you type is not saved or sent." }),
    groups,
    state.ids.length ? el("p", { className: "brief-actions" }, [chip("Done", () => ((state.picking = false), (state.query = ""), render()), { className: "chip on" })]) : null,
  ]);
}

function chosenBar() {
  return el("section", { className: "hl-chosen" }, [
    el("div", { className: "hl-chips" }, [
      ...state.ids.map((id) => {
        const c = H.CONDITIONS[id];
        return el("a", { className: "chip", href: `#h-${id}`, textContent: `${c.icon} ${c.name}`, onclick: (e) => (e.preventDefault(), document.getElementById(`h-${id}`)?.scrollIntoView({ behavior: "smooth", block: "start" })) });
      }),
      chip("✎ Add or remove", () => ((state.picking = true), render())),
    ]),
  ]);
}

function seasonNotes() {
  const list = H.seasonal(state.ids);
  if (!list.length) return null;
  return el("section", { className: "hl-season" }, list.map((s) =>
    el("article", { className: "life-card hl-season-card" }, [
      el("h3", { textContent: `${s.icon} ${s.title}` }),
      el("p", { textContent: s.text }),
      el("p", { className: "lc-note" }, [`Applies to: ${s.who.map((id) => H.CONDITIONS[id].name).join(", ")}. `, ext(s.src, "CDC ↗")]),
    ])));
}

function summary(feeds) {
  if (!state.data) return null;
  const fresh = feeds.reduce((n, [, f]) => n + f.news.filter((x) => isNew(`n:${x.id}`)).length + f.research.filter((x) => isNew(`r:${x.id}`)).length, 0);
  const safety = new Set(feeds.flatMap(([, f]) => f.news.filter((x) => x.kind === "safety").map((x) => x.id))).size;
  return el("div", { className: "hl-summary" }, [
    el("div", { className: "hl-stat" }, [el("b", { textContent: String(state.ids.length) }), el("span", { textContent: state.ids.length === 1 ? "condition followed" : "conditions followed" })]),
    el("div", { className: `hl-stat${safety ? " hl-stat-warn" : ""}` }, [el("b", { textContent: String(safety) }), el("span", { textContent: safety === 1 ? "safety alert or recall" : "safety alerts and recalls" })]),
    el("div", { className: "hl-stat" }, [el("b", { textContent: state.base == null ? "–" : String(fresh) }), el("span", { textContent: state.base == null ? "new since last visit (from next visit)" : "new since your last visit" })]),
  ]);
}

const NEWS_KIND = {
  safety: { icon: "⚠️", label: "Safety alert or recall" },
  research: { icon: "🔬", label: "Research news" },
  news: { icon: "📣", label: "Health news" },
};

function newsList(items) {
  const sources = Object.fromEntries((state.data?.sources ?? []).map((s) => [s.id, s]));
  return el("ul", { className: "hl-list" }, items.map((n) => {
    const k = NEWS_KIND[n.kind] ?? NEWS_KIND.news;
    return el("li", { className: `hl-item hl-${n.kind}` }, [
      el("span", { className: "hl-kind", title: k.label, ariaLabel: k.label, textContent: k.icon }),
      el("div", {}, [
        ext(n.url, n.title),
        isNew(`n:${n.id}`) ? el("span", { className: "life-badge hl-new", textContent: "New" }) : null,
        el("small", { className: "lc-note", textContent: `${sources[n.sid]?.name ?? n.sid}${n.date ? ` · ${day(n.date)}` : ""}` }),
      ]),
    ]);
  }));
}

function conditionCard(id, f) {
  const c = H.CONDITIONS[id];
  const byKind = Object.keys(H.WATCH_KINDS).map((k) => [k, c.watch.filter((w) => w.kind === k)]).filter(([, l]) => l.length);
  const safety = f.news.filter((n) => n.kind === "safety").length;
  const fresh = f.news.filter((n) => isNew(`n:${n.id}`)).length + f.research.filter((r) => isNew(`r:${r.id}`)).length;
  const mpLink = f.about?.url ?? c.medline;
  return el("article", { className: "life-card hl-card", id: `h-${id}` }, [
    el("header", { className: "hl-head" }, [
      el("span", { className: "hl-icon", ariaHidden: "true", textContent: c.icon }),
      el("div", {}, [
        el("h3", { textContent: c.name }),
        el("div", { className: "life-badges" }, [
          safety ? el("span", { className: "life-badge hl-warn", textContent: `⚠️ ${safety} safety ${safety === 1 ? "alert" : "alerts"}` }) : null,
          fresh ? el("span", { className: "life-badge hl-new", textContent: `${fresh} new` }) : null,
          el("span", { className: "life-badge", textContent: H.GROUPS[c.group] }),
        ]),
      ]),
    ]),
    f.about?.text
      ? el("p", { className: "hl-about" }, [f.about.text, " ", ext(mpLink, "More on MedlinePlus ↗")])
      : el("p", { className: "hl-about" }, [ext(mpLink, `Read about ${c.name.toLowerCase()} on MedlinePlus ↗`)]),
    el("h4", { textContent: "What to watch for" }),
    el("div", { className: "hl-watch" }, byKind.map(([k, list]) =>
      el("div", { className: `hl-watch-group hl-watch-${k}` }, [
        el("h5", { textContent: `${H.WATCH_KINDS[k].icon} ${H.WATCH_KINDS[k].label}` }),
        el("ul", {}, list.map((w) => el("li", {}, [w.text, " ", ext(w.src, "Source ↗", "hl-src")]))),
      ]))),
    el("h4", { textContent: "In the news" }),
    f.news.length ? newsList(f.news) : el("p", { className: "lc-note", textContent: "Nothing from the FDA, CDC or WHO about this in the last two months." }),
    el("details", { className: "hl-more", open: f.research.length > 0 && fresh > 0 }, [
      el("summary", { textContent: `🔬 New research (${f.research.length})` }),
      f.research.length
        ? el("ul", { className: "hl-list" }, f.research.map((r) => el("li", { className: "hl-item" }, [
          el("div", {}, [
            ext(r.url, r.title),
            isNew(`r:${r.id}`) ? el("span", { className: "life-badge hl-new", textContent: "New" }) : null,
            el("small", { className: "lc-note", textContent: [r.type, r.journal, day(r.date)].filter(Boolean).join(" · ") }),
          ]),
        ])))
        : el("p", { className: "lc-note", textContent: "No new reviews or trials found in PubMed in the last six months." }),
      el("p", { className: "lc-note", textContent: "Research papers from PubMed, newest first: reviews, guidelines and randomized trials only. One study rarely changes care on its own; ask before changing anything." }),
    ]),
    el("details", { className: "hl-more" }, [
      el("summary", { textContent: `🧪 Studies looking for volunteers (${f.trials.length})` }),
      f.trials.length
        ? el("ul", { className: "hl-list" }, f.trials.map((t) => el("li", { className: "hl-item" }, [
          el("div", {}, [
            ext(t.url, t.title),
            el("small", { className: "lc-note", textContent: [t.phase ?? t.type, t.sites ? `${t.sites} ${t.sites === 1 ? "site" : "sites"}${t.usSites ? ` (${t.usSites} in the US)` : ""}` : null, t.updated ? `updated ${day(t.updated)}` : null].filter(Boolean).join(" · ") }),
          ]),
        ])))
        : el("p", { className: "lc-note", textContent: "No recruiting studies found right now." }),
      el("p", { className: "lc-note", textContent: "Listed on ClinicalTrials.gov. A listing is not an endorsement; talk to your doctor before joining a study." }),
    ]),
  ]);
}

function sourcesSection() {
  const src = state.data?.sources ?? [];
  return el("details", { className: "life-details hl-sources" }, [
    el("summary", { textContent: "Sources and what's not covered" }),
    el("ul", {}, src.map((s) => el("li", {}, [
      ext(s.url, s.name), ` (${s.publisher}). `,
      el("span", { className: s.failures ? "life-warn" : "lc-note", textContent: s.failures ? `Not reached in the last update; showing what we had from ${ago(s.lastSuccess)}.` : `Checked ${ago(s.lastSuccess)}.` }),
    ]))),
    el("p", { className: "lc-note", textContent: "\"What to watch for\" lines are short summaries of the linked MedlinePlus, CDC and 988 Lifeline pages, checked by us; read the source for the full picture." }),
    el("p", { className: "lc-note", textContent: "Not covered: NIH news releases (the NIH site blocks automated reading), your own medicines and doses (we never ask), local clinics and hospitals, insurance and costs, and news not published by these agencies. News is matched to a condition by keywords, so an item can be only loosely related." }),
    state.data?.updated ? el("p", { className: "lc-note", textContent: `Last update ${ago(state.data.updated)}.` }) : null,
  ]);
}

// ------------------------------------------------------------ render

function render() {
  const p = panel();
  if (!p) return;
  const parts = [intro()];
  if (!state.ids.length || state.picking) {
    parts.push(picker());
    if (!state.ids.length) {
      p.replaceChildren(...parts, sourcesSection());
      return;
    }
  } else parts.push(chosenBar());
  if (!state.data) {
    parts.push(el("p", { className: "lc-note", textContent: state.failed ? "Couldn't load the health updates just now. What to watch for is shown below; news will appear when the connection is back." : "Loading health updates…" }));
  }
  const feeds = state.ids.map((id) => [id, H.feedFor(state.data, id)]);
  parts.push(summary(feeds), seasonNotes(), el("div", { className: "life-cards hl-cards" }, feeds.map(([id, f]) => conditionCard(id, f))), sourcesSection());
  p.replaceChildren(...parts.filter(Boolean));
}

async function load() {
  render();
  try {
    const r = await fetch("data/health.json", { cache: "no-cache" });
    state.data = r.ok ? await r.json() : null;
  } catch {
    state.data = null;
  }
  state.failed = !state.data;
  if (state.data) state.base = visitBaseline();
  render();
}

load();
// Another tab changed the locked household, or a backup was restored.
addEventListener("private-data-changed", () => {
  state.ids = H.cleanConditions(store.get(H.CONDITIONS_KEY, []));
  render();
});
