// "My daily edition": the reader picks interests, countries, language and reading
// time; the briefing swaps in matching events from the day's wider pool while
// always keeping the top world events so the edition never loses its breadth.
// Choices live in localStorage ("edition").

const KEY = "edition";
export const LENGTHS = [
  { minutes: 1, count: 5 },
  { minutes: 3, count: 10 },
  { minutes: 5, count: 15 },
  { minutes: 10, count: 25 },
];
// However personal the edition, this many of the day's biggest events always lead it.
const KEEP_TOP = 3;
const SECTIONS = ["world", "business", "tech", "science", "nature", "sport", "culture", "travel", "food"];

export const DEFAULT = { interests: [], countries: [], minutes: 3 };

export function loadEdition() {
  try {
    const e = JSON.parse(localStorage.getItem(KEY) || "null");
    if (e && Array.isArray(e.interests) && Array.isArray(e.countries)) return { ...DEFAULT, ...e };
  } catch {}
  return { ...DEFAULT };
}

export function saveEdition(e) {
  try {
    localStorage.setItem(KEY, JSON.stringify(e));
  } catch {}
}

export const isDefault = (e) => !e.interests.length && !e.countries.length && e.minutes === DEFAULT.minutes;

// The events for this reader, most important first.
export function buildEdition(data, prefs = DEFAULT) {
  const count = (LENGTHS.find((l) => l.minutes === prefs.minutes) ?? LENGTHS[1]).count;
  const ranked = [...(data.items ?? []), ...(data.extra ?? [])];
  if (isDefault(prefs)) return ranked.slice(0, count);

  const top = (data.items ?? []).slice(0, Math.min(KEEP_TOP, count));
  const wanted = (it) => prefs.interests.includes(it.category) || (it.place && prefs.countries.includes(it.place));
  const rest = ranked.filter((it) => !top.includes(it));
  const picked = [
    ...top,
    // Matches for the reader's countries first, then their sections, each in the day's order.
    ...rest.filter((it) => it.place && prefs.countries.includes(it.place)),
    ...rest.filter((it) => prefs.interests.includes(it.category) && !(it.place && prefs.countries.includes(it.place))),
  ];
  // Not enough matching news today: fill with the rest of the day's biggest stories.
  for (const it of rest) if (!picked.includes(it) && !wanted(it)) picked.push(it);
  return picked.slice(0, count);
}

export function describeEdition(prefs) {
  if (isDefault(prefs)) return "";
  const parts = [
    prefs.interests.map((c) => c[0].toUpperCase() + c.slice(1)).join(", "),
    prefs.countries.join(", "),
  ].filter(Boolean);
  return `Your edition${parts.length ? `: ${parts.join(" · ")}` : ""}`;
}

function el(tag, props = {}, children = []) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter((c) => c != null && c !== false));
  return node;
}

function chips(values, selected, label, onToggle) {
  return el(
    "div",
    { className: "edition-chips", role: "group", ariaLabel: label },
    values.map((v) =>
      el("button", {
        type: "button",
        className: "follow-chip",
        ariaPressed: String(selected.includes(v)),
        textContent: v[0].toUpperCase() + v.slice(1),
        onclick: () => onToggle(v),
      }),
    ),
  );
}

// The settings panel. Calls onChange with the new choices after every tap.
export function editionPanel(data, prefs, onChange) {
  const pool = [...(data.items ?? []), ...(data.extra ?? [])];
  const sections = SECTIONS.filter((c) => pool.some((it) => it.category === c));
  const places = [...new Set([...prefs.countries, ...pool.map((it) => it.place).filter(Boolean)])].sort();
  const toggle = (list, v) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  const update = (patch) => onChange({ ...prefs, ...patch });

  const langPick = document.getElementById("langPick");
  const lang = langPick
    ? el("select", { ariaLabel: "Language" }, [...langPick.options].map((o) => new Option(o.textContent, o.value, false, o.value === langPick.value)))
    : null;
  if (lang) {
    lang.onchange = () => {
      langPick.value = lang.value;
      langPick.dispatchEvent(new Event("change"));
    };
  }

  return el("div", { className: "edition-panel" }, [
    el("h4", { textContent: "Reading time" }),
    el(
      "div",
      { className: "edition-chips", role: "group", ariaLabel: "Reading time" },
      LENGTHS.map((l) =>
        el("button", {
          type: "button",
          className: "follow-chip",
          ariaPressed: String(prefs.minutes === l.minutes),
          textContent: `${l.minutes} min · ${l.count} stories`,
          onclick: () => update({ minutes: l.minutes }),
        }),
      ),
    ),
    el("h4", { textContent: "Interests" }),
    chips(sections, prefs.interests, "Interests", (v) => update({ interests: toggle(prefs.interests, v) })),
    places.length ? el("h4", { textContent: "Countries in today's news" }) : null,
    places.length ? chips(places, prefs.countries, "Countries", (v) => update({ countries: toggle(prefs.countries, v) })) : null,
    lang ? el("h4", { textContent: "Language" }) : null,
    lang ? el("p", { className: "brief-muted" }, [lang, " Menus change language; stories open through Google Translate."]) : null,
    el("p", { className: "brief-muted" }, [
      `The day's top ${KEEP_TOP} stories always stay in, so you keep the big picture. `,
      el("button", { type: "button", className: "link", textContent: "Reset to everyone's edition", onclick: () => onChange({ ...DEFAULT }) }),
    ]),
  ]);
}
