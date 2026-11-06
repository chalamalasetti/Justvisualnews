// Renders public/data/news.json as a wall of pictures with headlines under them.
// The Aa button hides headlines; they're always in alt text for screen readers.

import { isVeiled, veil } from "./calm.js";
import { LANGS, lang, setLang, t, apply as applyLang, translatedLink } from "./i18n.js";
import { showVotes, loadVotes } from "./votes.js";
import { loadPlaces, tagOf } from "./places-lib.js";
import { loadTrending, activeTopic, onTopicChange, renderTrending } from "./trending.js";

const ICONS = {
  all: "✦",
  world: "🌍",
  business: "📈",
  tech: "💻",
  science: "🔭",
  sport: "⚽",
  nature: "🌿",
  culture: "🎭",
  travel: "✈️",
  food: "🍜",
  good: "🌱",
};

const wall = document.getElementById("wall");
const hero = document.getElementById("hero");
const updated = document.getElementById("updated");
const cats = document.getElementById("cats");
const empty = document.getElementById("empty");
const viewer = document.getElementById("viewer");
const viewerImg = document.getElementById("viewerImg");
const viewerMeta = document.getElementById("viewerMeta");
const viewerTitle = document.getElementById("viewerTitle");
const viewerRevised = document.getElementById("viewerRevised");
const viewerLink = document.getElementById("viewerLink");
const viewerCount = document.getElementById("viewerCount");
const ambient = document.getElementById("ambient");
const captionToggle = document.getElementById("captionToggle");
const shareBtn = document.getElementById("share");
const toast = document.getElementById("toast");
const themeToggle = document.getElementById("themeToggle");
const status = document.getElementById("status");
const mood = document.getElementById("mood");
const moreLike = document.getElementById("moreLike");
const moreLikeRow = document.getElementById("moreLikeRow");
const moodStrip = document.getElementById("moodStrip");
const viewerTranslate = document.getElementById("viewerTranslate");
const langPick = document.getElementById("langPick");

langPick.replaceChildren(...Object.entries(LANGS).map(([code, name]) => new Option(name, code, false, code === lang)));
langPick.onchange = () => {
  setLang(langPick.value);
  renderCats(categories);
  renderWall();
};
applyLang();

// The Local card shows the reader's own town and temperature once they've set a zip.
try {
  const local = JSON.parse(localStorage.getItem("localCard") || "null");
  if (local?.city) {
    const card = document.getElementById("localCard");
    card.querySelector(".f-ico").textContent = local.icon || "📍";
    card.querySelector(".f-txt b").dataset.name = "Local";
    card.querySelector(".f-txt b").textContent = Number.isFinite(local.temp) ? `${local.temp}° ${local.city}` : local.city;
    card.querySelector(".f-txt b").removeAttribute("data-i18n");
    card.querySelector(".f-new")?.remove();
  }
} catch {}

// The My places card names the reader's places once they've added some.
{
  const mine = loadPlaces();
  if (mine.length) {
    const card = document.getElementById("placesCard");
    card.querySelector(".f-ico").textContent = tagOf(mine[0].tag)[1];
    card.querySelector(".f-txt span").textContent = mine.map((p) => p.name).join(" · ");
    card.querySelector(".f-new")?.remove();
  }
}

let stories = [];
let visible = [];
let current = -1;
let updatedAt = null;
let categories = [];
let direction = 1;
let wallStale = false;
// Pictures that failed to load; they're hidden everywhere until the next refresh.
const broken = new Set();

const NEW_MS = 60 * 60 * 1000;

function ago(iso) {
  if (!iso) return "";
  const mins = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (mins < 60) return `${Math.max(mins, 1)}m`;
  if (mins < 1440) return `${Math.round(mins / 60)}h`;
  return `${Math.round(mins / 1440)}d`;
}

// A steady colour per source, used for the little dot on each badge.
function sourceColor(name) {
  let h = 0;
  for (const ch of name ?? "") h = (h * 31 + ch.charCodeAt(0)) % 360;
  return `hsl(${h} 85% 62%)`;
}

const cssUrl = (u) => `url(${JSON.stringify(u)})`;

function el(tag, props = {}, children = []) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

function renderCats(categories) {
  const params = new URLSearchParams(location.search);
  const active = params.get("c") || (params.get("t") ? "" : "all");
  cats.replaceChildren(
    ...["all", ...categories].map((c) =>
      el("button", {
        type: "button",
        title: c,
        ariaLabel: c,
        ariaPressed: String(c === active),
        onclick: () => {
          const url = new URL(location);
          c === "all" ? url.searchParams.delete("c") : url.searchParams.set("c", c);
          url.searchParams.delete("t");
          history.replaceState(null, "", url);
          renderTrending();
          renderCats(categories);
          renderWall();
        },
      }, [
        el("span", { className: "ico", textContent: ICONS[c] ?? "•", ariaHidden: "true" }),
        el("span", { className: "lbl", textContent: t(c, c === "good" ? "Good news" : c) }),
      ]),
    ),
  );
}

// Wall tiles are at most ~400px wide, so ask publishers that support it for a
// smaller copy; the hero and the full-screen viewer keep the big one.
export function thumb(url) {
  return url
    .replace(/(ichef\.bbci\.co\.uk\/(?:ace\/standard|news))\/976\//, "$1/624/")
    .replace(/(ichef\.bbci\.co\.uk\/images\/ic)\/1024x576\//, "$1/640x360/")
    .replace(/([?&])width=1200\b/, (m, sep) => (/[?&]s=[0-9a-f]{16,}/i.test(url) ? m : `${sep}width=700`));
}

function makeTile(s, i, onError) {
  const img = el("img", { src: i === 0 ? s.image : thumb(s.image), alt: s.title, loading: i < 9 ? "eager" : "lazy", decoding: "async" });
  if (i === 0) img.fetchPriority = "high";
  // Reserve the photo's shape so the wall doesn't jump as pictures arrive.
  else if (s.ratio) Object.assign(img, { width: 600, height: Math.round(600 * Math.min(Math.max(s.ratio, 0.4), 1.8)) });
  img.referrerPolicy = "no-referrer";
  img.addEventListener("load", () => img.classList.add("loaded"), { once: true });
  img.addEventListener("error", () => {
    broken.add(s.id);
    onError();
  }, { once: true });
  // Some publishers answer with a 1-pixel spacer instead of an error.
  img.addEventListener("load", () => {
    if (img.naturalWidth > 0 && img.naturalWidth < 60) {
      broken.add(s.id);
      onError();
    }
  }, { once: true });
  const badge = el("span", { className: "badge", textContent: `${s.source} · ${ago(s.published)}` });
  badge.style.setProperty("--src", sourceColor(s.source));
  const fresh = s.published && Date.now() - Date.parse(s.published) < NEW_MS;
  const tile = el("button", { className: "tile", type: "button", onclick: () => open(i) }, [
    img,
    el("span", { className: "cap", textContent: s.title }),
    badge,
    ...(fresh && i > 0 ? [el("span", { className: "new", textContent: "NEW" })] : []),
  ]);
  if (isVeiled(s)) {
    tile.classList.add("veiled");
    tile.append(veil(s, () => tile.classList.remove("veiled")));
  }
  tile.style.animationDelay = `${Math.min(i, 12) * 40}ms`;
  if (s.color) tile.style.backgroundColor = s.color;
  return tile;
}

function renderSkeletons() {
  const heights = [220, 340, 260, 300, 200, 360, 240, 280, 320, 210, 300, 250];
  wall.replaceChildren(...heights.map((h) => el("div", { className: "skeleton", style: `height:${h}px` })));
}

// The day's news as a ribbon of colour: one slice per photo, oldest on the left.
function renderMood() {
  const since = Date.now() - 24 * 60 * 60 * 1000;
  const slices = visible
    .filter((s) => s.color && s.published && Date.parse(s.published) > since)
    .sort((a, b) => a.published.localeCompare(b.published));
  mood.classList.remove("pending");
  mood.hidden = slices.length < 12;
  moodStrip.replaceChildren(
    ...slices.map((s) =>
      el("span", {
        title: `${s.source} · ${ago(s.published)} ago`,
        style: `background:${s.color}`,
        onclick: () => open(visible.indexOf(s)),
      }),
    ),
  );
}

function renderWall() {
  const c = new URLSearchParams(location.search).get("c");
  // A trending topic picked in the strip shows only its photos, in the order the topic lists them.
  const topic = activeTopic();
  const byId = topic && new Map(stories.map((s) => [s.id, s]));
  visible = topic
    ? topic.storyIds.map((id) => byId.get(id)).filter((s) => s && !broken.has(s.id))
    : stories.filter((s) => !broken.has(s.id) && (!c || (c === "good" ? s.good : s.category === c)));
  empty.hidden = visible.length > 0 || Boolean(topic);
  status.textContent = `${visible.length} pictures${topic ? ` about ${topic.label}` : c ? ` in ${c}` : ""}`;
  renderMood();

  const [top, ...rest] = visible;
  hero.hidden = !top;
  if (top) {
    // A broken hero picture drops that story and lets the next one take its place.
    const drop = () => renderWall();
    const glow = el("div", { className: "glow", ariaHidden: "true" });
    glow.style.backgroundImage = cssUrl(top.image);
    const tile = makeTile(top, 0, drop);
    tile.append(el("span", { className: "kicker", textContent: topic ? `${topic.emoji ?? "🔥"} ${topic.label}` : c ? `${t("topStory", "Top")} · ${t(c, c)}` : t("topStory", "Top story") }));
    hero.replaceChildren(glow, tile);
  } else {
    hero.replaceChildren();
  }

  // Build the wall a page at a time as you scroll: hundreds of tiles at once
  // made the first load slow on phones.
  shown = 0;
  wall.replaceChildren(sentinel);
  more(rest);
}

const PAGE = 36;
let shown = 0;
let restOfWall = [];
const sentinel = el("div", { className: "wall-more", ariaHidden: "true" });

function more(rest = restOfWall) {
  restOfWall = rest;
  const page = rest.slice(shown, shown + PAGE);
  sentinel.before(
    ...page.map((s, j) => {
      const tile = makeTile(s, shown + j + 1, () => {
        tile.remove();
        visible = visible.filter((v) => v !== s);
      });
      return tile;
    }),
  );
  shown += page.length;
}

new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && shown < restOfWall.length && more(), {
  rootMargin: "1200px 0px",
}).observe(sentinel);

function renderUpdated() {
  updated.hidden = !updatedAt;
  if (updatedAt) updated.textContent = `Updated ${ago(updatedAt)} ago`;
}

function open(i) {
  if (!visible.length) return viewer.close();
  direction = i < current ? -1 : 1;
  current = (i + visible.length) % visible.length;
  const s = visible[current];
  viewerImg.src = s.image;
  viewerImg.alt = s.title;
  viewerImg.classList.remove("swap");
  void viewerImg.offsetWidth; // restart the fade for each new picture
  viewerImg.classList.add("swap");
  ambient.style.backgroundImage = cssUrl(s.image);
  const figure = viewerImg.closest("figure");
  figure.classList.toggle("veiled", isVeiled(s));
  figure.querySelector(".veil")?.remove();
  if (isVeiled(s)) figure.prepend(veil(s, () => figure.classList.remove("veiled")));
  viewerMeta.textContent = `${ICONS[s.category] ?? ""} ${s.source} · ${ago(s.published)}`;
  viewerCount.textContent = `${current + 1} / ${visible.length}`;
  viewerTitle.textContent = s.title;
  // A corrections note when the publisher changed the headline after we first showed it.
  viewerRevised.hidden = !s.revised;
  if (s.revised) viewerRevised.textContent = `Headline updated by ${s.source} ${ago(s.revised.at)} ago. It was: “${s.revised.was}”`;
  viewerLink.href = s.link;
  const translated = translatedLink(s.link);
  viewerTranslate.hidden = !translated;
  if (translated) viewerTranslate.href = translated;
  renderRelated(s);
  showVotes(s);
  preload(visible[(current + 1) % visible.length], visible[(current - 1 + visible.length) % visible.length]);
  if (s.id) {
    const url = new URL(location);
    url.searchParams.set("s", s.id);
    history.replaceState(null, "", url);
  }
  if (!viewer.open) viewer.showModal();
}

// Warm the cache for the neighbours so swiping feels instant.
function preload(...list) {
  for (const s of list) if (s && !broken.has(s.id)) new Image().src = s.image;
}

const STOP = new Set("after about again against among amid being could their there these those under where which while with from into over says said will have been this that what when your more than other they them were also just still first last year years week today news live".split(" "));
const words = (t) => new Set((t.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? []).filter((w) => !STOP.has(w)));

// Up to six other photos most like this one: same country, shared headline words, same section.
export function related(s, pool, n = 6) {
  const mine = words(s.title);
  return pool
    .filter((o) => o !== s && !broken.has(o.id))
    .map((o) => {
      let score = 0;
      if (s.place && o.place === s.place) score += 3;
      for (const w of words(o.title)) if (mine.has(w)) score += 2;
      if (o.category === s.category) score += 1;
      return { o, score };
    })
    .filter((x) => x.score >= 3)
    .sort((a, b) => b.score - a.score)
    .slice(0, n)
    .map((x) => x.o);
}

function renderRelated(s) {
  const list = related(s, visible);
  moreLike.hidden = list.length === 0;
  moreLikeRow.replaceChildren(
    ...list.map((o) => {
      const img = el("img", { src: o.image, alt: "", loading: "lazy", decoding: "async" });
      img.referrerPolicy = "no-referrer";
      const b = el("button", { type: "button", className: "more-card", ariaLabel: o.title, title: o.title, onclick: () => open(visible.indexOf(o)) }, [img]);
      if (o.color) b.style.backgroundColor = o.color;
      img.addEventListener("error", () => b.remove(), { once: true });
      return b;
    }),
  );
  moreLikeRow.scrollLeft = 0;
}

// On the live site /s/<id> gives a preview card with this photo; locally fall back to ?s=<id>.
function shareUrl(s) {
  const local = ["localhost", "127.0.0.1"].includes(location.hostname) || location.protocol === "file:";
  return local || !s.id ? `${location.origin}${location.pathname}?s=${s.id ?? ""}` : `${location.origin}/s/${s.id}`;
}

let toastTimer;
function showToast(msg) {
  toast.textContent = msg;
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (toast.hidden = true), 2000);
}

shareBtn.onclick = async () => {
  const s = visible[current];
  if (!s) return;
  const url = shareUrl(s);
  if (navigator.share) {
    try {
      await navigator.share({ title: s.title, text: `${s.title} (${s.source})`, url });
    } catch {}
    return;
  }
  try {
    await navigator.clipboard.writeText(url);
    showToast("Link copied");
  } catch {
    prompt("Copy this link", url);
  }
};

document.getElementById("prev").onclick = () => open(current - 1);
document.getElementById("next").onclick = () => open(current + 1);
document.getElementById("close").onclick = () => viewer.close();
viewer.addEventListener("close", () => {
  const url = new URL(location);
  url.searchParams.delete("s");
  history.replaceState(null, "", url);
});
viewerImg.onclick = () => open(current + 1);
// If a picture won't load in the viewer, forget it and move on in the same direction.
viewerImg.onerror = () => {
  const s = visible[current];
  if (!s) return;
  broken.add(s.id);
  wallStale = true;
  visible = visible.filter((v) => v !== s);
  open(direction < 0 ? current - 1 : current);
};
viewer.addEventListener("close", () => {
  if (wallStale) renderWall();
  wallStale = false;
});

viewer.addEventListener("keydown", (e) => {
  if (e.key === "ArrowRight") open(current + 1);
  if (e.key === "ArrowLeft") open(current - 1);
});

// Swipe left/right for the next or previous photo, down to close. Swipes that
// start in the "more like this" row scroll that row instead.
let touch = null;
viewer.addEventListener("touchstart", (e) => {
  touch = e.target.closest(".more-row") ? null : { x: e.touches[0].clientX, y: e.touches[0].clientY };
}, { passive: true });
viewer.addEventListener("touchmove", (e) => {
  if (!touch) return;
  const dy = e.touches[0].clientY - touch.y;
  if (dy > 0 && Math.abs(dy) > Math.abs(e.touches[0].clientX - touch.x)) {
    viewerImg.style.transform = `translateY(${dy * 0.6}px) scale(${Math.max(0.85, 1 - dy / 1500)})`;
    viewerImg.style.opacity = String(Math.max(0.4, 1 - dy / 500));
  }
}, { passive: true });
viewer.addEventListener("touchend", (e) => {
  if (!touch) return;
  const dx = e.changedTouches[0].clientX - touch.x;
  const dy = e.changedTouches[0].clientY - touch.y;
  viewerImg.style.transform = viewerImg.style.opacity = "";
  if (dy > 90 && dy > Math.abs(dx)) viewer.close();
  else if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) open(current + (dx < 0 ? 1 : -1));
  touch = null;
});

// Headlines show by default; only a click on Aa is remembered. The old "captions"
// key was written on every visit, so it can't tell a real choice from the old default.
function setCaptions(on, save) {
  document.body.classList.toggle("captions", on);
  captionToggle.setAttribute("aria-pressed", String(on));
  if (save) {
    try {
      localStorage.setItem("headlines", on ? "1" : "0");
    } catch {}
  }
}

// Light or dark: follows the system until the viewer picks one.
function applyTheme(theme) {
  const dark = theme ? theme === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  themeToggle.textContent = dark ? "☀" : "☾";
  themeToggle.setAttribute("aria-label", dark ? "Switch to light mode" : "Switch to dark mode");
  themeToggle.title = themeToggle.getAttribute("aria-label");
  document.querySelector('meta[name="theme-color"]').content = dark ? "#0b0b0c" : "#f6f5f2";
}

let savedTheme = null;
try {
  savedTheme = localStorage.getItem("theme");
} catch {}
applyTheme(savedTheme);
matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => applyTheme(savedTheme));
themeToggle.onclick = () => {
  savedTheme = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  try {
    localStorage.setItem("theme", savedTheme);
  } catch {}
  applyTheme(savedTheme);
};

captionToggle.onclick = () => setCaptions(!document.body.classList.contains("captions"), true);
let headlines = true;
try {
  headlines = localStorage.getItem("headlines") !== "0";
} catch {}
setCaptions(headlines);

async function load() {
  try {
    const res = await fetch("data/news.json", { cache: "no-cache" });
    const data = await res.json();
    stories = data.stories ?? [];
    broken.clear();
    updatedAt = data.updated ?? null;
    categories = data.categories ?? [];
    renderCats(categories);
  } catch (e) {
    console.error("Could not load news.json", e);
  }
  renderWall();
  renderUpdated();
  openShared();
  loadVotes(stories, (s) => {
    const i = visible.indexOf(s);
    i >= 0 ? open(i) : location.assign(`./?s=${s.id}`);
  });
}

// A shared link (?s=<id>) opens straight onto that photo, once.
let sharedHandled = false;
function openShared() {
  if (sharedHandled) return;
  sharedHandled = true;
  const id = new URLSearchParams(location.search).get("s");
  if (!id) return;
  let i = visible.findIndex((s) => s.id === id);
  if (i === -1 && visible !== stories) {
    const url = new URL(location);
    url.searchParams.delete("c");
    url.searchParams.delete("t");
    history.replaceState(null, "", url);
    renderTrending();
    renderCats(categories);
    renderWall();
    i = visible.findIndex((s) => s.id === id);
  }
  if (i > -1) open(i);
  else {
    const url = new URL(location);
    url.searchParams.delete("s");
    history.replaceState(null, "", url);
  }
}

renderSkeletons();
onTopicChange(() => {
  renderCats(categories);
  renderWall();
});
loadTrending().then(() => activeTopic() && renderWall());
load();
setInterval(renderUpdated, 60 * 1000);
// Pick up fresh stories while the app stays open.
setInterval(load, 10 * 60 * 1000);
setInterval(loadTrending, 30 * 60 * 1000);

// Get the app. Chrome and Edge (Windows, Mac, Android) hand us an install prompt,
// which the Install button opens; everywhere else, and whenever the prompt isn't
// on offer, the button opens step-by-step instructions for this browser.
// On iPhone and iPad a one-time tip offers the same from the third visit.
const installBtn = document.getElementById("installBtn");
const installTip = document.getElementById("installTip");
const installSheet = document.getElementById("installSheet");
const standalone = matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
const store = (k, v) => {
  try {
    return v === undefined ? localStorage.getItem(k) : localStorage.setItem(k, v);
  } catch {}
};
const visits = Number(store("visits") ?? 0) + 1;
store("visits", String(visits));

addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  window.installEvent = e;
});
addEventListener("appinstalled", () => {
  window.installEvent = null;
  installBtn.hidden = true;
  installSheet.close();
});

const ua = navigator.userAgent;
const iOS = /iphone|ipad|ipod/i.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

// Install steps for the browser in hand, as [steps, note].
export function installSteps(agent = ua, ios = iOS) {
  const k = (t) => `<span class="key">${t}</span>`;
  if (ios) {
    const safari = !/crios|fxios|edgios|opios/i.test(agent);
    return [
      [
        safari
          ? `Tap the Share button ${k("⬆︎")}. On newer iPhones it's inside the ${k("⋯")} button next to the address bar.`
          : `Tap the Share button ${k("⬆︎")} in the address bar or menu.`,
        `Scroll down and tap ${k("Add to Home Screen")}.`,
        `Tap ${k("Add")}. The app appears on your Home Screen.`,
      ],
      safari ? "" : "Don't see Add to Home Screen? Open this page in Safari and try again.",
    ];
  }
  if (/android/i.test(agent)) {
    if (/samsungbrowser/i.test(agent)) {
      return [[`Tap the menu ${k("≡")} at the bottom.`, `Tap ${k("Add page to")}, then ${k("Home screen")}.`, `Tap ${k("Add")}.`], ""];
    }
    if (/firefox/i.test(agent)) {
      return [[`Tap the menu ${k("⋮")}.`, `Tap ${k("Install")} (or ${k("Add to Home screen")}).`, `Tap ${k("Add")}.`], ""];
    }
    return [
      [`Tap the menu ${k("⋮")} at the top right of Chrome.`, `Tap ${k("Install app")} (or ${k("Add to Home screen")}).`, `Tap ${k("Install")}. It shows up in your app drawer.`],
      "",
    ];
  }
  if (/edg\//i.test(agent)) {
    return [[`Click the menu ${k("…")} at the top right of Edge.`, `Choose ${k("Apps")}, then ${k("Install this site as an app")}.`, `Click ${k("Install")}. It opens from your Start menu or Dock.`], ""];
  }
  if (/firefox/i.test(agent)) {
    return [[`Open this page in Chrome or Edge.`, `Click ${k("Get the app")} there.`], "Firefox on computers can't install websites as apps."];
  }
  if (/safari/i.test(agent) && !/chrome|chromium/i.test(agent)) {
    return [[`In Safari's menu bar, choose ${k("File")}.`, `Choose ${k("Add to Dock")}.`, `Click ${k("Add")}.`], "Needs macOS Sonoma or later."];
  }
  return [
    [`Click the install icon ${k("⊕")} at the right end of Chrome's address bar.`, `Or open the menu ${k("⋮")} → ${k("Cast, save and share")} → ${k("Install page as app")}.`, `Click ${k("Install")}. It opens from your Start menu or Dock.`],
    "",
  ];
}

function showInstallSheet() {
  const [steps, note] = installSteps();
  document.getElementById("installSteps").innerHTML = steps.map((t) => `<li><span>${t}</span></li>`).join("");
  document.getElementById("installNote").textContent = note;
  if (!installSheet.open) installSheet.showModal();
}

installBtn.hidden = standalone;
installBtn.onclick = async () => {
  const e = window.installEvent;
  if (!e) return showInstallSheet();
  window.installEvent = null;
  try {
    e.prompt();
    const { outcome } = await e.userChoice;
    if (outcome === "accepted") installBtn.hidden = true;
  } catch {
    showInstallSheet();
  }
};
document.getElementById("installDone").onclick = () => installSheet.close();
installSheet.addEventListener("click", (e) => e.target === installSheet && installSheet.close());

// ?install opens the guide straight away, for "get the app" links.
if (!standalone && new URLSearchParams(location.search).has("install")) showInstallSheet();

if (iOS && !standalone && visits >= 3 && !store("installTipSeen")) {
  setTimeout(() => (installTip.hidden = false), 8000);
}
const dismissTip = () => {
  installTip.hidden = true;
  store("installTipSeen", "1");
};
document.getElementById("installTipClose").onclick = dismissTip;
document.getElementById("installTipHow").onclick = () => {
  dismissTip();
  showInstallSheet();
};

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("sw.js").catch(() => {});
}
