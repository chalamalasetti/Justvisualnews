// The news map: each country that today's photos are about gets a bubble showing
// its newest picture, sized by how many pictures there are. Tap one to see them all.

const map = document.getElementById("map");
const land = document.getElementById("land");
const pins = document.getElementById("pins");
const places = document.getElementById("places");
const panel = document.getElementById("panel");
const panelTitle = document.getElementById("panelTitle");
const panelGrid = document.getElementById("panelGrid");
const summary = document.getElementById("mapSummary");
const thenNow = document.getElementById("thenNow");
const thenNowRow = document.getElementById("thenNowRow");

// Earlier days' photos per country, filled in by load() if history.json exists.
let pastDays = [];

// Shorter, friendlier names than the atlas uses.
const LABELS = {
  "United States of America": "United States",
  "United Kingdom": "UK",
  "Dem. Rep. Congo": "DR Congo",
  "Bosnia and Herz.": "Bosnia",
  "Dominican Rep.": "Dominican Republic",
  "S. Sudan": "South Sudan",
  "Palestine": "Gaza & West Bank",
};
const label = (name) => LABELS[name] ?? name;
const cssUrl = (u) => `url(${JSON.stringify(u)})`;

function el(tag, props = {}, children = []) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

function svg(tag, attrs) {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  return node;
}

const dayLabel = (date) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString(undefined, { day: "numeric", month: "short" });

// One photo per earlier day for this country, newest first, ending with "Now".
function renderThenNow(name, stories) {
  const past = pastDays.slice(1).filter((d) => d.places?.[name]?.length);
  thenNow.hidden = past.length === 0;
  if (!past.length) return;
  const card = (photo, text) => {
    const img = el("img", { src: photo.image, alt: photo.title, loading: "lazy", decoding: "async" });
    img.referrerPolicy = "no-referrer";
    const a = el("a", { className: "then-card", href: photo.link, target: "_blank", rel: "noopener", title: photo.title }, [
      img,
      el("span", { className: "when", textContent: text }),
    ]);
    if (photo.color) a.style.backgroundColor = photo.color;
    img.addEventListener("error", () => a.remove(), { once: true });
    return a;
  };
  thenNowRow.replaceChildren(
    card(stories[0], "Now"),
    ...past.map((d) => card(d.places[name][0], dayLabel(d.date))),
  );
  thenNowRow.scrollLeft = 0;
}

function openPlace(name, stories) {
  renderThenNow(name, stories);
  panelTitle.textContent = `${label(name)} · ${stories.length} photo${stories.length === 1 ? "" : "s"}`;
  panelGrid.replaceChildren(
    ...stories.map((s) => {
      const img = el("img", { src: s.image, alt: s.title, loading: "lazy", decoding: "async" });
      img.referrerPolicy = "no-referrer";
      img.addEventListener("error", () => a.remove(), { once: true });
      img.addEventListener("load", () => img.naturalWidth < 60 && a.remove(), { once: true });
      const a = el("a", { href: `./?s=${encodeURIComponent(s.id)}`, className: "place-photo", title: s.title }, [
        img,
        el("span", { className: "badge", textContent: s.source }),
      ]);
      return a;
    }),
  );
  panel.hidden = false;
  document.querySelectorAll(".pin[aria-pressed=true]").forEach((p) => p.setAttribute("aria-pressed", "false"));
  document.querySelector(`.pin[data-place="${CSS.escape(name)}"]`)?.setAttribute("aria-pressed", "true");
  panel.querySelector(".close").focus({ preventScroll: true });
  const url = new URL(location);
  url.searchParams.set("p", name);
  history.replaceState(null, "", url);
}

function closePanel() {
  panel.hidden = true;
  document.querySelectorAll(".pin[aria-pressed=true]").forEach((p) => p.setAttribute("aria-pressed", "false"));
  const url = new URL(location);
  url.searchParams.delete("p");
  history.replaceState(null, "", url);
}

document.getElementById("panelClose").onclick = closePanel;
addEventListener("keydown", (e) => e.key === "Escape" && !panel.hidden && closePanel());

async function load() {
  const [world, news] = await Promise.all([
    fetch("map/world.json").then((r) => r.json()),
    fetch("data/news.json", { cache: "no-cache" }).then((r) => r.json()),
    fetch("data/history.json", { cache: "no-cache" })
      .then((r) => (r.ok ? r.json() : { days: [] }))
      .then((h) => (pastDays = h.days ?? []))
      .catch(() => {}),
  ]);

  const byPlace = new Map();
  for (const s of news.stories ?? []) {
    if (!s.place) continue;
    if (!byPlace.has(s.place)) byPlace.set(s.place, []);
    byPlace.get(s.place).push(s);
  }
  const max = Math.max(1, ...[...byPlace.values()].map((v) => v.length));
  const total = [...byPlace.values()].reduce((n, v) => n + v.length, 0);
  summary.textContent = `· ${total} photos from ${byPlace.size} countries`;

  land.setAttribute("viewBox", `0 0 ${world.width} ${world.height}`);
  map.style.aspectRatio = `${world.width} / ${world.height}`;
  land.replaceChildren(
    ...world.countries.map((c) => {
      const n = byPlace.get(c.name)?.length ?? 0;
      const p = svg("path", { d: c.d, class: n ? "lit" : "" });
      if (n) p.style.setProperty("--heat", (0.25 + 0.75 * Math.sqrt(n / max)).toFixed(2));
      return p;
    }),
  );

  const where = Object.fromEntries(world.countries.map((c) => [c.name, c]));
  // Draw small bubbles last so they sit on top of big neighbours.
  const ranked = [...byPlace.entries()].filter(([name]) => where[name]).sort((a, b) => b[1].length - a[1].length);
  pins.replaceChildren(
    ...ranked.map(([name, stories]) => {
      const c = where[name];
      // Size as a share of the map's width, so bubbles shrink with the map on phones.
      const size = (2.6 + 4 * Math.sqrt(stories.length / max)).toFixed(2);
      const pin = el("button", {
        type: "button",
        className: "pin",
        ariaLabel: `${label(name)}: ${stories.length} photos`,
        title: `${label(name)} · ${stories.length}`,
        onclick: () => openPlace(name, stories),
      }, [el("span", { className: "count", textContent: stories.length })]);
      pin.dataset.place = name;
      pin.setAttribute("aria-pressed", "false");
      pin.style.cssText = `left:${(c.x / world.width) * 100}%;top:${(c.y / world.height) * 100}%;--size:${size}%`;
      pin.style.backgroundImage = cssUrl(stories[0].image);
      return pin;
    }),
  );

  places.replaceChildren(
    ...ranked.slice(0, 24).map(([name, stories]) =>
      el("button", { type: "button", onclick: () => openPlace(name, stories) }, [
        el("span", { className: "lbl", textContent: label(name) }),
        el("span", { className: "n", textContent: stories.length }),
      ]),
    ),
  );

  const asked = new URLSearchParams(location.search).get("p");
  if (asked && byPlace.has(asked)) openPlace(asked, byPlace.get(asked));
}

load().catch((e) => {
  console.error("Could not draw the map", e);
  document.getElementById("hint").textContent = "The map couldn't load. Try again in a minute.";
});
