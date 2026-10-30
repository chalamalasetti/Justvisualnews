// Follow a developing story, a country, a name or a section. Follows live in
// localStorage ("follows"); on each visit the "Following" panel shows only what
// is new since you last looked, one line per development (the same update from
// several outlets is folded into one).

const KEY = "follows";
const MAX_FOLLOWS = 20;
const MAX_NEW = 3;

const STOP = new Set(
  ("a an and are as at be been but by can could did do does for from had has have he her his how if in into is it its just more most new news no not now of off on one or our out over says said she so than that the their them then there these they this those to too two up us was we were what when where which who why will with would you your after amid about again against all also back before big first get gets got here year years day days week live latest update updates watch video photos pictures review best people man woman report reports may might make makes made top take takes story stories billion billions million millions trillion worth percent")
    .split(" "),
);
const ALIASES = [
  [/\bfederal reserve\b/g, "fed"],
  [/\b(u\.?s\.?a?|united states|america)\b/g, "usa"],
  [/\b(u\.?k\.?|britain|united kingdom)\b/g, "uk"],
  [/\bquakes?\b/g, "earthquake"],
  [/\bisraeli\b/g, "israel"],
  [/\bukrainian\b/g, "ukraine"],
  [/\brussian\b/g, "russia"],
  [/\bchinese\b/g, "china"],
];

// Same word rules as scripts/briefing.mjs, so a followed story's keywords match new headlines.
export function keywords(text) {
  let t = String(text ?? "").toLowerCase();
  for (const [re, to] of ALIASES) t = t.replace(re, to);
  return [
    ...new Set(
      t
        .replace(/['’]s\b/g, "")
        .replace(/[^\p{L}\p{N}\s-]/gu, " ")
        .split(/[\s-]+/)
        .filter((w) => w.length > 2 && !STOP.has(w) && !/^\d+$/.test(w))
        .map((w) => (w.length > 4 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w)),
    ),
  ];
}

export function loadFollows() {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) || "[]");
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

function saveFollows(list) {
  try {
    localStorage.setItem(KEY, JSON.stringify(list.slice(0, MAX_FOLLOWS)));
  } catch {}
  dispatchEvent(new CustomEvent("follows-changed"));
}

const followId = (f) => `${f.type}:${f.type === "story" ? f.words.join(" ") : f.value}`;

export function isFollowing(f) {
  return loadFollows().some((x) => followId(x) === followId(f));
}

export function toggleFollow(f) {
  const list = loadFollows();
  const id = followId(f);
  const next = list.some((x) => followId(x) === id) ? list.filter((x) => followId(x) !== id) : [{ ...f, since: Date.now() }, ...list];
  saveFollows(next);
  return next.some((x) => followId(x) === id);
}

// Does a story belong to this follow?
export function matches(f, s) {
  if (f.type === "place") return s.place === f.value;
  if (f.type === "topic") return s.category === f.value;
  const title = String(s.title ?? "");
  if (f.type === "name") return title.toLowerCase().includes(f.value.toLowerCase());
  if (f.type === "story") {
    const words = new Set(keywords(title));
    const hits = f.words.filter((w) => words.has(w)).length;
    return hits >= Math.min(3, f.words.length) || (hits >= 2 && f.words.slice(0, 2).every((w) => words.has(w)));
  }
  return false;
}

// New stories for a follow, newest first, with near-duplicates from other outlets folded in.
export function developments(f, stories, since) {
  const fresh = stories
    .filter((s) => s.published && Date.parse(s.published) > since && matches(f, s))
    .sort((a, b) => b.published.localeCompare(a.published));
  const groups = [];
  for (const s of fresh) {
    const words = new Set(keywords(s.title));
    const home = groups.find((g) => g.words.filter((w) => words.has(w)).length >= 3);
    if (home) home.also.push(s.source);
    else groups.push({ story: s, words: [...words], also: [] });
  }
  return groups.map((g) => ({ ...g.story, also: [...new Set(g.also.filter((x) => x !== g.story.source))] }));
}

function el(tag, props = {}, children = []) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter((c) => c != null && c !== false));
  return node;
}

const clock = (ms) => new Date(ms).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" });
const ICON = { story: "📌", place: "📍", name: "👤", topic: "🗂" };

// The chips under a briefing card: follow this story, the country, the person or company, the section.
export function followRow(item) {
  const options = [
    item.keywords?.length >= 2 && { type: "story", label: "This story", words: item.keywords, value: item.title },
    item.place && { type: "place", label: item.place, value: item.place },
    item.background?.topic && item.background.topic !== item.place && { type: "name", label: item.background.topic.replace(/\s*\(.*\)$/, ""), value: item.background.topic.replace(/\s*\(.*\)$/, "") },
    { type: "topic", label: item.category.charAt(0).toUpperCase() + item.category.slice(1), value: item.category },
  ].filter(Boolean);
  const row = el("p", { className: "follow-row" }, [el("span", { className: "brief-label", textContent: "Follow" })]);
  for (const f of options) {
    const btn = el("button", { type: "button", className: "follow-chip" });
    const paint = () => {
      const on = isFollowing(f);
      btn.textContent = `${on ? "✓" : "+"} ${f.label}`;
      btn.ariaPressed = String(on);
    };
    paint();
    btn.onclick = () => {
      toggleFollow(f);
      paint();
    };
    addEventListener("follows-changed", paint);
    row.append(" ", btn);
  }
  return row;
}

// The "Following" panel at the top of the home page.
export async function renderFollowing(root) {
  const follows = loadFollows();
  if (!follows.length) {
    root.hidden = true;
    return;
  }
  const since = (f) => Math.max(f.since ?? 0, lastVisit());
  let stories = [];
  try {
    stories = (await (await fetch("data/news.json", { cache: "no-cache" })).json()).stories ?? [];
  } catch {}
  const rows = follows.map((f) => {
    const news = developments(f, stories, since(f));
    const head = el("div", { className: "follow-head" }, [
      el("b", { textContent: `${ICON[f.type] ?? ""} ${f.type === "story" ? f.value : f.label}` }),
      el("span", { className: "brief-muted", textContent: news.length ? ` · ${news.length} new since ${clock(since(f))}` : ` · nothing new since ${clock(since(f))}` }),
      el("button", { type: "button", className: "follow-x", ariaLabel: `Stop following ${f.label}`, textContent: "×", onclick: () => { toggleFollow(f); renderFollowing(root); } }),
    ]);
    const list = el(
      "ul",
      { className: "follow-list" },
      news.slice(0, MAX_NEW).map((s) =>
        el("li", {}, [
          el("img", { src: s.image, alt: "", loading: "lazy", referrerPolicy: "no-referrer" }),
          el("span", {}, [
            el("a", { href: s.link, target: "_blank", rel: "noopener", textContent: s.title }),
            el("small", { textContent: ` ${s.source}${s.also.length ? ` +${s.also.length} more` : ""} · ${clock(Date.parse(s.published))}` }),
          ]),
        ]),
      ),
    );
    return el("article", { className: "follow-item" }, [head, news.length ? list : null]);
  });
  const total = follows.reduce((n, f) => n + developments(f, stories, since(f)).length, 0);
  root.replaceChildren(
    el("header", { className: "follow-top" }, [
      el("h2", { textContent: "Following" }),
      el("span", { className: "brief-muted", textContent: total ? `${total} new ${total === 1 ? "development" : "developments"} since your last visit` : "You're up to date on everything you follow" }),
    ]),
    ...rows,
  );
  root.hidden = false;
}

// When the reader was last here before this visit. A visit is anything within
// half an hour, so reloading the page doesn't wipe the list of what's new.
const VISIT_KEY = "followsVisit";
const VISIT_GAP_MS = 30 * 60 * 1000;
let previous = null;
export function lastVisit(now = Date.now()) {
  if (previous != null) return previous;
  let visit = null;
  try {
    visit = JSON.parse(localStorage.getItem(VISIT_KEY) || "null");
  } catch {}
  previous = !visit ? 0 : now - visit.at > VISIT_GAP_MS ? visit.at : visit.prev ?? 0;
  try {
    localStorage.setItem(VISIT_KEY, JSON.stringify({ at: now, prev: previous }));
  } catch {}
  return previous;
}
