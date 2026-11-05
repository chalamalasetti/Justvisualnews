// Family Intelligence Feed (the "Family feed" tab of life.html). Reads the
// public data/family.json, matches it in this browser against the watch list
// the reader built from six cards, and shows Briefing, Timeline, Watch list and
// Coverage. All rules and wording live in family-lib.js.

import * as F from "./family-lib.js";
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
const ago = (iso) => {
  if (!iso) return "never";
  const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (m < 2) return "just now";
  if (m < 60) return `${m} min ago`;
  if (m < 48 * 60) return `${Math.round(m / 60)} h ago`;
  return new Date(iso).toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" });
};

const state = { data: null, failed: false, watch: F.loadWatch(), view: "briefing", hidden: store.get(F.HIDDEN_KEY, {}), saved: store.get(F.SAVED_KEY, {}), base: null, result: null };
const panel = () => $("panel-family");

// "Since your last visit": a visit is a 30-minute window.
function visitBaseline(insights) {
  const now = Date.now();
  const s = store.get(F.SEEN_KEY, null);
  if (!s?.at) {
    store.set(F.SEEN_KEY, { at: new Date(now).toISOString(), map: F.markSeen({}, insights), base: null });
    return null;
  }
  if (now - Date.parse(s.at) > 30 * 60 * 1000) {
    store.set(F.SEEN_KEY, { at: new Date(now).toISOString(), map: F.markSeen(s.map, insights), base: s.map });
    return s.map;
  }
  store.set(F.SEEN_KEY, { ...s, map: F.markSeen(s.map, insights) });
  return s.base;
}

function saveWatch(next) {
  state.watch = next;
  F.saveWatch(next);
  render();
}

// ------------------------------------------------------------ insight card

function badge(text, cls, title) {
  return el("span", { className: `life-badge ${cls}`, textContent: text, title: title ?? "" });
}

function card(ins) {
  const d = F.DESTINATIONS[ins.destination];
  const changed = ins.changes?.length ? ins.changes.filter((c) => !c.field.startsWith("geo.")).slice(0, 3) : [];
  const parts = el("dl", { className: "fam-parts" }, [
    el("dt", { textContent: "Published fact" }),
    el("dd", {}, [ins.fact.text, " ", ins.fact.url ? el("a", { href: ins.fact.url, target: "_blank", rel: "noopener", textContent: "Source ↗" }) : null]),
    el("dt", { textContent: "Household match" }),
    el("dd", { textContent: ins.match.text }),
    el("dt", { textContent: "Interpretation" }),
    el("dd", {}, [ins.interpretation.text, " ", el("em", { textContent: ins.interpretation.uncertainty })]),
    el("dt", { textContent: "Next step" }),
    el("dd", {}, [ins.next.url ? el("a", { href: ins.next.url, target: "_blank", rel: "noopener", textContent: ins.next.text }) : ins.next.text]),
  ]);
  const src = state.data?.sources?.find((s) => s.id === ins.sid);
  const ev = state.data?.events?.[ins.sid]?.find((e) => e.key === ins.eventKey);
  const drawer = el("details", { className: "fam-evidence" }, [
    el("summary", { textContent: "Evidence and history" }),
    el("ul", {}, [
      el("li", { textContent: `Source: ${src?.publisher ?? ins.sid}${src ? ` (${src.attribution})` : ""}` }),
      ev?.published ? el("li", { textContent: `Published: ${F.dayLabel(ev.published)}` }) : null,
      el("li", { textContent: `When: ${F.when(ev ?? { start: ins.window.start, end: ins.window.end, dateKind: ins.window.dateKind })}` }),
      el("li", { textContent: `First seen ${ago(ev?.firstSeen)}; last confirmed ${ago(ev?.lastSeen)}; version ${ins.eventVersion}.` }),
      el("li", { textContent: `Evidence quality: ${ins.evidenceQuality}. ${F.APPLY[ins.applicability]}.` }),
      ins.missing.length ? el("li", { textContent: `Would sharpen this: ${ins.missing.map((m) => F.FIELDS[m]?.label.toLowerCase() ?? m).join(", ")}.` }) : null,
      ...changed.map((c) => el("li", { textContent: `Changed ${c.field.replace("facts.", "")}: was ${fmtVal(c.before)}, now ${fmtVal(c.after)}.` })),
      ev?.excerpt ? el("li", { className: "fam-excerpt", textContent: `Excerpt: ${ev.excerpt}` }) : null,
      ins.fact.url ? el("li", {}, [el("a", { href: ins.fact.url, target: "_blank", rel: "noopener", textContent: "Original notice ↗" })]) : null,
    ]),
  ]);
  const feedback = el("select", { className: "fam-feedback", ariaLabel: "Report a problem with this update" }, [
    el("option", { value: "", textContent: "Not right?" }),
    ...Object.entries(F.FEEDBACK_REASONS).map(([v, t]) => el("option", { value: v, textContent: t })),
  ]);
  feedback.onchange = () => {
    if (!feedback.value) return;
    fetch("api/feedback", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(F.feedbackBody(ins, feedback.value)) }).catch(() => {});
    feedback.replaceWith(el("span", { className: "lc-note", textContent: "Thanks. Your watch list is unchanged; edit it in Watch list if something about you is wrong." }));
  };
  const saved = !!state.saved[ins.eventKey];
  const actions = el("p", { className: "brief-actions" }, [
    chip(saved ? "★ Saved" : "☆ Save", () => {
      state.saved = { ...state.saved };
      if (saved) delete state.saved[ins.eventKey];
      else state.saved[ins.eventKey] = new Date().toISOString();
      store.set(F.SAVED_KEY, state.saved);
      render();
    }, { ariaPressed: String(saved) }),
    chip("Hide", () => {
      state.hidden = F.dismiss(state.hidden, ins);
      store.set(F.HIDDEN_KEY, state.hidden);
      render();
    }),
    ins.window.dateKind !== "ambiguous" && ins.window.start && Date.parse(ins.window.end ?? ins.window.start) > Date.now() ? chip("📅 Add to calendar", () => download(F.toIcs([{ ...ins, status: "confirmed" }]), "family-update.ics", "text/calendar")) : null,
    chip("Share", () => share(F.publicShare(ins))),
    feedback,
  ]);
  return el("article", { className: `life-card fam-card fam-${ins.destination}${ins.state === "withdrawn" ? " fam-withdrawn" : ""}`, id: `f-${ins.vid}` }, [
    el("div", { className: "life-badges" }, [
      badge(`${d.icon} ${d.label}`, `fam-dest fam-dest-${ins.destination}`, d.means),
      badge(F.APPLY[ins.applicability], `apply-${ins.applicability}`),
      ins.evidenceQuality === "limited" ? badge("Evidence: limited", "stale") : badge("Evidence: official source", ""),
      ins.state === "withdrawn" ? badge("Correction: withdrawn by the source", "stale") : null,
      ins.state === "revalidate" ? badge("No longer listed; not confirmed canceled", "stale") : null,
      ins.eventVersion > 1 ? badge(`Updated (version ${ins.eventVersion})`, "") : null,
    ]),
    parts,
    drawer,
    actions,
  ]);
}
const fmtVal = (v) => (v == null ? "not given" : typeof v === "string" && /^\d{4}-\d{2}-\d{2}T/.test(v) ? F.when({ start: v, dateKind: "exact" }) : Array.isArray(v) ? v.join(", ") : String(v));

function download(text, name, type) {
  const a = el("a", { href: URL.createObjectURL(new Blob([text], { type })), download: name });
  document.body.append(a);
  a.click();
  a.remove();
}
async function share(s) {
  try {
    if (navigator.share) return await navigator.share(s);
    await navigator.clipboard.writeText(`${s.text} ${s.url}`);
    toast("Copied. Only the public fact and its source were copied, nothing about your household.");
  } catch {}
}
function toast(text) {
  const t = el("p", { className: "fam-toast", role: "status", textContent: text });
  panel().prepend(t);
  setTimeout(() => t.remove(), 4000);
}

// ------------------------------------------------------------ views

function head() {
  const views = [
    ["briefing", "📰 Briefing"],
    ["timeline", "🗓 Timeline"],
    ["watch", "🧭 Watch list"],
    ["coverage", "📡 Coverage"],
  ];
  return el("div", { className: "life-head" }, [
    el("p", { className: "lc-h", textContent: "Family Intelligence Feed · New York City in full, the rest of the US by state, plus the UK and Canada" }),
    el("h2", { textContent: "What changed outside, what it means for you, and what deserves attention" }),
    el("p", { className: "lc-note", textContent: "Official public sources only. Your watch list stays on this device; matching happens here and nothing about your household is sent anywhere." }),
    el("nav", { className: "fam-views", ariaLabel: "Family feed views" }, views.map(([v, t]) => chip(t, () => ((state.view = v), render()), { ariaPressed: String(state.view === v) }))),
  ]);
}

function banner(cov) {
  if (!cov.partial) return null;
  return el("p", { className: "life-since life-warn", role: "status" }, [
    `⚠ Partial coverage: ${cov.problems.map((s) => `${s.name} (${F.STATUS_TEXT[s.st].toLowerCase()}, last success ${ago(s.health?.lastSuccess)})`).join("; ")}. `,
    "Missing data is not the same as no change.",
  ]);
}

function briefing(res) {
  const cov = res.coverage;
  if (cov.edition.kind === "unsupported") {
    return el("section", { className: "life-story-text" }, [
      el("h3", { textContent: cov.edition.label }),
      el("p", { textContent: F.narrative(res).paragraphs[0].text }),
      el("p", {}, ["Meanwhile, the ", el("a", { href: "./", textContent: "home page" }), " has world news in pictures, and the ", el("a", { href: "calendar.html", textContent: "Calendar" }), " has holidays for your country."]),
      fieldEditor("country"),
    ]);
  }
  const narr = F.acceptNarrative(F.narrative(res), { result: res, data: state.data, watch: state.watch, now: Date.now() });
  const list = cov.edition.kind === "general" ? res.general : res.top;
  const upcoming = F.timeline(res).filter((t) => Date.parse(t.window.start) - Date.now() < 7 * 864e5 && Date.parse(t.window.start) > Date.now()).slice(0, 4);
  const discover = res.insights.filter((i) => i.destination === "discover" && !list.includes(i)).slice(0, 3);
  return el("div", {}, [
    banner(cov),
    res.since.length ? el("p", { className: "life-since" }, [`🆕 ${res.since.length} new or changed since your last visit: `, res.since.slice(0, 3).map((i) => i.fact.text.split(/[.(]/)[0]).join("; "), res.since.length > 3 ? "…" : ""]) : null,
    el("section", { className: "life-story-text fam-narrative", ariaLabel: "Your briefing" }, [
      el("p", { className: "lc-h", textContent: `${cov.edition.label} · updated ${ago(state.data?.updated)}` }),
      ...narr.paragraphs.map((p) => el("p", { textContent: p.text })),
      narr.steps.length ? el("div", { className: "life-steps" }, [el("strong", { textContent: "Next steps" }), el("ul", {}, narr.steps.map((s) => el("li", {}, [s.url ? el("a", { href: s.url, target: "_blank", rel: "noopener", textContent: s.text }) : s.text])))]) : null,
      el("p", { className: "lc-note", textContent: `Written from fixed templates from verified facts (no AI). Evidence up to ${ago(state.data?.updated)}.` }),
    ]),
    cov.edition.kind === "general" || cov.edition.kind === "national"
      ? el("div", { className: "life-q" }, [
          el("p", { textContent: "Start with your ZIP code to see what applies where you live. No ZIP? Pick your state or country in the watch list." }),
          cov.edition.kind === "general" ? fieldEditor("zip") : fieldEditor("state"),
          chip("Open the watch list", () => ((state.view = "watch"), render())),
        ])
      : null,
    res.questions.length && ["personal", "state", "national", "country"].includes(cov.edition.kind) ? questions(res.questions) : null,
    el("div", { className: "life-cards" }, list.map(card)),
    upcoming.length ? el("h3", { className: "lc-h fam-sub", textContent: "Upcoming this week" }) : null,
    upcoming.length ? el("ul", { className: "fam-upcoming" }, upcoming.map((t) => el("li", {}, [el("strong", { textContent: F.dayLabel(t.window.start) }), " ", t.fact.text]))) : null,
    discover.length ? el("h3", { className: "lc-h fam-sub", textContent: "Worth discovering" }) : null,
    discover.length ? el("div", { className: "life-cards" }, discover.map(card)) : null,
  ]);
}

function questions(qs) {
  return el("div", { className: "life-q" }, [
    el("p", { textContent: "One answer would sharpen these updates:" }),
    ...qs.slice(0, 1).map((k) => fieldEditor(k)),
  ]);
}

function timelineView(res) {
  const items = F.timeline(res);
  if (!items.length) return el("p", { className: "lc-note", textContent: res.coverage.edition.kind === "personal" ? "Nothing dated is coming up for your watch list." : "Add your places and services in the watch list to build your timeline." });
  const byDay = new Map();
  for (const t of items) {
    const d = F.dayLabel(t.window.start);
    if (!byDay.has(d)) byDay.set(d, []);
    byDay.get(d).push(t);
  }
  return el("div", {}, [
    banner(res.coverage),
    el("p", { className: "brief-actions" }, [chip("📅 Download all as a calendar (.ics)", () => download(F.toIcs(items), "family-timeline.ics", "text/calendar"))]),
    el("p", { className: "lc-note", textContent: "Times are New York time. Items whose dates the source gives only in words (like a market's season) are left out of the calendar." }),
    ...[...byDay].map(([d, ts]) =>
      el("section", { className: "fam-day" }, [
        el("h3", { className: "lc-h", textContent: d }),
        el("ul", { className: "fam-tl" }, ts.map((t) =>
          el("li", { className: `fam-tl-item fam-${t.destination}${t.status === "canceled" ? " fam-withdrawn" : ""}` }, [
            el("span", { className: "life-badge", textContent: `${F.DESTINATIONS[t.destination].icon} ${F.DESTINATIONS[t.destination].label}` }),
            " ",
            el("span", { textContent: t.fact.text }),
            el("br"),
            el("small", { className: "lc-note", textContent: `${t.statusText}${t.moved ? ` · Moved: was ${fmtVal(t.moved.from)}` : ""} · ${t.match.text}` }),
          ]),
        )),
      ]),
    ),
  ]);
}

// Five digits only; checked on this device against fixed tables.
function zipEditor(key, f, cur) {
  const msg = el("p", { className: "lc-note", role: "status" });
  const input = el("input", { type: "text", inputMode: "numeric", autocomplete: "off", pattern: "[0-9]{5}", maxLength: 5, placeholder: "e.g. 11375", className: "fam-zip", value: cur === "unknown" ? "" : cur, ariaLabel: f.label });
  const use = () => {
    const z = input.value.trim();
    if (!/^\d{5}$/.test(z)) return (msg.textContent = "Enter the five digits of a US ZIP code.");
    if (!F.placeFromZip(z)) return (msg.textContent = "We don't recognize that ZIP code. Pick your state or country instead.");
    saveWatch(F.setField(state.watch, key, z));
  };
  input.addEventListener("keydown", (e) => e.key === "Enter" && use());
  const p = cur !== "unknown" ? F.placeFromZip(cur) : null;
  return el("div", { className: "life-field", role: "group", ariaLabel: f.label }, [
    el("p", { className: "lc-h", textContent: f.label }),
    el("form", { className: "brief-actions fam-zip-row", onsubmit: (e) => (e.preventDefault(), use()) }, [input, el("button", { type: "submit", className: "chip", textContent: "Use this ZIP" }), cur !== "unknown" ? chip("Clear", () => saveWatch(F.setField(state.watch, key, null))) : null]),
    p ? el("p", { className: "lc-note", textContent: `We place ${cur} in ${p.borough ? `${F.BOROUGHS[p.borough].name}, New York City` : F.STATES[p.state]}${p.city === "unknown" ? " (this ZIP crosses the city line: tell us below if you're in New York City)" : ""}.` }) : null,
    msg,
    f.help ? el("p", { className: "lc-note", textContent: f.help.text }) : null,
  ]);
}

// Route codes (B62, M15+, QM2): checked against a fixed pattern on this device.
function codesEditor(key, f, cur) {
  const have = [cur].flat().filter((c) => c !== "unknown");
  const msg = el("p", { className: "lc-note", role: "status" });
  const input = el("input", { type: "text", autocomplete: "off", autocapitalize: "characters", maxLength: 8, placeholder: f.placeholder ?? "", className: "fam-zip", ariaLabel: f.label });
  const add = () => {
    const c = f.normalize(input.value);
    if (!c) return (msg.textContent = "That isn't a route code. Use the letters and number on the bus, like B62 or M15+.");
    if (have.length >= f.max) return (msg.textContent = `Up to ${f.max} routes.`);
    saveWatch(F.setField(state.watch, key, [...new Set([...have, c])]));
  };
  return el("div", { className: "life-field", role: "group", ariaLabel: f.label }, [
    el("p", { className: "lc-h", textContent: f.label }),
    el("form", { className: "brief-actions fam-zip-row", onsubmit: (e) => (e.preventDefault(), add()) }, [input, el("button", { type: "submit", className: "chip", textContent: "Add route" })]),
    have.length ? el("p", { className: "brief-actions" }, have.map((c) => chip(`${c} ✕`, () => saveWatch(F.setField(state.watch, key, have.filter((x) => x !== c))), { ariaLabel: `Remove ${c}` }))) : null,
    msg,
    f.help ? el("p", { className: "lc-note", textContent: f.help.text }) : null,
  ]);
}

function selectEditor(key, f, cur) {
  const sel = el("select", { className: "fam-select", ariaLabel: f.label, onchange: () => saveWatch(F.setField(state.watch, key, sel.value || null)) }, [
    el("option", { value: "", textContent: "Choose…" }),
    ...F.optionsOf(key, state.watch).map((o) => el("option", { value: o.value, textContent: o.label, selected: o.value === cur })),
  ]);
  const derived = state.watch.fields[key]?.provenance === "derived";
  return el("div", { className: "life-field", role: "group", ariaLabel: f.label }, [el("p", { className: "lc-h", textContent: f.label }), el("p", { className: "brief-actions" }, [sel]), derived ? el("p", { className: "lc-note", textContent: "Worked out from your other answers; change it if it's wrong." }) : null]);
}

function fieldEditor(key) {
  const f = F.FIELDS[key];
  if (f.when && !f.when(state.watch)) return null;
  const cur = F.value(state.watch, key);
  if (f.input === "zip") return zipEditor(key, f, cur);
  if (f.input === "select") return selectEditor(key, f, cur);
  if (f.input === "codes") return codesEditor(key, f, cur);
  const conf = state.watch.fields[key]?.confirmedAt;
  return el("div", { className: "life-field", role: "group", ariaLabel: f.label }, [
    el("p", { className: "lc-h", textContent: f.label }),
    el("p", { className: "brief-actions" }, F.optionsOf(key, state.watch).map((o) => {
      const on = f.multi ? [cur].flat().includes(o.value) : cur === o.value;
      return chip(o.label, () => {
        const next = f.multi ? (on ? [cur].flat().filter((x) => x !== o.value) : [...[cur].flat().filter((x) => x !== "unknown"), o.value]) : on ? null : o.value;
        saveWatch(F.setField(state.watch, key, next));
      }, { ariaPressed: String(on) });
    })),
    f.help ? el("p", { className: "lc-note" }, [el("a", { href: f.help.url, target: "_blank", rel: "noopener", textContent: f.help.text })]) : null,
    conf ? el("p", { className: "lc-note", textContent: state.watch.fields[key]?.provenance === "derived" ? "Worked out from your ZIP code; tap another choice if it's wrong." : `Confirmed by you ${ago(conf)}.` }) : null,
  ]);
}

function watchView() {
  const w = state.watch;
  return el("div", {}, [
    el("p", { className: "lc-note", textContent: "Every card is optional. Choices only: no names, birthdays, street addresses, account numbers or free text. A ZIP code (five digits) and bus route codes stay on this device; the ZIP only places you in a state or borough. Tap a choice again to clear it. Hiding an update never changes these answers; only you can." }),
    el("div", { className: "life-cards" }, Object.entries(F.CARDS).map(([id, c]) => {
      const keys = Object.keys(F.FIELDS).filter((k) => F.FIELDS[k].card === id);
      const n = F.answered(w, id).length;
      return el("section", { className: "life-card fam-watch-card", ariaLabel: c.title }, [
        el("div", { className: "life-card-head" }, [el("span", { className: "life-ico", ariaHidden: "true", textContent: c.icon }), el("div", {}, [el("h3", { textContent: c.title }), el("p", { className: "lc-note", textContent: c.blurb })])]),
        el("p", { className: "lc-note", textContent: `Enables: ${c.enables.join("; ")}.` }),
        ...keys.map(fieldEditor),
        n ? chip("Remove this card's answers", () => saveWatch(keys.reduce((acc, k) => F.setField(acc, k, null), w))) : el("p", { className: "lc-note", textContent: "Not filled in." }),
      ]);
    })),
    el("p", { className: "brief-actions" }, [
      vaultMarked() ? null : chip("⬇ Export my watch list", () => download(F.exportWatch(state.watch), "family-watch-list.json", "application/json")),
      chip("🗑 Delete everything this feed keeps", () => {
        if (!confirm("Delete your watch list, saved and hidden updates from this device?")) return;
        F.deleteAll();
        state.watch = F.emptyWatch();
        state.hidden = {};
        state.saved = {};
        render();
      }),
    ]),
  ]);
}

const DOMAIN_NAMES = { services: "🚦 Services and notices", costs: "💡 Costs and providers", community: "🌳 Community and opportunities", things: "🧰 Things and recalls" };
const ST_ICON = { fresh: "✓", degraded_recent: "◐", degraded: "✗", stale: "◷", review: "⏸", paused: "⏸", never: "–" };
function coverageView(res) {
  const cov = res.coverage;
  return el("div", {}, [
    el("section", { className: "life-story-text" }, [
      el("h3", { textContent: `Pilot area: ${cov.pilot?.name ?? "New York City"}` }),
      el("p", { textContent: cov.pilot?.scope ?? "" }),
      el("p", { textContent: `Your edition: ${cov.edition.label}. This feed watches the sources below; it is not complete monitoring and not an emergency warning service.` }),
    ]),
    ...Object.entries(cov.byDomain).map(([dom, list]) =>
      el("section", { className: "fam-cov" }, [
        el("h3", { className: "lc-h", textContent: DOMAIN_NAMES[dom] ?? dom }),
        el("ul", {}, list.map((s) =>
          el("li", {}, [
            el("strong", { textContent: `${ST_ICON[s.st]} ${s.name}` }),
            ` · ${F.STATUS_TEXT[s.st]} · ${s.publisher}. `,
            el("small", { className: "lc-note", textContent: `Checked ${ago(s.health?.lastCheck)}, last success ${ago(s.health?.lastSuccess)}, last content change ${ago(s.health?.lastChange)}. ${s.health?.count ?? 0} item${s.health?.count === 1 ? "" : "s"}. ${s.geography}. ${s.cadence}.${s.health?.error ? ` Last error: ${s.health.error}.` : ""}` }),
            " ",
            el("a", { href: s.terms, target: "_blank", rel: "noopener", textContent: "Terms ↗" }),
          ]),
        )),
      ]),
    ),
    el("section", { className: "fam-cov" }, [el("h3", { className: "lc-h", textContent: "🕳 Known gaps" }), el("ul", {}, cov.gaps.map((g) => el("li", { textContent: g })))]),
  ]);
}

function render() {
  const p = panel();
  if (!p) return;
  if (!state.data) {
    p.replaceChildren(head(), el("p", { className: "lc-note", textContent: state.failed ? "The family feed data couldn't be loaded right now. Nothing is assumed: try again in a few minutes." : "Loading…" }));
    return;
  }
  const res = F.evaluate({ data: state.data, watch: state.watch, now: Date.now(), seen: state.base, hidden: state.hidden });
  state.result = res;
  const view = { briefing, timeline: timelineView, watch: watchView, coverage: coverageView }[state.view] ?? briefing;
  p.replaceChildren(head(), view(res));
}

async function load() {
  render();
  try {
    // The only request this feed makes: the public file, with no parameters.
    const r = await fetch("data/family.json", { cache: "no-cache" });
    state.data = r.ok ? await r.json() : null;
  } catch {
    state.data = null;
  }
  state.failed = !state.data;
  if (state.data) {
    const res = F.evaluate({ data: state.data, watch: state.watch, now: Date.now() });
    state.base = visitBaseline(res.insights);
  }
  render();
}

load();
addEventListener("private-data-changed", () => {
  state.watch = F.loadWatch();
  state.hidden = store.get(F.HIDDEN_KEY, {});
  state.saved = store.get(F.SAVED_KEY, {});
  render();
});
