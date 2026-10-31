// The three-minute briefing at the top of the home page: the day's ten biggest
// distinct events (public/data/briefing.json, made by scripts/briefing.mjs),
// each with a photo, a short sourced summary and why it matters, ending with
// "You're caught up". What the reader has already seen stays in localStorage.

import { followRow, renderFollowing, keywords } from "./follow.js";
import { isVeiled, veil } from "./calm.js";
import { feedbackRow } from "./feedback.js";
import { loadEdition, saveEdition, buildEdition, editionPanel, describeEdition, isDefault } from "./edition.js";
import { panelsOf, panelHtml, VISUAL_CSS } from "./visual-lib.js";
import { domainsOf } from "./life-lib.js";

const ICONS = { world: "🌍", business: "📈", tech: "💻", science: "🔭", sport: "⚽", nature: "🌿", culture: "🎭", travel: "✈️", food: "🍜" };
const SEEN_KEY = "briefingSeen";
// Finished the briefing this recently? Then open on the short "caught up" bar.
const COLLAPSE_MS = 6 * 60 * 60 * 1000;

const root = document.getElementById("briefing");

function el(tag, props = {}, children = []) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter((c) => c != null && c !== false));
  return node;
}

function ago(iso) {
  if (!iso) return "";
  const mins = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (mins < 60) return `${Math.max(mins, 1)} min ago`;
  if (mins < 1440) return `${Math.round(mins / 60)} h ago`;
  return `${Math.round(mins / 1440)} d ago`;
}

// A drawn tick, since the ✓ character comes out as a grey emoji on some systems.
function tick(cls) {
  const span = el("span", { className: cls, ariaHidden: "true" });
  span.innerHTML = '<svg viewBox="0 0 24 24" width="60%" height="60%" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
  return span;
}

const clock = (ms) => new Date(ms).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

function loadSeen() {
  try {
    const seen = JSON.parse(localStorage.getItem(SEEN_KEY) || "null");
    return seen && Array.isArray(seen.ids) ? seen : null;
  } catch {
    return null;
  }
}

function saveSeen(items) {
  try {
    const old = loadSeen();
    // Keep a couple of days of ids so a story read this morning still counts as seen tonight.
    const ids = [...new Set([...items.flatMap((i) => [i.id, ...(i.storyIds ?? [])]), ...(old?.ids ?? [])])].slice(0, 400);
    localStorage.setItem(SEEN_KEY, JSON.stringify({ at: Date.now(), ids }));
  } catch {}
}

const isSeen = (item, seen) => Boolean(seen && [item.id, ...(item.storyIds ?? [])].some((id) => seen.ids.includes(id)));

function sourceLinks(item) {
  const shown = item.sources.slice(0, 3);
  const extra = item.sourceCount - shown.length;
  return el("p", { className: "brief-sources" }, [
    el("span", { className: "brief-label", textContent: item.sourceCount > 1 ? `Reported by ${item.sourceCount} outlets` : "Source" }),
    ...shown.flatMap((s, i) => [i ? ", " : " ", el("a", { href: s.link, target: "_blank", rel: "noopener", textContent: s.source, title: s.title })]),
    extra > 0 ? ` and ${extra} more` : null,
  ]);
}

const link = (href, text, cls) => el("a", { href, target: "_blank", rel: "noopener", textContent: text, ...(cls && { className: cls }) });

// Numbers in a headline ("14", "$500bn", "6.8"), for spotting outlets that report different figures.
const figures = (title) => title.match(/[$£€]?\d[\d,.]*\s?(?:bn|m|k|%|billion|million)?/gi)?.map((f) => f.trim().replace(/[.,]$/, "")) ?? [];

// One event, several outlets: each headline with the words only that outlet uses
// highlighted, and a careful note when they report different figures.
export function compareHeadlines(sources) {
  const words = sources.map((s) => new Set(keywords(s.title)));
  const count = new Map();
  for (const set of words) for (const w of set) count.set(w, (count.get(w) ?? 0) + 1);
  const rows = sources.map((s, i) => ({
    ...s,
    parts: s.title.split(/(\s+)/).map((tok) => {
      const k = keywords(tok)[0];
      return { tok, unique: Boolean(k && words[i].has(k) && count.get(k) === 1) };
    }),
    figures: figures(s.title),
  }));
  const withFigures = rows.filter((r) => r.figures.length);
  const differ = withFigures.length >= 2 && new Set(withFigures.map((r) => r.figures.join("/"))).size > 1;
  return { rows, figures: differ ? withFigures.map((r) => ({ source: r.source, figures: r.figures })) : [] };
}

function compareSection(item) {
  if ((item.sources?.length ?? 0) < 2) return null;
  const { rows, figures } = compareHeadlines(item.sources);
  return el("section", {}, [
    el("h4", { textContent: `Compare ${rows.length} headlines` }),
    el(
      "ul",
      { className: "brief-compare" },
      rows.map((r) =>
        el("li", {}, [
          el("b", { textContent: `${r.source}: ` }),
          el("a", { href: r.link, target: "_blank", rel: "noopener" }, r.parts.map((p) => (p.unique ? el("mark", { textContent: p.tok }) : p.tok))),
        ]),
      ),
    ),
    figures.length
      ? el("p", { className: "brief-muted" }, [`Figures differ: ${figures.map((f) => `${f.source} says ${f.figures.join(", ")}`).join("; ")}. Reports may have been written at different times; check each source.`])
      : null,
    el("p", { className: "brief-muted", textContent: "Highlighted words appear in only that outlet's headline. Different wording is not necessarily disagreement." }),
  ]);
}

// "Understand this story": what each outlet reports, background, and what isn't settled yet.
function understand(item) {
  const sections = [compareSection(item)].filter(Boolean);
  // Headlines are already in the comparison above, so only outlets with a description add anything here.
  const added = (item.reports ?? []).filter((r) => r.text || (item.sources?.length ?? 0) < 2);
  if (added.length) {
    sections.push(
      el("section", {}, [
        el("h4", { textContent: "What the other outlets add" }),
        el("ul", {}, added.map((r) => el("li", {}, [el("b", { textContent: `${r.source}: ` }), r.text ?? "", r.text ? " " : "", link(r.link, r.text ? "↗" : `${r.title} ↗`, "brief-attr")]))),
      ]),
    );
  }
  if (item.background) {
    sections.push(
      el("section", {}, [
        el("h4", { textContent: "Background" }),
        el("p", {}, [item.background.text, " ", link(item.background.link, `Wikipedia: ${item.background.topic} ↗`, "brief-attr")]),
      ]),
    );
  }
  sections.push(
    el("section", {}, [
      el("h4", { textContent: "What remains uncertain" }),
      item.uncertain?.length
        ? el("ul", {}, item.uncertain.map((u) => el("li", {}, [u.text, " ", link(u.link, `(${u.source})`, "brief-attr")])))
        : el("p", { className: "brief-muted", textContent: "None of the outlets flag open questions yet. Early reports often change, so check the sources for the latest." }),
    ]),
  );
  return el("details", { className: "brief-more" }, [el("summary", { textContent: "Understand this story" }), ...sections]);
}

// "Explain visually": a timeline, annotated map, numbers or who's-involved diagram,
// drawn from the event's sourced facts (item.visual), one tab each.
let world = null;
const loadWorld = () => (world ??= fetch("map/world.json").then((r) => r.json()).catch(() => null));

function explainVisually(item) {
  const panels = panelsOf(item.visual);
  if (!panels.length) return [null, null];
  if (!document.getElementById("vx-css")) document.head.append(el("style", { id: "vx-css", textContent: VISUAL_CSS }));
  const box = el("div", { className: "vx", id: `vx-${item.id}`, hidden: true });
  const body = el("div", { role: "tabpanel" });
  const show = async (key, tabs) => {
    for (const t of tabs) t.ariaSelected = String(t.dataset.key === key);
    body.innerHTML = panelHtml(key, item, { world: key === "map" ? await loadWorld() : null }) || '<p class="vx-foot">The map could not load.</p>';
  };
  const tabs = panels.map(([key, label]) => {
    const t = el("button", { type: "button", role: "tab", textContent: label });
    t.dataset.key = key;
    t.onclick = () => show(key, tabs);
    return t;
  });
  box.append(el("div", { className: "vx-tabs", role: "tablist", ariaLabel: "Explain visually" }, tabs), body);
  const btn = el("button", { type: "button", className: "follow-chip brief-vx", ariaExpanded: "false", textContent: "◧ Explain visually" });
  btn.setAttribute("aria-controls", box.id);
  btn.onclick = () => {
    box.hidden = !box.hidden;
    btn.ariaExpanded = String(!box.hidden);
    btn.setAttribute("aria-pressed", String(!box.hidden));
    if (!box.hidden && !body.childNodes.length) show(panels[0][0], tabs);
  };
  return [btn, box];
}

// Share a visual explainer: /e/<id> on the live site is a page with the photo,
// context, why it matters, date and sources, and a preview card for chat apps.
async function share(item, btn) {
  const url = `${location.origin}/e/${item.id}`;
  const text = item.why ? `${item.title}. Why it matters: ${item.why}` : item.title;
  try {
    if (navigator.share) {
      await navigator.share({ title: item.title, text, url });
      return;
    }
    await navigator.clipboard.writeText(url);
    btn.textContent = "✓ Link copied";
  } catch {
    btn.textContent = "Copy failed";
  }
  setTimeout(() => (btn.textContent = "↗ Share"), 2000);
}

// "Conversation starter": one sourced fact and one open question, to copy into a
// group chat or ask the news chat about.
function starterBox(item) {
  const s = item.starter;
  if (!s?.question) return null;
  const copy = el("button", { type: "button", className: "follow-chip", textContent: "⧉ Copy" });
  copy.onclick = async () => {
    const text = [s.fact && `${s.fact.text} (${s.fact.source})`, s.question, `${location.origin}/e/${item.id}`].filter(Boolean).join("\n\n");
    try {
      await navigator.clipboard.writeText(text);
      copy.textContent = "✓ Copied";
    } catch {
      copy.textContent = "Copy failed";
    }
    setTimeout(() => (copy.textContent = "⧉ Copy"), 2000);
  };
  const ask = el("button", { type: "button", className: "follow-chip", textContent: "💬 Ask the chat" });
  ask.onclick = () => dispatchEvent(new CustomEvent("chat-ask", { detail: { id: item.id, title: item.title } }));
  return el("aside", { className: "brief-starter", ariaLabel: "Conversation starter" }, [
    el("p", { className: "brief-label", textContent: "💬 Conversation starter" }),
    s.fact ? el("p", { className: "brief-starter-fact" }, [el("b", { textContent: "Fact: " }), s.fact.text, " ", link(s.fact.link, `(${s.fact.source})`, "brief-attr")]) : null,
    el("p", { className: "brief-starter-q" }, [el("b", { textContent: "Ask: " }), s.question]),
    el("p", { className: "brief-starter-actions" }, [copy, ask]),
  ]);
}

function card(item, i, seen) {
  const img = el("img", { src: item.image, alt: "", loading: i < 2 ? "eager" : "lazy", decoding: "async" });
  img.referrerPolicy = "no-referrer";
  img.addEventListener("load", () => img.classList.add("loaded"), { once: true });
  img.addEventListener("error", () => img.closest(".brief-photo")?.classList.add("no-photo"), { once: true });
  const photo = el("a", { className: "brief-photo", href: item.sources[0]?.link ?? "#", target: "_blank", rel: "noopener", tabIndex: -1, ariaHidden: "true" }, [
    img,
    item.sources[0] && el("span", { className: "photo-src", textContent: `📷 ${item.sources[0].source}` }),
  ]);
  if (item.color) photo.style.backgroundColor = item.color;
  if (isVeiled(item)) {
    photo.classList.add("veiled");
    photo.append(veil(item, () => photo.classList.remove("veiled")));
  }

  const lead = item.sources[0];
  const fresh = seen && !isSeen(item, seen);
  const [vxButton, vxBox] = explainVisually(item);
  return el("article", { className: "brief-card", id: `b-${item.id}` }, [
    photo,
    el("div", { className: "brief-body" }, [
      el("p", { className: "brief-kicker" }, [
        el("span", { className: "brief-num", textContent: String(i + 1) }),
        el("span", { className: "brief-cat", textContent: `${ICONS[item.category] ?? ""} ${item.category}` }),
        `${item.place ? ` · ${item.place}` : ""} · ${ago(item.latest)}`,
        fresh ? el("span", { className: "brief-new", textContent: "NEW" }) : null,
      ]),
      el("h3", {}, [el("a", { href: lead?.link ?? "#", target: "_blank", rel: "noopener", textContent: item.title })]),
      item.revised
        ? el("p", { className: "brief-revised", textContent: `Headline updated by ${lead?.source ?? "the publisher"} ${ago(item.revised.at)}. It was: “${item.revised.was}”` })
        : null,
      item.summary
        ? el("p", { className: "brief-summary" }, [
            item.summary,
            " ",
            el("a", { className: "brief-attr", href: item.summarySource.link, target: "_blank", rel: "noopener", textContent: `(${item.summarySource.source})` }),
          ])
        : null,
      el("p", { className: "brief-why" }, [el("span", { className: "brief-label", textContent: "Why it matters" }), " ", item.why]),
      sourceLinks(item),
      starterBox(item),
      followRow(item),
      (() => {
        const btn = el("button", { type: "button", className: "follow-chip brief-share", textContent: "↗ Share" });
        btn.onclick = () => share(item, btn);
        return btn;
      })(),
      // Fuel, energy, prices or rates story? Link to what it may mean at home.
      domainsOf(item).length ? el("a", { className: "follow-chip brief-life", href: `life.html#n-${item.id}`, textContent: "🏠 What does this mean for me?" }) : null,
      vxButton,
      vxBox,
      understand(item),
    ]),
  ]);
}

// Reading time in whole minutes, the same way the build counts it.
function readingMinutes(items) {
  const words = items.reduce((n, i) => n + `${i.title} ${i.summary} ${i.why}`.split(/\s+/).length, 0);
  return Math.max(1, Math.round(words / 230 + (items.length * 4) / 60));
}

function render(data, { collapsed, editing = false }) {
  const seen = loadSeen();
  const prefs = loadEdition();
  const items = buildEdition(data, prefs);
  const minutes = readingMinutes(items);
  const unseen = seen ? items.filter((i) => !isSeen(i, seen)).length : items.length;
  const date = new Date(data.updated).toLocaleDateString([], { weekday: "long", month: "long", day: "numeric" });
  const WORDS = { 1: "one", 3: "three", 5: "five", 10: "ten" };

  const progress = el("div", { className: "brief-progress", ariaHidden: "true" }, items.map(() => el("span")));
  const panel = editionPanel(data, prefs, (next) => {
    saveEdition(next);
    render(data, { collapsed: false, editing: true });
  });
  panel.hidden = !editing;
  const personalise = el("button", { type: "button", className: "follow-chip", ariaExpanded: String(editing), textContent: isDefault(prefs) ? "⚙ Make it mine" : "⚙ Edit my edition" });
  personalise.onclick = () => {
    panel.hidden = !panel.hidden;
    personalise.ariaExpanded = String(!panel.hidden);
  };
  const head = el("header", { className: "brief-head" }, [
    el("div", {}, [
      el("p", { className: "brief-eyebrow", textContent: date }),
      el("h2", { id: "briefTitle", textContent: `Your ${WORDS[prefs.minutes] ?? prefs.minutes}-minute briefing` }),
      el("p", { className: "brief-meta" }, [
        `${items.length} events · about ${minutes} min · updated ${ago(data.updated)}`,
        describeEdition(prefs) ? el("span", { className: "brief-edition", textContent: ` · ${describeEdition(prefs)}` }) : null,
        " ",
        personalise,
      ]),
    ]),
    progress,
  ]);

  const list = el("div", { className: "brief-list" }, items.map((it, i) => card(it, i, seen)));
  const done = el("div", { className: "brief-done", id: "briefDone" }, [
    tick("brief-check"),
    el("h3", { textContent: "You're caught up." }),
    el("p", { textContent: `${isDefault(prefs) ? "Those are the ten biggest stories right now." : `That's your edition: the day's top stories plus the sections and countries you chose.`} The briefing refreshes about every 30 minutes.` }),
    el("p", { className: "brief-actions" }, [
      el("a", { className: "chip on", href: "#hero", textContent: "See every picture ↓" }),
      el("a", { className: "chip", href: "today.html", textContent: "▶ Today in 10 photos" }),
    ]),
    feedbackRow(),
  ]);

  const bar = el("button", { type: "button", className: "brief-bar", ariaExpanded: "false", ariaControls: "briefBody" }, [
    tick("brief-check small"),
    el("span", {}, [
      ...(!seen
        ? [el("b", { textContent: "Your three-minute briefing" }), el("span", { textContent: ` · ${items.length} events, about ${minutes} min` })]
        : unseen
          ? [el("b", { textContent: `${unseen} new ${unseen === 1 ? "event" : "events"} since ${clock(seen.at)}` }), el("span", { textContent: " · open your briefing" })]
          : [el("b", { textContent: "You're caught up" }), el("span", { textContent: ` · read at ${clock(seen.at)} · read again` })]),
    ]),
    el("span", { className: "brief-thumbs", ariaHidden: "true" }, items.slice(0, 5).map((it) => el("img", { src: it.image, alt: "", loading: "lazy" }))),
  ]);

  const body = el("div", { id: "briefBody" }, [head, panel, list, done]);
  body.hidden = collapsed;
  bar.hidden = !collapsed;
  bar.onclick = () => {
    bar.hidden = true;
    body.hidden = false;
    root.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  root.replaceChildren(bar, body);
  root.hidden = false;

  // Fill the progress ticks as cards scroll past, and remember the briefing once it's finished.
  const cards = [...list.children];
  const ticks = [...progress.children];
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      if (e.target === done) {
        saveSeen(items);
        ticks.forEach((t) => t.classList.add("on"));
      } else {
        const n = cards.indexOf(e.target);
        ticks.slice(0, n + 1).forEach((t) => t.classList.add("on"));
      }
    }
  }, { threshold: 0.6 });
  cards.forEach((c) => io.observe(c));
  io.observe(done);
}

async function load() {
  try {
    const res = await fetch("data/briefing.json", { cache: "no-cache" });
    if (!res.ok) return;
    const data = await res.json();
    if (!data.items?.length) return;
    const params = new URLSearchParams(location.search);
    const seen = loadSeen();
    const allSeen = seen && buildEdition(data, loadEdition()).every((i) => isSeen(i, seen));
    // A shared photo, a chosen section, or a briefing already read: go straight to the pictures.
    // A shared explainer link (#b-<id>) opens the briefing on that card.
    const target = location.hash.startsWith("#b-") ? location.hash.slice(1) : null;
    const collapsed = !target && (params.has("s") || params.has("c") || Boolean(seen && Date.now() - seen.at < COLLAPSE_MS && allSeen));
    render(data, { collapsed });
    const card = target && document.getElementById(target);
    if (card) {
      card.querySelector(".brief-more")?.setAttribute("open", "");
      card.scrollIntoView({ block: "start" });
    }
  } catch {
    // No briefing yet; the picture wall still works on its own.
  }
}

if (root) load();
const following = document.getElementById("following");
if (following) {
  renderFollowing(following);
  addEventListener("follows-changed", () => renderFollowing(following));
}
