// Renders public/data/news.json as a wall of pictures. Headlines stay hidden
// unless the viewer turns captions on; they're always in alt text for screen readers.

const ICONS = {
  all: "✦",
  world: "🌍",
  business: "📈",
  tech: "💻",
  science: "🔭",
  sport: "⚽",
  culture: "🎭",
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
const viewerLink = document.getElementById("viewerLink");
const viewerCount = document.getElementById("viewerCount");
const ambient = document.getElementById("ambient");
const captionToggle = document.getElementById("captionToggle");
const shareBtn = document.getElementById("share");
const toast = document.getElementById("toast");

let stories = [];
let visible = [];
let current = -1;
let updatedAt = null;
let categories = [];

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
  const active = new URLSearchParams(location.search).get("c") || "all";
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
          history.replaceState(null, "", url);
          renderCats(categories);
          renderWall();
        },
      }, [
        el("span", { className: "ico", textContent: ICONS[c] ?? "•", ariaHidden: "true" }),
        el("span", { className: "lbl", textContent: c }),
      ]),
    ),
  );
}

function makeTile(s, i, onError) {
  const img = el("img", { src: s.image, alt: s.title, loading: i < 9 ? "eager" : "lazy", decoding: "async" });
  img.addEventListener("load", () => img.classList.add("loaded"), { once: true });
  img.addEventListener("error", onError, { once: true });
  const badge = el("span", { className: "badge", textContent: `${s.source} · ${ago(s.published)}` });
  badge.style.setProperty("--src", sourceColor(s.source));
  const fresh = s.published && Date.now() - Date.parse(s.published) < NEW_MS;
  const tile = el("button", { className: "tile", type: "button", onclick: () => open(i) }, [
    img,
    el("span", { className: "cap", textContent: s.title }),
    badge,
    ...(fresh && i > 0 ? [el("span", { className: "new", textContent: "NEW" })] : []),
  ]);
  tile.style.animationDelay = `${Math.min(i, 12) * 40}ms`;
  return tile;
}

function renderSkeletons() {
  const heights = [220, 340, 260, 300, 200, 360, 240, 280, 320, 210, 300, 250];
  wall.replaceChildren(...heights.map((h) => el("div", { className: "skeleton", style: `height:${h}px` })));
}

function renderWall() {
  const c = new URLSearchParams(location.search).get("c");
  visible = c ? stories.filter((s) => s.category === c) : stories;
  empty.hidden = visible.length > 0;

  const [top, ...rest] = visible;
  hero.hidden = !top;
  if (top) {
    // A broken hero picture drops that story and lets the next one take its place.
    const drop = () => {
      stories = stories.filter((s) => s !== top);
      renderWall();
    };
    const glow = el("div", { className: "glow", ariaHidden: "true" });
    glow.style.backgroundImage = cssUrl(top.image);
    const tile = makeTile(top, 0, drop);
    tile.append(el("span", { className: "kicker", textContent: c ? `Top in ${c}` : "Top story" }));
    hero.replaceChildren(glow, tile);
  } else {
    hero.replaceChildren();
  }

  wall.replaceChildren(
    ...rest.map((s, j) => {
      const tile = makeTile(s, j + 1, () => tile.remove());
      return tile;
    }),
  );
}

function renderUpdated() {
  updated.hidden = !updatedAt;
  if (updatedAt) updated.textContent = `Updated ${ago(updatedAt)} ago`;
}

function open(i) {
  current = (i + visible.length) % visible.length;
  const s = visible[current];
  viewerImg.src = s.image;
  viewerImg.alt = s.title;
  viewerImg.classList.remove("swap");
  void viewerImg.offsetWidth; // restart the fade for each new picture
  viewerImg.classList.add("swap");
  ambient.style.backgroundImage = cssUrl(s.image);
  viewerMeta.textContent = `${ICONS[s.category] ?? ""} ${s.source} · ${ago(s.published)}`;
  viewerCount.textContent = `${current + 1} / ${visible.length}`;
  viewerTitle.textContent = s.title;
  viewerLink.href = s.link;
  if (s.id) {
    const url = new URL(location);
    url.searchParams.set("s", s.id);
    history.replaceState(null, "", url);
  }
  if (!viewer.open) viewer.showModal();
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

viewer.addEventListener("keydown", (e) => {
  if (e.key === "ArrowRight") open(current + 1);
  if (e.key === "ArrowLeft") open(current - 1);
});

let touchX = null;
viewer.addEventListener("touchstart", (e) => (touchX = e.touches[0].clientX), { passive: true });
viewer.addEventListener("touchend", (e) => {
  if (touchX == null) return;
  const dx = e.changedTouches[0].clientX - touchX;
  if (Math.abs(dx) > 50) open(current + (dx < 0 ? 1 : -1));
  touchX = null;
});

function setCaptions(on) {
  document.body.classList.toggle("captions", on);
  captionToggle.setAttribute("aria-pressed", String(on));
  try {
    localStorage.setItem("captions", on ? "1" : "0");
  } catch {}
}

captionToggle.onclick = () => setCaptions(!document.body.classList.contains("captions"));
try {
  setCaptions(localStorage.getItem("captions") === "1");
} catch {}

async function load() {
  try {
    const res = await fetch("data/news.json", { cache: "no-cache" });
    const data = await res.json();
    stories = data.stories ?? [];
    updatedAt = data.updated ?? null;
    categories = data.categories ?? [];
    renderCats(categories);
  } catch (e) {
    console.error("Could not load news.json", e);
  }
  renderWall();
  renderUpdated();
  openShared();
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
    history.replaceState(null, "", url);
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
load();
setInterval(renderUpdated, 60 * 1000);
// Pick up fresh stories while the app stays open.
setInterval(load, 10 * 60 * 1000);

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("sw.js").catch(() => {});
}
