// For My Life (life.html): what the official numbers and today's news may mean
// for the reader's household. Everything personal stays in this browser; the
// rules and sums are in life-lib.js. Tabs: Briefing, Family feed (New York City,
// family-ui.js), Watchlist, Scenarios, Plan, History, Profile (Plan, History, read-aloud and sharing: life-r3-ui.js).

import * as L from "./life-lib.js";
import { syncFollows } from "./remind.js";
import { createR3 } from "./life-r3-ui.js";
import { privateStorage, vaultMarked } from "./private-storage.js";
import { vaultSection } from "./vault-ui.js";

const $ = (id) => document.getElementById(id);
function el(tag, props = {}, children = []) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...[children].flat(Infinity).filter((c) => c != null && c !== false));
  return node;
}
// Household details go through privateStorage: plain localStorage without the
// private lock, the encrypted vault with it (vault-core.js).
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

const state = { data: null, briefing: null, failed: false, profile: L.loadProfile(), seen: null, story: null };
const r3 = createR3({ el, chip, store, L, getState: () => state, renderAll, showTab });

const APPLY = {
  applies: { icon: "●", text: "Applies to you" },
  may_apply: { icon: "◐", text: "May apply to you" },
  insufficient_information: { icon: "?", text: "Not enough to say yet" },
  does_not_apply: { icon: "○", text: "Doesn't reach you directly" },
};
const CONF = { strong: "Evidence: strong", limited: "Evidence: limited", conflicting: "Evidence: conflicting" };
const timeFmt = (iso) => new Date(iso).toLocaleString([], { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

// ------------------------------------------------------------ visits

// "New since your last visit": a visit is a 30-minute window, like Following.
function visit() {
  const v = store.get(L.SEEN_KEY, null);
  const now = Date.now();
  if (!state.data) return v?.previous ?? null;
  const snap = L.snapshot(state.data, now);
  if (!v?.current) {
    store.set(L.SEEN_KEY, { current: snap, previous: null });
    return null;
  }
  if (now - Date.parse(v.current.at) > 30 * 60 * 1000) {
    store.set(L.SEEN_KEY, { current: snap, previous: v.current });
    return v.current;
  }
  return v.previous;
}

// ------------------------------------------------------------ small pieces

function spark(s, label) {
  const pts = (s?.history ?? []).slice(-26);
  if (pts.length < 2) return null;
  const vals = pts.map((p) => p.value);
  const lo = Math.min(...vals);
  const hi = Math.max(...vals);
  const x = (i) => (i / (pts.length - 1)) * 120;
  const y = (v) => 34 - (hi === lo ? 0.5 : (v - lo) / (hi - lo)) * 30;
  const d = pts.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`).join("");
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 120 38");
  svg.setAttribute("class", "life-spark");
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", `${label}: from ${vals[0]} on ${pts[0].date} to ${vals.at(-1)} on ${pts.at(-1).date}`);
  svg.innerHTML = `<path d="${d}" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/><circle cx="${x(pts.length - 1)}" cy="${y(vals.at(-1))}" r="3" fill="currentColor"/>`;
  return svg;
}

function chip(label, onClick, extra = {}) {
  return el("button", { type: "button", className: "chip", textContent: label, onclick: onClick, ...extra });
}

function sendFeedback(ins, reason) {
  fetch("api/feedback", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ area: "life", domain: ins.domain, rule: ins.rule, reason }),
  }).catch(() => {});
}

function saveProfile(next) {
  state.profile = next;
  L.saveProfile(next);
  r3.schedulePush();
  renderAll();
}

// One-tap answer to the one question that would sharpen an insight.
function questionBox(ins) {
  const q = ins.question;
  if (!q) return null;
  const f = L.FIELDS[q.field];
  return el("div", { className: "life-q" }, [
    el("p", { textContent: q.ask }),
    el(
      "p",
      { className: "brief-actions" },
      f.options.map((o) =>
        chip(o.label, () => {
          // A multiple-choice answer adds to what's there; it never replaces other answers.
          const cur = L.value(state.profile, q.field);
          const v = f.multi ? [...new Set([...(Array.isArray(cur) ? cur : []), o.value])] : o.value;
          saveProfile(L.setField(state.profile, q.field, v));
        }),
      ),
    ),
  ]);
}

function refMarks(refs, index) {
  return refs.map((r) => {
    const n = index.get(r);
    return n ? el("a", { className: "life-ref", href: `#src-${n}`, textContent: String(n), title: "Source", ariaLabel: `Source ${n}` }) : null;
  });
}

function drawer(ins, evidence) {
  const fields = ins.matched.filter((k) => L.value(state.profile, k) !== "unknown");
  const refs = [...new Set(ins.claims.flatMap((c) => c.refs))].filter((r) => evidence[r]);
  const calc = ins.calc;
  return el("details", { className: "life-drawer" }, [
    el("summary", { textContent: "Evidence, assumptions and what we used" }),
    el("h4", { textContent: "How this could reach a household" }),
    el("ol", { className: "life-causal" }, ins.causal.map((t) => el("li", { textContent: t }))),
    el("h4", { textContent: "Official figures" }),
    el(
      "ul",
      { className: "life-sources" },
      refs.map((r) => {
        const e = evidence[r];
        return el("li", {}, [
          el("a", { href: e.link, target: "_blank", rel: "noopener", textContent: e.label }),
          ` · ${e.value} ${e.unit} · ${e.dateMeans}: ${e.date} · ${e.publisher}, via ${e.via} · checked ${timeFmt(e.retrievedAt)}`,
        ]);
      }),
    ),
    ins.news.length
      ? [
          el("h4", { textContent: "In the news (context, not evidence of the numbers)" }),
          el(
            "ul",
            { className: "life-sources" },
            ins.news.map((n) =>
              el("li", {}, [
                el("a", { href: n.sources?.[0]?.link ?? "#", target: "_blank", rel: "noopener", textContent: n.title }),
                ` · ${n.sources?.[0]?.source ?? ""}${n.sourceCount > 1 ? ` and ${n.sourceCount - 1} more outlet${n.sourceCount > 2 ? "s" : ""} on the same story` : ""}`,
              ]),
            ),
          ),
        ]
      : null,
    calc
      ? [
          el("h4", { textContent: "The sum" }),
          el("p", { className: "lc-note" }, [
            `${L.FORMULAS[calc.formula].title}: ` +
              Object.entries(calc.inputs)
                .map(([k, v]) => `${L.FORMULAS[calc.formula].inputs[k].label} ${typeof v.value === "object" ? `${v.value.min}–${v.value.max ?? "more"}` : v.value} ${v.unit} (${v.origin === "user" ? "your answer" : v.origin})`)
                .join(" × ") +
              ` = ${L.formatResult(calc)}. Leaves out ${calc.excludes.join(", ")}. ${calc.label}.`,
          ]),
        ]
      : null,
    el("h4", { textContent: "From your profile" }),
    el("p", { className: "lc-note" }, fields.length ? fields.map((k) => `${L.FIELDS[k].label}: ${L.labelOf(k, L.value(state.profile, k))}`).join(" · ") : "Nothing. This is the general picture."),
    ins.policyStatus ? el("p", { className: "lc-note", textContent: "Policy status: not verified. Headlines can't tell us whether a proposal has become law, or who qualifies." }) : null,
    ins.unknowns.length ? [el("h4", { textContent: "What we don't know" }), el("ul", {}, ins.unknowns.map((u) => el("li", { textContent: u })))] : null,
    el("p", { className: "lc-note" }, [`${CONF[ins.confidence]}. ${ins.confidenceWhy} Rule ${ins.rule}.`]),
  ]);
}

function insightCard(ins, evidence, index) {
  const d = L.DOMAINS[ins.domain];
  const a = APPLY[ins.applicability];
  const main = state.data.series[ins.series[0]] ?? state.data.series[ins.series[1]];
  const actions = store.get(L.ACTIONS_KEY, {});
  const watch = store.get(L.WATCH_KEY, []);
  const card = el("article", { className: `life-card life-${ins.domain}`, id: ins.domain }, []);
  const notApply = el("div", { className: "life-q", hidden: true }, [
    el("p", { textContent: "Here's what we used. Change an answer, or hide just this one. Hiding won't change your profile." }),
    el("p", { className: "lc-note", textContent: ins.matched.map((k) => `${L.FIELDS[k].label}: ${L.labelOf(k, L.value(state.profile, k)) === "unknown" ? "not answered" : L.labelOf(k, L.value(state.profile, k))}`).join(" · ") }),
    el("p", { className: "brief-actions" }, [
      chip("Change my answers", () => showTab("profile")),
      chip("Hide just this one", () => {
        const hidden = store.get(L.HIDDEN_KEY, {});
        hidden[ins.id] = new Date().toISOString();
        store.set(L.HIDDEN_KEY, hidden);
        renderAll();
      }),
    ]),
  ]);
  const thanks = el("p", { className: "brief-muted", hidden: true, textContent: "Thanks, that helps." });
  const parts = [
    el("header", { className: "life-card-head" }, [
      el("span", { className: "life-ico", ariaHidden: "true", textContent: d.icon }),
      el("div", {}, [el("p", { className: "lc-h", textContent: d.name }), el("h3", { textContent: ins.headline })]),
      spark(main, d.name),
    ]),
    el("p", { className: "life-badges" }, [
      el("span", { className: `life-badge apply-${ins.applicability}` }, [el("b", { ariaHidden: "true", textContent: a.icon }), ` ${ins.general ? "General picture" : a.text}`]),
      el("span", { className: `life-badge conf-${ins.confidence}`, textContent: CONF[ins.confidence] }),
      ins.relevance.isNew ? el("span", { className: "brief-new", textContent: "NEW" }) : null,
      ins.stale ? el("span", { className: "life-badge stale", textContent: "⚠ Older figure" }) : null,
    ]),
    ins.stale ? el("p", { className: "life-warn", textContent: "The latest official figure is older than we'd like, so we won't estimate anything in money until it updates." }) : null,
    el(
      "div",
      { className: "life-claims" },
      ins.claims.map((c) => el("p", {}, [c.text, " ", ...refMarks(c.refs, index), c.refs.includes("profile") ? el("span", { className: "life-ref you", textContent: "you", title: "From your profile" }) : null])),
    ),
    el("p", { className: "life-when" }, [el("b", { textContent: "When: " }), ins.window]),
    el("p", { className: "life-next" }, [el("b", { textContent: "Next step: " }), ins.next.text]),
    questionBox(ins),
    drawer(ins, evidence),
    el("p", { className: "brief-actions life-controls" }, [
      chip(watch.includes(ins.domain) ? "✓ Watching" : "👀 Watch", () => {
        r3.save(L.WATCH_KEY, watch.includes(ins.domain) ? watch.filter((x) => x !== ins.domain) : [...watch, ins.domain]);
        syncFollows();
        renderAll();
      }, { ariaPressed: String(watch.includes(ins.domain)) }),
      ins.next.text !== "No action needed."
        ? chip(actions[ins.domain]?.state === "saved" ? "✓ Step saved" : "📌 Save step", () => {
            r3.save(L.ACTIONS_KEY, L.setAction(actions, ins.domain, "saved", ins.next.text));
            renderAll();
          })
        : null,
      chip("👍 Useful", () => {
        sendFeedback(ins, "useful");
        thanks.hidden = false;
      }),
      chip("This doesn't apply", () => {
        sendFeedback(ins, "not-apply");
        notApply.hidden = false;
      }),
      chip("Something's wrong", () => {
        sendFeedback(ins, "incorrect");
        thanks.hidden = false;
        thanks.textContent = "Thanks. We'll check the rule and the figures. The original sources are linked above.";
      }),
      chip("↗ Share", async (e) => {
        // Only the general topic page: nothing from your profile.
        const s = L.publicShare(ins, location.origin);
        try {
          if (navigator.share) await navigator.share(s);
          else {
            await navigator.clipboard.writeText(s.url);
            e.target.textContent = "Link copied";
          }
        } catch {}
      }, { title: "Shares the general page only, never your answers" }),
    ]),
    notApply,
    thanks,
  ];
  card.append(...parts.filter(Boolean));
  return card;
}

// ------------------------------------------------------------ briefing

function storyPanel() {
  const id = state.story;
  if (!id || !state.briefing) return null;
  const item = [...(state.briefing.items ?? []), ...(state.briefing.extra ?? [])].find((i) => i.id === id);
  if (!item) return null;
  const domains = L.domainsOf(item);
  const img = item.image ? el("img", { src: item.image, alt: "", loading: "eager", referrerPolicy: "no-referrer" }) : null;
  return el("section", { className: "life-story" }, [
    img ? el("a", { className: "life-story-photo", href: item.sources[0]?.link, target: "_blank", rel: "noopener", ariaHidden: "true", tabIndex: -1 }, [img, el("span", { className: "photo-src", textContent: `📷 ${item.sources[0]?.source ?? ""}` })]) : null,
    el("div", {}, [
      el("p", { className: "lc-h", textContent: "What does this mean for me?" }),
      el("h2", {}, [el("a", { href: item.sources[0]?.link, target: "_blank", rel: "noopener", textContent: item.title })]),
      el("p", {
        className: "lc-note",
        textContent: domains.length
          ? `This story touches ${domains.map((d) => L.DOMAINS[d].name.toLowerCase()).join(" and ")}. Below is what the official figures say and whether it reaches your household. The photo shows the story; it isn't evidence of the numbers.`
          : "We couldn't link this story to fuel, energy, groceries or interest rates, so there's nothing household-specific to add.",
      }),
    ]),
  ]);
}

function intro() {
  if (store.get("lifeIntroDone", false) || L.answered(state.profile).length) return null;
  return el("section", { className: "lc-setup-card life-intro" }, [
    el("div", { className: "lc-mega", ariaHidden: "true", textContent: "⛽💡🛒🏦🏠💼🎓" }),
    el("h2", { textContent: "See what the news means for your household" }),
    el("p", { textContent: "Answer a few quick questions (all optional, ranges are fine) and we'll show what changed in fuel, energy, groceries, interest rates, rent, jobs in your field, childcare and tuition, and currencies, whether it reaches you, and whether anything needs doing." }),
    el("p", { className: "brief-actions" }, [
      el("button", { type: "button", className: "chip on", textContent: "Set it up (1 minute)", onclick: () => showTab("profile") }),
      chip("Just show the general picture", () => {
        store.set("lifeIntroDone", true);
        renderAll();
      }),
    ]),
    el("p", { className: "lc-sub", textContent: "Your answers stay on this device and are never sent to us. Clearing your browser data removes them." }),
  ]);
}

function renderBriefing() {
  const panel = $("panel-briefing");
  if (state.failed && !state.data) {
    panel.replaceChildren(
      el("section", { className: "lc-setup-card" }, [
        el("h2", { textContent: "We couldn't load the official figures just now" }),
        el("p", { textContent: "That doesn't mean nothing changed. Try again in a minute." }),
        chip("↻ Try again", () => load()),
      ]),
    );
    return;
  }
  if (!state.data) return;
  const hidden = store.get(L.HIDDEN_KEY, {});
  const r = L.evaluate({ profile: state.profile, data: state.data, briefing: state.briefing, seen: state.seen, hidden });
  const evidence = L.evidenceList(state.data);
  const comp = L.completeness(state.profile);
  const changed = L.changedSince(state.seen, state.data);
  const today = new Date().toLocaleDateString([], { weekday: "long", month: "long", day: "numeric" });
  if (L.FLAGS.r3) r3.record(r);

  const head = el("header", { className: "life-head" }, [
    el("p", { className: "lc-h", textContent: today }),
    el("h2", { textContent: r.personalized ? "What this means for your household" : "What changed for US households" }),
    el("p", { className: "lc-note" }, [
      `Official figures checked ${timeFmt(state.data.updated)}. `,
      r.personalized ? `Based on ${comp.done} of ${comp.of} basic answers${comp.details ? ` and ${comp.details} detail${comp.details > 1 ? "s" : ""}` : ""}. ` : el("b", { textContent: "Not personalized. " }),
      el("a", { href: "#profile", onclick: (e) => (e.preventDefault(), showTab("profile")), textContent: r.personalized ? "Edit answers" : "Personalize it" }),
    ]),
    changed
      ? el("p", { className: "life-since" }, [
          changed.length
            ? `New since your last visit: ${changed.map((id) => state.data.sources.find((s) => s.id === id)?.label).filter(Boolean).join("; ")}.`
            : "No new official figures since your last visit. Nothing material has changed.",
        ])
      : null,
  ]);

  const sections = [L.FLAGS.r3 ? r3.joinCard() : null, intro(), storyPanel(), head];
  if (!r.covered) {
    sections.push(
      el("section", { className: "life-gaps" }, [
        el("h3", { textContent: "Not connected for your country yet" }),
        ...r.gaps.map((g) =>
          el("div", { className: "life-card" }, [
            el("p", { className: "lc-h", textContent: `${L.DOMAINS[g.domain].icon} ${L.DOMAINS[g.domain].name}` }),
            el("p", { textContent: g.text }),
            g.news.length ? el("p", { className: "lc-note" }, ["In the news, not personalized: ", ...g.news.slice(0, 2).flatMap((n, i) => [i ? " · " : "", el("a", { href: n.sources[0]?.link, target: "_blank", rel: "noopener", textContent: n.title })])]) : null,
          ]),
        ),
      ]),
    );
    panel.replaceChildren(...sections.filter(Boolean));
    return;
  }

  // The short story, through the verifier: a paragraph that fails is left out.
  const verified = L.verifyNarrative(L.narrative(r), { evidence, numbers: r.numbers }).narrative;
  const index = new Map();
  const refsInOrder = [...r.insights, ...r.more, ...r.checked].flatMap((i) => i.claims.flatMap((c) => c.refs)).filter((x) => evidence[x]);
  for (const ref of refsInOrder) if (!index.has(ref)) index.set(ref, index.size + 1);
  if (verified.paragraphs.length) {
    if (L.FLAGS.r3) sections.push(r3.readAloud(r, verified.paragraphs.map((p) => p.map((x) => x.text).join(" ")).join(" ")));
    sections.push(
      el("section", { className: "life-story-text", ariaLabel: "Your briefing" }, [
        ...verified.paragraphs.map((p) => el("p", {}, p.flatMap((s) => [s.text, " ", ...refMarks(s.refs, index), " "]))),
        verified.steps.length ? el("div", { className: "life-steps" }, [el("p", { className: "lc-h", textContent: "What you could do" }), el("ul", {}, verified.steps.map((s) => el("li", { textContent: s })))]) : null,
      ]),
    );
  } else {
    sections.push(el("p", { className: "life-since", textContent: "Nothing in the official figures qualifies for your briefing right now. No action needed." }));
  }
  sections.push(el("div", { className: "life-cards" }, r.insights.map((i) => insightCard(i, evidence, index))));
  if (r.more.length)
    sections.push(
      el("details", { className: "life-more" }, [
        el("summary", { className: "lc-section", textContent: `More for you (${r.more.length})` }),
        el("div", { className: "life-cards" }, r.more.map((i) => insightCard(i, evidence, index))),
      ]),
    );
  if (r.checked.length)
    sections.push(
      el("section", { className: "life-checked" }, [
        el("h3", { className: "lc-section", textContent: "Checked: doesn't reach you directly" }),
        el("div", { className: "life-cards" }, r.checked.map((i) => insightCard(i, evidence, index))),
      ]),
    );
  sections.push(
    el("section", { className: "life-sourcelist" }, [
      el("h3", { className: "lc-section", textContent: "Sources" }),
      el(
        "ol",
        {},
        [...index.entries()].map(([ref, n]) => {
          const e = evidence[ref];
          return el("li", { id: `src-${n}`, value: n }, [el("a", { href: e.link, target: "_blank", rel: "noopener", textContent: e.label }), ` · ${e.date} · ${e.publisher} via ${e.via}`]);
        }),
      ),
      el("p", { className: "lc-note", textContent: "“you” marks a line that uses your own answers. Money amounts are scenarios from your ranges, never a forecast, and they don't add up to a household total, because they overlap and cover different periods. No AI writes or guesses anything here: every line comes from a fixed, tested rule." }),
      chip("↻ Refresh", () => load()),
    ]),
  );
  panel.replaceChildren(...sections.filter(Boolean));
  if (location.hash && !location.hash.startsWith("#n-")) document.querySelector(location.hash)?.scrollIntoView({ block: "start" });
}

// ------------------------------------------------------------ watchlist

function renderWatch() {
  const panel = $("panel-watch");
  if (!state.data) return panel.replaceChildren();
  const watch = store.get(L.WATCH_KEY, []);
  const actions = store.get(L.ACTIONS_KEY, {});
  const changed = new Set(L.changedSince(state.seen, state.data) ?? []);
  const rows = Object.entries(L.DOMAINS).map(([d, meta]) => {
    const on = watch.includes(d);
    const industry = L.value(state.profile, "industry");
    const picked = L.value(state.profile, "currencies");
    const fx = new Set(Array.isArray(picked) ? picked.map((c) => L.FX[c]?.id) : [L.FX[L.CURRENCY[L.value(state.profile, "country")]]?.id ?? "fx_eur"]);
    const srcs = state.data.sources.filter(
      (s) =>
        s.domain === d &&
        state.data.series[s.id] &&
        // Jobs: your field (or all employers) plus the jobless rate. Currencies: the ones you picked.
        (!s.industry || s.industry === industry || (s.industry === "all" && !state.data.sources.some((x) => x.industry === industry))) &&
        (s.domain !== "currency" || fx.has(s.id)),
    );
    const since = state.seen?.at ? Date.parse(state.seen.at) : null;
    const stories = on ? (L.newsByDomain(state.briefing)[d] ?? []).slice(0, 3) : [];
    return el("article", { className: "life-card" }, [
      el("header", { className: "life-card-head" }, [
        el("span", { className: "life-ico", ariaHidden: "true", textContent: meta.icon }),
        el("div", {}, [el("h3", { textContent: meta.name })]),
        chip(on ? "✓ Watching" : "Watch", () => {
          r3.save(L.WATCH_KEY, on ? watch.filter((x) => x !== d) : [...watch, d]);
          syncFollows();
          renderWatch();
        }, { ariaPressed: String(on) }),
      ]),
      on
        ? el(
            "ul",
            { className: "life-watchlist" },
            srcs.map((s) => {
              const f = state.data.series[s.id];
              const lf = L.freshness(f, s);
              return el("li", {}, [
                spark(f, s.label),
                el("span", {}, [
                  el("b", { textContent: s.label }),
                  el("br"),
                  `${f.latest.value} ${s.unit} · ${f.latest.date}${f.yoy != null ? ` · ${f.yoy}% on a year` : ""}`,
                  changed.has(s.id) ? el("span", { className: "brief-new", textContent: "NEW" }) : null,
                  lf.ok ? null : el("span", { className: "life-badge stale", textContent: "⚠ Older figure" }),
                ]),
              ]);
            }),
          )
        : null,
      stories.length
        ? el(
            "ul",
            { className: "life-sources" },
            stories.map((n) =>
              el("li", {}, [
                el("a", { href: n.sources?.[0]?.link ?? "#", target: "_blank", rel: "noopener", textContent: n.title }),
                ` · ${n.sources?.[0]?.source ?? ""}`,
                since && n.latest && Date.parse(n.latest) > since ? el("span", { className: "brief-new", textContent: "NEW" }) : null,
              ]),
            ),
          )
        : null,
    ]);
  });
  let push = null;
  try {
    push = JSON.parse(localStorage.getItem("briefingPush") || "null");
  } catch {}
  const saved = Object.entries(actions).filter(([, a]) => a.state !== "dismissed");
  panel.replaceChildren(
    el("p", { className: "lc-note", textContent: "Watch a topic to see its official figures and related news here, with what's new since you last looked." }),
    el("p", { className: "life-since" }, [
      push?.follows
        ? "🔔 You'll get a notification when a watched topic gets new official figures (at most one at a time, never overnight, and never with your answers in it)."
        : ["🔔 Want a notification when watched figures update? Turn on “Stories and places I follow” under ", el("a", { href: "./?notify", textContent: "Notifications" }), ". It only ever says which topic updated, never anything from your answers."],
    ]),
    el("div", { className: "life-cards" }, rows),
    el("h3", { className: "lc-section", textContent: "Saved steps" }),
    saved.length
      ? el(
          "ul",
          { className: "life-actions" },
          saved.map(([k, a]) =>
            el("li", {}, [
              el("span", { textContent: `${L.DOMAINS[k]?.icon ?? ""} ${a.text}` }),
              el("span", { className: "brief-actions" }, [
                a.state === "done" ? el("b", { textContent: "✓ You marked this done" }) : chip("Mark done", () => (r3.save(L.ACTIONS_KEY, L.setAction(actions, k, "done", a.text)), renderWatch())),
                chip("Remove", () => (r3.save(L.ACTIONS_KEY, L.setAction(actions, k, "dismissed", a.text)), renderWatch())),
              ]),
            ]),
          ),
        )
      : el("p", { className: "lc-note", textContent: "Nothing saved. Tap “Save step” on a briefing card to keep it here." }),
  );
}

// ------------------------------------------------------------ scenarios

function numberInput(label, val, onInput, extra = {}) {
  const id = `in-${Math.random().toString(36).slice(2, 8)}`;
  const input = el("input", { id, type: "number", inputMode: "decimal", step: "any", value: val ?? "", oninput: (e) => onInput(e.target.value), ...extra });
  return el("label", { className: "life-in", htmlFor: id }, [el("span", { textContent: label }), input]);
}

function scenarioCard(title, formula, model, fields, note) {
  const out = el("p", { className: "life-result", ariaLive: "polite" });
  const update = () => {
    const inputs = {};
    for (const f of fields) inputs[f.key] = { value: f.range ? { min: model[f.key + "Min"], max: model[f.key + "Max"] === "" ? model[f.key + "Min"] : model[f.key + "Max"] } : model[f.key], unit: f.unit, period: f.period, origin: model[f.key + "Origin"] ?? "user" };
    const c = L.compute(formula, inputs, { currency: L.CURRENCY[L.value(state.profile, "country")] ?? "USD" });
    out.replaceChildren(c.blocked ? el("span", { className: "life-warn", textContent: c.message }) : el("span", {}, [el("b", { textContent: L.formatResult(c) }), ` · ${c.label}. Leaves out ${c.excludes.join(", ")}.`]));
  };
  const inputs = fields.flatMap((f) =>
    f.range
      ? [
          numberInput(`${f.label} from`, model[f.key + "Min"], (v) => ((model[f.key + "Min"] = v), (model[f.key + "Origin"] = "user"), update())),
          numberInput("to (optional)", model[f.key + "Max"], (v) => ((model[f.key + "Max"] = v), update())),
        ]
      : [numberInput(f.label, model[f.key], (v) => ((model[f.key] = v), (model[f.key + "Origin"] = "user"), update()))],
  );
  update();
  return el("article", { className: "life-card" }, [el("h3", { textContent: title }), el("div", { className: "life-inputs" }, inputs), out, note ? el("p", { className: "lc-note", textContent: note }) : null]);
}

function renderScenarios() {
  const panel = $("panel-scenarios");
  if (!state.data) return panel.replaceChildren();
  const S = state.data.series;
  const p = state.profile;
  const range = (k) => L.parseRange(L.value(p, k)) ?? { min: "", max: "" };
  const delta = (s, places = 3) => (s?.previous ? (s.latest.value - s.previous.value).toFixed(places) : "");
  const g = range("gallons");
  const k = range("kwh");
  const b = range("groceries");
  const sv = range("savings");
  panel.replaceChildren(
    el("p", { className: "lc-note", textContent: "Try your own numbers. Each sum shows its inputs and recalculates as you type. These are scenarios, not forecasts, and they don't add up to a household total." }),
    el("div", { className: "life-cards" }, [
      scenarioCard(
        "⛽ Fuel",
        "fuel@1",
        { delta: delta(S.gas), deltaOrigin: "observed", volumeMin: g.min, volumeMax: g.max ?? "" },
        [
          { key: "delta", label: "Price change per gallon ($)", unit: "USD/gallon" },
          { key: "volume", label: "Gallons a month", unit: "gallon", period: "month", range: true },
        ],
        S.gas?.previous ? `Starts from the national weekly change (${S.gas.previous.date} to ${S.gas.latest.date}, EIA). Your stations may differ.` : null,
      ),
      scenarioCard(
        "💡 Electricity",
        "power@1",
        { delta: delta(S.electricity), deltaOrigin: "observed", volumeMin: k.min, volumeMax: k.max ?? "" },
        [
          { key: "delta", label: "Rate change per kWh ($)", unit: "USD/kWh" },
          { key: "volume", label: "kWh a month", unit: "kWh", period: "month", range: true },
        ],
        S.electricity?.previous ? `Starts from the US city average monthly change (BLS). Your bill shows your own rate.` : null,
      ),
      scenarioCard(
        "🛒 Groceries",
        "grocery@1",
        { pct: S.food?.yoy != null ? String(S.food.yoy) : "", pctOrigin: "assumption", budgetMin: b.min, budgetMax: b.max ?? "" },
        [
          { key: "budget", label: "Groceries a month ($)", unit: "USD", period: "month", range: true },
          { key: "pct", label: "Assumed change in your basket (%)", unit: "%" },
        ],
        S.food?.yoy != null ? `The % starts at the national grocery index over a year (BLS). That's an assumption about your basket, not a measurement of it.` : null,
      ),
      scenarioCard(
        "🏦 Savings interest",
        "savings@1",
        { balanceMin: sv.min === "none" ? "" : sv.min, balanceMax: sv.max ?? "", rate: "", months: "12" },
        [
          { key: "balance", label: "Savings balance ($)", unit: "USD", range: true },
          { key: "rate", label: "Change in your account's rate (% a year)", unit: "%/year" },
          { key: "months", label: "Months", unit: "month" },
        ],
        "Use the change in your own account's rate, which your bank sets. The Fed's rate is not your rate. Leaves out compounding and tax.",
      ),
    ]),
  );
}

// ------------------------------------------------------------ profile

function fieldControl(key) {
  const f = L.FIELDS[key];
  const current = L.value(state.profile, key);
  const prov = state.profile.fields[key];
  if (f.multi) {
    const chosen = Array.isArray(current) ? current : [];
    return el("fieldset", { className: "life-field" }, [
      el("legend", { textContent: f.label }),
      el(
        "p",
        { className: "brief-actions" },
        f.options.map((o) =>
          chip(o.label, () => {
            const next = chosen.includes(o.value) ? chosen.filter((x) => x !== o.value) : [...chosen, o.value];
            saveProfile(L.setField(state.profile, key, next.length ? next : null));
          }, { ariaPressed: String(chosen.includes(o.value)), className: chosen.includes(o.value) ? "chip on" : "chip" }),
        ),
      ),
    ]);
  }
  const id = `f-${key}`;
  return el("div", { className: "life-field" }, [
    el("label", { htmlFor: id, textContent: f.label }),
    el(
      "select",
      { id, onchange: (e) => saveProfile(L.setField(state.profile, key, e.target.value || null)) },
      [el("option", { value: "", textContent: "Skip / prefer not to say" }), ...f.options.map((o) => el("option", { value: o.value, textContent: o.label, selected: current === o.value }))],
    ),
    prov ? el("small", { className: "lc-note", textContent: `You entered this ${new Date(prov.updatedAt).toLocaleDateString()}` }) : null,
  ]);
}

function renderProfile() {
  const panel = $("panel-profile");
  const keys = (group) => Object.keys(L.FIELDS).filter((k) => L.FIELDS[k].group === group && (!L.FIELDS[k].when || L.FIELDS[k].when(state.profile)));
  const basicDone = L.completeness(state.profile);
  // With the lock on, the only download is the encrypted backup (in the lock settings).
  const exportBtn = vaultMarked() ? null : chip("⬇ Download my answers", () => {
    const blob = new Blob([JSON.stringify({ exported: new Date().toISOString(), profile: state.profile, watch: store.get(L.WATCH_KEY, []), actions: store.get(L.ACTIONS_KEY, {}), dates: store.get("lifeDates", []), bills: store.get("lifeBills", []), history: store.get("lifeHistory", []) }, null, 2)], { type: "application/json" });
    const a = el("a", { href: URL.createObjectURL(blob), download: "for-my-life-profile.json" });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
  const del = chip("🗑 Delete everything", async () => {
    if (!confirm("Delete your answers, watchlist, saved steps, dates, bills, history and health conditions from this device? If you share your household, the shared copy is deleted too.")) return;
    await r3.forget();
    L.deleteProfile();
    store.set("lifeIntroDone", false);
    state.profile = L.emptyProfile();
    renderAll();
    showTab("briefing");
  });
  panel.replaceChildren(
    el("section", { className: "life-privacy" }, [
      el("h2", { textContent: "About your household" }),
      el("p", { textContent: `Everything here is optional. Skip anything; ranges are fine. Your answers are saved only in this browser on this device${vaultMarked() ? ", encrypted behind your PIN" : ""}, and the matching runs here too: nothing you enter is sent to us or anyone else${L.FLAGS.r3 ? ", unless you choose to share your household, and then it is encrypted so we can't read it" : ""}. Clearing your browser data removes it. Feedback buttons send only which card it was and your reason.` }),
      el("p", { className: "lc-note", textContent: `${basicDone.done} of ${basicDone.of} basic answers given.` }),
    ]),
    el("form", { className: "life-form", onsubmit: (e) => e.preventDefault() }, [
      ...keys("basic").map(fieldControl),
      el("details", { className: "life-details", open: basicDone.details > 0 }, [el("summary", { textContent: "Make it more precise (optional details, all ranges)" }), ...keys("detail").map(fieldControl)]),
    ]),
    el("p", { className: "lc-note", textContent: "Work picks the jobs figures for your field. Ages decide whether childcare and tuition prices are shown. Nothing here predicts anything about your own job, pay or eligibility." }),
    L.FLAGS.r3 ? r3.shareSection() : null,
    vaultSection({ rerender: renderAll }),
    el("p", { className: "brief-actions" }, [el("button", { type: "button", className: "chip on", textContent: "See my briefing", onclick: () => showTab("briefing") }), exportBtn, del]),
  );
}

// ------------------------------------------------------------ tabs & load

const TABS = L.FLAGS.r3 ? ["briefing", "family", "health", "watch", "scenarios", "plan", "history", "profile"] : ["briefing", "family", "health", "watch", "scenarios", "profile"];
if (!L.FLAGS.r3) for (const t of ["plan", "history"]) $(`tab-${t}`).hidden = true;
function showTab(name) {
  for (const t of TABS) {
    const on = t === name;
    $(`tab-${t}`).setAttribute("aria-selected", String(on));
    $(`tab-${t}`).tabIndex = on ? 0 : -1;
    $(`panel-${t}`).hidden = !on;
  }
  if (name !== "briefing") history.replaceState(null, "", `#${name}`);
  else if (TABS.includes(location.hash.slice(1))) history.replaceState(null, "", location.pathname);
  scrollTo({ top: 0, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
}
document.querySelector(".life-tabs").addEventListener("click", (e) => {
  const b = e.target.closest("[role=tab]");
  if (b) showTab(b.id.slice(4));
});
document.querySelector(".life-tabs").addEventListener("keydown", (e) => {
  if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
  const i = TABS.findIndex((t) => $(`tab-${t}`).getAttribute("aria-selected") === "true");
  const next = TABS[(i + (e.key === "ArrowRight" ? 1 : TABS.length - 1)) % TABS.length];
  showTab(next);
  $(`tab-${next}`).focus();
});

function renderAll() {
  renderBriefing();
  renderWatch();
  renderScenarios();
  if (L.FLAGS.r3) {
    r3.renderPlan();
    r3.renderHistory();
  }
  renderProfile();
}

async function load() {
  const get = (u) => fetch(u, { cache: "no-cache" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  const [data, briefing] = await Promise.all([get("data/household.json"), get("data/briefing.json")]);
  state.failed = !data;
  state.data = data ?? state.data;
  state.briefing = briefing ?? state.briefing;
  if (state.seen === null) state.seen = visit();
  renderAll();
  if (L.FLAGS.r3) r3.pullShared();
}

const m = /^#n-([\w-]+)$/.exec(location.hash);
if (m) state.story = m[1];
if (TABS.includes(location.hash.slice(1))) showTab(location.hash.slice(1));
load();
if (L.FLAGS.r3) r3.checkJoin();
// Another tab changed the locked household, or a backup was restored.
addEventListener("private-data-changed", () => {
  state.profile = L.loadProfile();
  renderAll();
});
