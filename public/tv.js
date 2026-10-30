// World TV: the latest news photos as a full-screen, slowly drifting slideshow
// for TVs and second monitors. Picks up new photos every few minutes and keeps
// the screen awake. Keys: ←/→ step, space pauses, F full screen, H headlines.
// ?c=<category> shows one category, ?s=<seconds> sets the pace.

const $ = (id) => document.getElementById(id);
const REFRESH_MS = 5 * 60 * 1000;
const params = new URLSearchParams(location.search);

let photos = [];
let seen = new Set();
let current = -1;
let front = $("slideA");
let back = $("slideB");
let paused = false;
let timer = null;
let seconds = Number(params.get("s")) || 15;
try {
  if (!params.get("s")) seconds = Number(localStorage.getItem("tvSeconds")) || seconds;
} catch {}

const cssUrl = (u) => `url(${JSON.stringify(u)})`;

function ago(iso) {
  if (!iso) return "";
  const mins = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (mins < 60) return `${Math.max(mins, 1)} min ago`;
  if (mins < 1440) return `${Math.round(mins / 60)}h ago`;
  return `${Math.round(mins / 1440)}d ago`;
}

// Wide photos fill a TV best, so they go first; within each, newest first.
function order(stories) {
  const category = params.get("c");
  const pool = stories.filter((s) => s.image && (!category || s.category === category));
  const wide = (s) => !s.ratio || s.ratio <= 0.8;
  return pool.sort((a, b) => wide(b) - wide(a) || (b.published ?? "").localeCompare(a.published ?? ""));
}

async function refresh() {
  try {
    const res = await fetch("data/news.json", { cache: "no-store" });
    const data = await res.json();
    const next = order(data.stories ?? []);
    if (!next.length) return;
    // Fresh photos jump the queue so they're on screen soon after they arrive.
    const fresh = next.filter((s) => !seen.has(s.id));
    const playing = photos[current];
    photos = [...(playing ? [playing] : []), ...fresh, ...next.filter((s) => seen.has(s.id) && s.id !== playing?.id)];
    current = playing ? 0 : -1;
    $("empty").hidden = true;
    if (!playing) advance(1);
  } catch {
    if (!photos.length) $("empty").hidden = false;
  }
}

function advance(step) {
  if (!photos.length) return;
  current = (current + step + photos.length) % photos.length;
  const p = photos[current];
  seen.add(p.id);
  const img = back.querySelector("img");
  img.referrerPolicy = "no-referrer";
  img.alt = p.title;
  img.onload = () => swap(p);
  img.onerror = () => {
    photos.splice(current, 1);
    current -= step > 0 ? 1 : 0;
    advance(step);
  };
  img.src = p.image;
  if (photos[current + 1]) new Image().src = photos[current + 1].image;
}

function swap(p) {
  back.querySelector(".tv-blur").style.backgroundImage = cssUrl(p.image);
  // Alternate the drift direction so consecutive photos don't move the same way.
  back.classList.toggle("alt", current % 2 === 1);
  back.style.setProperty("--drift", `${seconds + 2}s`);
  back.classList.add("on");
  front.classList.remove("on");
  [front, back] = [back, front];
  $("meta").textContent = `${p.source} · ${p.category.charAt(0).toUpperCase()}${p.category.slice(1)}${p.place ? ` · ${p.place.replace("United States of America", "United States")}` : ""} · ${ago(p.published)}`;
  $("title").textContent = p.title;
  restartBar();
  schedule();
}

function restartBar() {
  const bar = $("bar");
  bar.style.transition = "none";
  bar.style.width = "0";
  void bar.offsetWidth;
  if (paused) return;
  bar.style.transition = `width ${seconds}s linear`;
  bar.style.width = "100%";
}

function schedule() {
  clearTimeout(timer);
  if (!paused) timer = setTimeout(() => advance(1), seconds * 1000);
}

function setPaused(on) {
  paused = on;
  $("pause").textContent = on ? "▶" : "❚❚";
  $("pause").setAttribute("aria-label", on ? "Play" : "Pause");
  document.body.classList.toggle("paused", on);
  restartBar();
  schedule();
}

function setCaptions(on, save) {
  document.body.classList.toggle("captions", on);
  $("captionToggle").setAttribute("aria-pressed", String(on));
  if (save) {
    try {
      localStorage.setItem("tvHeadlines", on ? "1" : "0");
    } catch {}
  }
}

function toggleFullscreen() {
  if (document.fullscreenElement) document.exitFullscreen?.();
  else document.documentElement.requestFullscreen?.().catch(() => {});
}

function clock() {
  $("clock").textContent = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

// Keep the screen on while the slideshow is showing; browsers drop the lock when the tab is hidden.
let wakeLock = null;
async function stayAwake() {
  try {
    if (document.visibilityState === "visible" && "wakeLock" in navigator) wakeLock = await navigator.wakeLock.request("screen");
  } catch {}
}
document.addEventListener("visibilitychange", stayAwake);

// Hide the controls and cursor when nobody's touching anything.
let idle = null;
function wake() {
  document.body.classList.remove("idle");
  clearTimeout(idle);
  idle = setTimeout(() => document.body.classList.add("idle"), 3500);
}
for (const ev of ["mousemove", "pointerdown", "keydown", "touchstart"]) addEventListener(ev, wake, { passive: true });

$("prev").onclick = () => advance(-1);
$("next").onclick = () => advance(1);
$("pause").onclick = () => setPaused(!paused);
$("captionToggle").onclick = () => setCaptions(!document.body.classList.contains("captions"), true);
$("fullscreen").onclick = toggleFullscreen;
$("speed").value = String(seconds);
if ($("speed").value !== String(seconds)) $("speed").append(Object.assign(new Option(`${seconds}s`, seconds), { selected: true }));
$("speed").onchange = () => {
  seconds = Number($("speed").value);
  try {
    localStorage.setItem("tvSeconds", String(seconds));
  } catch {}
  restartBar();
  schedule();
};

addEventListener("keydown", (e) => {
  if (e.target.tagName === "SELECT") return;
  if (e.key === "ArrowRight") advance(1);
  else if (e.key === "ArrowLeft") advance(-1);
  else if (e.key === " ") {
    e.preventDefault();
    setPaused(!paused);
  } else if (e.key === "f" || e.key === "F") toggleFullscreen();
  else if (e.key === "h" || e.key === "H") setCaptions(!document.body.classList.contains("captions"), true);
});

let headlines = true;
try {
  headlines = localStorage.getItem("tvHeadlines") !== "0";
} catch {}
setCaptions(headlines);
clock();
setInterval(clock, 10000);
stayAwake();
wake();
refresh();
setInterval(refresh, REFRESH_MS);
