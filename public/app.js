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
const cats = document.getElementById("cats");
const empty = document.getElementById("empty");
const viewer = document.getElementById("viewer");
const viewerImg = document.getElementById("viewerImg");
const viewerMeta = document.getElementById("viewerMeta");
const viewerTitle = document.getElementById("viewerTitle");
const viewerLink = document.getElementById("viewerLink");
const captionToggle = document.getElementById("captionToggle");

let stories = [];
let visible = [];
let current = -1;

function ago(iso) {
  if (!iso) return "";
  const mins = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (mins < 60) return `${Math.max(mins, 1)}m`;
  if (mins < 1440) return `${Math.round(mins / 60)}h`;
  return `${Math.round(mins / 1440)}d`;
}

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
        textContent: ICONS[c] ?? c,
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
      }),
    ),
  );
}

function renderWall() {
  const c = new URLSearchParams(location.search).get("c");
  visible = c ? stories.filter((s) => s.category === c) : stories;
  empty.hidden = visible.length > 0;
  wall.replaceChildren(
    ...visible.map((s, i) => {
      const img = el("img", { src: s.image, alt: s.title, loading: i < 8 ? "eager" : "lazy", decoding: "async" });
      img.addEventListener("error", () => tile.remove(), { once: true });
      const tile = el("button", { className: "tile", type: "button", onclick: () => open(i) }, [
        img,
        el("span", { className: "cap", textContent: s.title }),
        el("span", { className: "badge", textContent: `${s.source} · ${ago(s.published)}` }),
      ]);
      return tile;
    }),
  );
}

function open(i) {
  current = (i + visible.length) % visible.length;
  const s = visible[current];
  viewerImg.src = s.image;
  viewerImg.alt = s.title;
  viewerMeta.textContent = `${ICONS[s.category] ?? ""} ${s.source} · ${ago(s.published)}`;
  viewerTitle.textContent = s.title;
  viewerLink.href = s.link;
  if (!viewer.open) viewer.showModal();
}

document.getElementById("prev").onclick = () => open(current - 1);
document.getElementById("next").onclick = () => open(current + 1);
document.getElementById("close").onclick = () => viewer.close();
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
    renderCats(data.categories ?? []);
  } catch (e) {
    console.error("Could not load news.json", e);
  }
  renderWall();
}

load();
// Pick up fresh stories while the app stays open.
setInterval(load, 10 * 60 * 1000);

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("sw.js").catch(() => {});
}
