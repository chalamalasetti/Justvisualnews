// My places: news and weather for each place the reader follows, anywhere in
// the world. The list lives in localStorage (places-lib.js); each place's report
// comes from /api/place, and the day's big photo stories about it from the main
// feed. Stories since the reader's last look are tagged NEW.

import { sky } from "./local-advice.js";
import { newsCard } from "./news-card.js";
import { TAGS, tagOf, placeId, suggestTag, loadPlaces, savePlaces, addPlace, removePlace, movePlace, markSeen, isNew, fromMainFeed, mergeStories, reportQuery, MAX_PLACES } from "./places-lib.js";

const $ = (id) => document.getElementById(id);
const SHOW = 12;

function el(tag, props = {}, children = []) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter((c) => c != null && c !== false));
  return node;
}

const flag = (cc) => (/^[A-Z]{2}$/.test(cc ?? "") ? String.fromCodePoint(...[...cc].map((c) => 0x1f1a5 + c.charCodeAt(0))) : "📍");
const localTime = (tz) => {
  try {
    return new Date().toLocaleTimeString([], { timeZone: tz, hour: "numeric", minute: "2-digit" });
  } catch {
    return null;
  }
};
// Each tag gets its own postcard colours.
const TAG_HUE = { home: 28, country: 190, college: 265, family: 340, work: 215, trip: 160, curious: 45 };

let places = loadPlaces();
// When the reader last looked at each place before this visit, fixed for the visit.
const since = new Map();
places = places.map((p) => {
  const next = markSeen(p);
  since.set(placeId(p), next.prevSeen);
  return next;
});
savePlaces(places);

let mainFeed = null;
const mainStories = () =>
  (mainFeed ??= fetch("data/news.json", { cache: "no-cache" })
    .then((r) => r.json())
    .then((b) => b.stories ?? [])
    .catch(() => []));

// Reports are kept for the visit, so reordering doesn't fetch everything again.
const reports = new Map();
const reportFor = (p) => {
  const id = placeId(p);
  if (!reports.has(id)) {
    reports.set(
      id,
      fetch(`/api/place?${reportQuery(p)}`)
        .then(async (r) => {
          const body = await r.json();
          if (!r.ok) throw new Error(body.error || "Something went wrong");
          return body;
        })
        .catch((e) => {
          reports.delete(id);
          return { error: e.message === "Failed to fetch" ? "You seem to be offline." : e.message };
        }),
    );
  }
  return reports.get(id);
};

// --- Postcards along the top -----------------------------------------------

function postcard(p, i) {
  const [tag, icon, label] = tagOf(p.tag);
  const card = el("a", { className: "pl-pc", href: `#place-${i}` });
  card.style.setProperty("--h", TAG_HUE[tag] ?? 45);
  card.append(
    el("span", { className: "pl-pc-tag", textContent: `${icon} ${label}` }),
    el("b", { className: "pl-pc-name", textContent: p.name }),
    el("span", { className: "pl-pc-wx", textContent: p.kind === "country" ? flag(p.cc) : " " }),
    el("span", { className: "pl-pc-new", hidden: true }),
  );
  return card;
}

function fillPostcard(card, p, r, fresh) {
  const w = r.weather;
  if (w && p.kind !== "country") card.querySelector(".pl-pc-wx").textContent = `${sky(w.code, w.isDay).icon} ${w.temp}°${w.unit}`;
  const n = card.querySelector(".pl-pc-new");
  n.hidden = !fresh;
  n.textContent = `${fresh} new`;
}

// --- One place ---------------------------------------------------------------

function weatherLine(p, r) {
  const w = r.weather;
  // A country's middle is no place to read the weather.
  if (!w || p.kind === "country") return null;
  const s = sky(w.code, w.isDay);
  const time = localTime(w.timezone);
  return el("p", { className: "pl-wx" }, [
    el("span", { className: "pl-wx-big", textContent: `${s.icon} ${w.temp}°${w.unit}` }),
    el("span", { textContent: ` ${s.label}${w.hi != null ? ` · high ${w.hi}° low ${w.lo}°` : ""}${w.rain ? ` · ${w.rain}% rain` : ""}${time ? ` · ${time} there` : ""}` }),
  ]);
}

function section(p, i) {
  const [, icon, label] = tagOf(p.tag);
  const where = p.kind === "country" ? null : [p.region !== p.name ? p.region : null, p.country].filter(Boolean).join(", ");
  const head = el("header", { className: "pl-head" }, [
    el("div", { className: "pl-title" }, [
      el("span", { className: "pl-flag", textContent: flag(p.cc), ariaHidden: "true" }),
      el("div", {}, [
        el("h2", { textContent: p.name }),
        el("p", { className: "pl-meta" }, [`${icon} ${label}`, where ? ` · ${where}` : "", el("span", { className: "pl-count" })]),
      ]),
    ]),
    el("div", { className: "pl-actions" }, [
      p.zip ? el("a", { className: "chip", href: `local.html?zip=${p.zip}`, textContent: "Full weather" }) : null,
      el("button", { type: "button", className: "chip", ariaLabel: `Move ${p.name} up`, textContent: "↑", disabled: i === 0, onclick: () => update(movePlace(places, p, -1)) }),
      el("button", { type: "button", className: "chip", ariaLabel: `Move ${p.name} down`, textContent: "↓", disabled: i === places.length - 1, onclick: () => update(movePlace(places, p, 1)) }),
      el("button", { type: "button", className: "chip", ariaLabel: `Stop following ${p.name}`, textContent: "×", onclick: () => update(removePlace(places, p)) }),
    ]),
  ]);
  const body = el("div", { className: "pl-body" }, [el("div", { className: "lc-loading" }, [el("div", { className: "skeleton" })])]);
  return { node: el("section", { className: "pl-place", id: `place-${i}` }, [head, body]), head, body };
}

function fill({ head, body }, p, r, main) {
  if (r.error) {
    body.replaceChildren(el("p", { className: "empty", textContent: `${p.name} isn't loading right now: ${r.error}` }));
    return 0;
  }
  const after = since.get(placeId(p)) ?? Date.now();
  const all = mergeStories(fromMainFeed(p, r.mapCountry, main), r.news ?? []);
  // What's new since the last look goes first.
  const stories = [...all.filter((s) => isNew(s, after)), ...all.filter((s) => !isNew(s, after))];
  const fresh = stories.filter((s) => isNew(s, after)).length;
  head.querySelector(".pl-count").textContent = fresh ? ` · ${fresh} new since your last look` : stories.length ? " · nothing new since your last look" : "";
  const wall = el("div", { className: "wall lc-wall" }, stories.slice(0, SHOW).map((s, j) => newsCard(s, j, { fresh: isNew(s, after) })));
  const more =
    stories.length > SHOW
      ? el("button", {
          type: "button",
          className: "chip pl-more",
          textContent: `Show all ${stories.length}`,
          onclick: (e) => {
            wall.append(...stories.slice(SHOW).map((s, j) => newsCard(s, j, { fresh: isNew(s, after) })));
            e.target.remove();
          },
        })
      : null;
  body.replaceChildren(
    weatherLine(p, r),
    stories.length ? wall : el("p", { className: "empty", textContent: `No stories about ${p.name} in the last week. A bigger place nearby may have more.` }),
    more,
  );
  return fresh;
}

// --- Page ------------------------------------------------------------------

async function render() {
  const cards = $("cards");
  if (!places.length) {
    cards.hidden = true;
    $("report").replaceChildren();
    openAdder(false);
    return;
  }
  const pcs = places.map(postcard);
  cards.replaceChildren(...pcs, el("button", { type: "button", className: "pl-pc pl-pc-add", onclick: () => openAdder(true) }, [el("b", { textContent: "+" }), el("span", { textContent: places.length >= MAX_PLACES ? "List full" : "Add a place" })]));
  cards.hidden = false;
  const parts = places.map(section);
  $("report").replaceChildren(
    ...parts.map((x) => x.node),
    el("p", { className: "lc-credit" }, [
      "Weather and place search from ", el("a", { href: "https://open-meteo.com/", target: "_blank", rel: "noopener", textContent: "Open-Meteo" }),
      ". News found by Bing News and Google News, plus the day's photos from our own sources. Every photo belongs to the outlet named on it.",
    ]),
  );
  const main = await mainStories();
  await Promise.all(
    places.map(async (p, i) => {
      const r = await reportFor(p);
      if (!parts[i].node.isConnected) return;
      const fresh = fill(parts[i], p, r, main);
      fillPostcard(pcs[i], p, r, fresh);
    }),
  );
}

function update(next) {
  places = next;
  savePlaces(places);
  render();
}

// --- Adding a place ----------------------------------------------------------

let chosenTag = null;
function paintTags() {
  $("tagRow").replaceChildren(
    el("span", { className: "brief-label", textContent: "This is my" }),
    ...TAGS.map(([id, icon, label]) =>
      el("button", {
        type: "button",
        className: `follow-chip${chosenTag === id ? " on" : ""}`,
        role: "radio",
        ariaChecked: String(chosenTag === id),
        textContent: `${icon} ${label}`,
        onclick: () => {
          chosenTag = chosenTag === id ? null : id;
          paintTags();
        },
      }),
    ),
  );
}

function openAdder(closable) {
  $("adder").hidden = false;
  $("adderClose").hidden = !closable;
  const full = places.length >= MAX_PLACES;
  $("adderTitle").textContent = places.length ? "Add a place" : "Your places, in pictures";
  $("adderLead").textContent = full
    ? `You're following ${MAX_PLACES} places, the most there's room for. Remove one to add another.`
    : places.length
      ? "Anywhere in the world: a town, a city or a whole country."
      : "Follow a hometown, home country, college town or next trip, anywhere in the world. Each time you come back you'll see what's new there.";
  $("findForm").hidden = full;
  $("tagRow").hidden = full;
  paintTags();
  if (!full) $("findInput").focus();
  $("adder").scrollIntoView({ block: "start" });
}

function closeAdder() {
  $("adder").hidden = true;
  $("results").replaceChildren();
  $("findInput").value = "";
}

let finding = 0;
async function find(q) {
  const mine = ++finding;
  $("results").replaceChildren(el("li", { className: "lc-sub", textContent: "Looking…" }));
  let found = [];
  let error = null;
  try {
    const res = await fetch(`/api/place?find=${encodeURIComponent(q)}`);
    const body = await res.json();
    if (!res.ok) throw new Error(body.error || "Something went wrong");
    found = body.places ?? [];
  } catch (e) {
    error = e.message === "Failed to fetch" ? "You seem to be offline." : e.message;
  }
  if (mine !== finding) return;
  if (error || !found.length) {
    $("results").replaceChildren(el("li", { className: "lc-sub", textContent: error ?? `Couldn't find "${q}". Try the town's name on its own, or a country.` }));
    return;
  }
  $("results").replaceChildren(
    ...found.map((p) => {
      const following = places.some((x) => placeId(x) === placeId(p));
      return el("li", {}, [
        el("button", { type: "button", className: "pl-result", onclick: () => pick(p) }, [
          el("span", { className: "pl-flag", textContent: flag(p.cc), ariaHidden: "true" }),
          el("span", {}, [el("b", { textContent: p.name }), el("small", { textContent: p.kind === "country" ? " Country" : ` ${[p.region, p.country].filter(Boolean).join(", ")}` })]),
          el("span", { className: "pl-result-go", textContent: following ? "✓ Following" : "+ Follow" }),
        ]),
      ]);
    }),
  );
}

function pick(p) {
  const next = addPlace(places, p, chosenTag ?? suggestTag(p, places));
  if (!next) return openAdder(true);
  const id = placeId(p);
  since.set(id, since.get(id) ?? Date.now());
  chosenTag = null;
  closeAdder();
  update(next);
  const i = places.findIndex((x) => placeId(x) === id);
  requestAnimationFrame(() => $(`place-${i}`)?.scrollIntoView({ behavior: "smooth", block: "start" }));
}

$("findForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const q = $("findInput").value.trim();
  if (q.length >= 2) find(q);
});
$("addBtn").onclick = () => openAdder(places.length > 0);
$("adderClose").onclick = closeAdder;

// Same headline (Aa) setting as the rest of the site.
function setCaptions(on, save) {
  document.body.classList.toggle("captions", on);
  $("captionToggle").setAttribute("aria-pressed", on);
  if (save) {
    try {
      localStorage.setItem("headlines", on ? "1" : "0");
    } catch {}
  }
}
$("captionToggle").onclick = () => setCaptions(!document.body.classList.contains("captions"), true);
let headlines = null;
try {
  headlines = localStorage.getItem("headlines");
} catch {}
setCaptions(headlines !== "0");

render();
// places.html?find=Lisbon opens the search with that place, for links from elsewhere.
const q = new URLSearchParams(location.search).get("find");
if (q) {
  openAdder(places.length > 0);
  $("findInput").value = q;
  find(q);
}
