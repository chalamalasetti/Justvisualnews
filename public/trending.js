// "Trending & coming up": a strip of topics at the top of the home page, from
// public/data/trending.json (scripts/trending.mjs): upcoming holidays,
// festivals and elections with a countdown, plus what people are searching
// for in the US and India. Tapping a topic filters the wall to its photos
// (?t=<id>); app.js asks activeTopic() which photos to show.
//
// Also keeps the live day, date and time in the header, in the reader's own time zone.

import { flag } from "./calendar-lib.js";

const root = document.getElementById("trending");
const FLAGS = { India: "🇮🇳", World: "🌐" };
const flagOf = (r) => FLAGS[r] ?? flag(r);

let topics = [];
let onChange = () => {};

function el(tag, props = {}, children = []) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter((c) => c != null && c !== false));
  return node;
}

// The event's calendar day as local midnight, so "today" means the reader's today.
const localDay = (iso) => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
};
const startOfToday = () => {
  const n = new Date();
  return new Date(n.getFullYear(), n.getMonth(), n.getDate());
};
const daysUntil = (iso) => Math.round((localDay(iso) - startOfToday()) / 864e5);
export const dayLabel = (iso, opts = { weekday: "short", month: "short", day: "numeric" }) => localDay(iso).toLocaleDateString(undefined, opts);

// "Today", "Tomorrow", "In 4 days", or for a multi-day event under way, "On now · until Fri, Nov 20".
export function countdown(t) {
  const start = daysUntil(t.date);
  const stop = t.end ? daysUntil(t.end) : start;
  if (start <= 0 && stop > 0) return `On now · until ${dayLabel(t.end)}`;
  if (start <= 0) return "Today";
  if (start === 1) return "Tomorrow";
  return `In ${start} days`;
}

const compact = (n) => (n >= 1e6 ? `${Math.round(n / 1e5) / 10}M` : n >= 1e3 ? `${Math.round(n / 100) / 10}K` : String(n));

function subline(t) {
  if (t.kind === "event") return `${dayLabel(t.date)}${t.approx ? " (approx.)" : ""} · ${flagOf(t.region)} ${t.region}`;
  const where = (t.geos ?? []).map(flagOf).join(" ");
  if (t.searches) return `${compact(t.searches)}+ searches ${where}`;
  if (t.views) return `${compact(t.views)} Wikipedia readers`;
  return "";
}

export function activeTopic() {
  const id = new URLSearchParams(location.search).get("t");
  return (id && topics.find((t) => t.id === id)) || null;
}

export function onTopicChange(fn) {
  onChange = fn;
}

function select(id) {
  const url = new URL(location);
  url.searchParams.delete("c");
  url.searchParams.delete("s");
  id ? url.searchParams.set("t", id) : url.searchParams.delete("t");
  history.pushState(null, "", url);
  renderTrending();
  onChange();
  if (id) root.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
}

addEventListener("popstate", () => {
  renderTrending();
  onChange();
});

function card(t, on) {
  const badge = t.kind === "event" ? countdown(t) : "🔥 Trending";
  const soon = t.kind === "event" && daysUntil(t.date) <= 1;
  const b = el("button", { type: "button", className: `trend${on ? " on" : ""}${t.image ? "" : " no-photo"}`, ariaPressed: String(on) }, [
    el("span", { className: `trend-badge${soon ? " soon" : ""}${t.kind === "event" ? "" : " hot"}`, textContent: badge }),
    el("span", { className: "trend-txt" }, [
      el("b", { textContent: `${t.emoji ? `${t.emoji} ` : ""}${t.label}` }),
      el("span", { textContent: subline(t) }),
    ]),
  ]);
  if (t.color) b.style.backgroundColor = t.color;
  if (t.image) {
    const img = el("img", { src: t.image, alt: "", loading: "lazy", decoding: "async" });
    img.referrerPolicy = "no-referrer";
    img.addEventListener("load", () => img.classList.add("loaded"), { once: true });
    img.addEventListener("error", () => {
      img.remove();
      b.classList.add("no-photo");
      if (t.emoji) b.prepend(el("span", { className: "trend-emoji", ariaHidden: "true", textContent: t.emoji }));
    }, { once: true });
    b.prepend(img);
  } else if (t.emoji) {
    b.prepend(el("span", { className: "trend-emoji", ariaHidden: "true", textContent: t.emoji }));
  }
  b.title = `${t.label} · ${subline(t)}`;
  b.onclick = () => select(on ? null : t.id);
  return b;
}

// What's shown above the wall while a topic is picked: when it is, why it's here,
// links to read more, and articles from the search results when we have few photos.
function panel(t) {
  const lines = [];
  if (t.kind === "event") {
    lines.push(`${dayLabel(t.date, { weekday: "long", month: "long", day: "numeric", year: "numeric" })}${t.end ? ` to ${dayLabel(t.end, { weekday: "long", month: "long", day: "numeric" })}` : ""}${t.approx ? " (date depends on the moon)" : ""} · ${countdown(t)}`);
  }
  if (t.searches) lines.push(`Searched ${compact(t.searches)}+ times in the last day on Google in ${(t.geos ?? []).map((g) => (g === "IN" ? "India" : g)).join(" and ")}`);
  if (t.views) lines.push(`Read by ${compact(t.views)} people on Wikipedia yesterday`);
  const photos = t.storyIds?.length ?? 0;
  lines.push(photos ? `${photos} photo${photos > 1 ? "s" : ""} from today's news below` : "No photos in our news feeds yet. Here's the coverage:");

  const links = [];
  if (t.wiki) links.push(el("a", { href: `https://en.wikipedia.org/wiki/${t.wiki}`, target: "_blank", rel: "noopener", textContent: "Wikipedia ↗" }));
  links.push(el("a", { href: `https://news.google.com/search?q=${encodeURIComponent(t.label)}`, target: "_blank", rel: "noopener", textContent: "More coverage ↗" }));

  return el("div", { className: "topic-panel" }, [
    el("div", { className: "topic-head" }, [
      el("h2", { textContent: `${t.emoji ? `${t.emoji} ` : ""}${t.label}` }),
      el("button", { type: "button", className: "caption-toggle", textContent: "× All news", onclick: () => select(null) }),
    ]),
    ...lines.map((l) => el("p", { textContent: l })),
    t.news?.length > 0 && photos < 4
      ? el(
          "div",
          { className: "topic-news" },
          t.news.map((n) => {
            const a = el("a", { href: n.link, target: "_blank", rel: "noopener" }, [
              n.image ? Object.assign(el("img", { src: n.image, alt: "", loading: "lazy" }), { referrerPolicy: "no-referrer" }) : null,
              el("span", {}, [el("b", { textContent: n.source }), el("span", { textContent: n.title })]),
            ]);
            return a;
          }),
        )
      : null,
    el("p", { className: "topic-links" }, links),
  ]);
}

export function renderTrending() {
  if (!topics.length) {
    root.hidden = true;
    document.body.classList.remove("topic-on");
    return;
  }
  const active = activeTopic();
  root.hidden = false;
  // While a topic is picked, its photos follow straight on from the strip.
  document.body.classList.toggle("topic-on", Boolean(active));
  root.replaceChildren(
    el("div", { className: "trend-head" }, [
      el("span", { className: "mood-label", textContent: "🔥 Trending & coming up" }),
      el("span", { className: "trend-note" }, ["Tap a topic to see its photos · ", el("a", { href: "calendar.html", textContent: "Full calendar →" })]),
      el("time", { className: "clock trend-clock" }, [el("span", { className: "clock-day" }), el("span", { className: "clock-time" })]),
    ]),
    el("div", { className: "trend-row" }, topics.map((t) => card(t, t === active))),
    ...(active ? [panel(active)] : []),
  );
  paintClocks();
}

export async function loadTrending() {
  try {
    const res = await fetch("data/trending.json", { cache: "no-cache" });
    const data = await res.json();
    // Drop events that have finished in the reader's time zone since the last build.
    topics = (data.topics ?? []).filter((t) => t.kind !== "event" || daysUntil(t.end ?? t.date) >= 0);
  } catch {
    topics = [];
  }
  renderTrending();
  return topics;
}

// Live clock: "Thu, Oct 30  9:57 PM", ticking on the minute. It sits in the header,
// and on phones, where the header is full, at the head of the trending strip.
function paintClocks(now = new Date()) {
  for (const c of document.querySelectorAll(".clock")) {
    c.dateTime = now.toISOString();
    c.querySelector(".clock-day").textContent = now.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
    c.querySelector(".clock-time").textContent = now.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
    c.title = now.toLocaleString(undefined, { dateStyle: "full", timeStyle: "short" });
  }
}

let shownDay = new Date().getDate();
function tick() {
  const now = new Date();
  // Past midnight, "Tomorrow" has become "Today".
  if (now.getDate() !== shownDay) {
    shownDay = now.getDate();
    renderTrending();
  }
  paintClocks(now);
  setTimeout(tick, 60000 - (now.getSeconds() * 1000 + now.getMilliseconds()) + 50);
}
tick();
