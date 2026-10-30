// "Today in 10 photos": plays the day's ten pictures like stories. Tap the right
// side (or →) for the next one, the left side (or ←) to go back, hold or press
// space to pause. ?d=YYYY-MM-DD plays an earlier day.

const SECONDS = 6;

const $ = (id) => document.getElementById(id);
const photo = $("photo");
const ambient = $("ambient");
const progress = $("progress");
const num = $("num");
const meta = $("meta");
const title = $("title");
const link = $("link");
const pauseBtn = $("pause");
const end = $("end");
const captionToggle = $("captionToggle");

let photos = [];
let current = 0;
let paused = false;
let held = false;
let day = null;

const cssUrl = (u) => `url(${JSON.stringify(u)})`;

function ago(iso) {
  if (!iso) return "";
  const mins = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (mins < 60) return `${Math.max(mins, 1)}m ago`;
  if (mins < 1440) return `${Math.round(mins / 60)}h ago`;
  return `${Math.round(mins / 1440)}d ago`;
}

const niceDate = (date, opts) => new Date(`${date}T12:00:00Z`).toLocaleDateString(undefined, { timeZone: "UTC", ...opts });

function el(tag, props = {}, children = []) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

function bars() {
  return [...progress.children];
}

function show(i) {
  if (i < 0) i = 0;
  if (i >= photos.length) return finish();
  current = i;
  end.hidden = true;
  document.body.classList.remove("ended");
  const p = photos[i];

  bars().forEach((b, j) => {
    b.className = "";
    void b.offsetWidth; // restart the fill even when replaying the same photo
    b.className = j < i ? "done" : j === i ? "now" : "";
  });

  photo.classList.remove("in");
  photo.alt = p.title;
  photo.src = p.image;
  if (photo.complete && photo.naturalWidth) photo.classList.add("in");
  setPlaying();
  ambient.style.backgroundImage = cssUrl(p.image);
  num.textContent = `${i + 1} / ${photos.length}`;
  meta.textContent = `${p.source} · ${p.category.charAt(0).toUpperCase()}${p.category.slice(1)}${day.date === todayDate() ? ` · ${ago(p.published)}` : ""}`;
  title.textContent = p.title;
  link.href = p.link;

  // Warm the next picture so the swap is instant.
  if (photos[i + 1]) new Image().src = photos[i + 1].image;
}

function todayDate() {
  return new Date().toISOString().slice(0, 10);
}

// The current bar fills over SECONDS once the picture has loaded; when it's full we move on.
function setPlaying() {
  const bar = bars()[current]?.firstChild;
  if (!bar) return;
  const running = !paused && !held && photo.classList.contains("in");
  bar.style.animationPlayState = running ? "running" : "paused";
  pauseBtn.textContent = paused ? "▶" : "❚❚";
  pauseBtn.ariaLabel = paused ? "Play" : "Pause";
}

photo.addEventListener("load", () => {
  photo.classList.add("in");
  setPlaying();
});
// A picture that won't load is skipped rather than stalling the show.
photo.addEventListener("error", () => photos.length && show(current + 1));

progress.addEventListener("animationend", (e) => {
  if (e.target.parentElement === bars()[current]) show(current + 1);
});

function finish() {
  bars().forEach((b) => (b.className = "done"));
  end.hidden = false;
  document.body.classList.add("ended");
  current = photos.length;
}

function setPaused(on) {
  paused = on;
  setPlaying();
}

$("tapNext").onclick = () => show(current + 1);
$("tapPrev").onclick = () => show(current - 1);
$("again").onclick = () => show(0);
pauseBtn.onclick = () => setPaused(!paused);

// Press and hold anywhere on the photo to pause, like stories apps.
let holdTimer = null;
const stage = $("stage");
stage.addEventListener("pointerdown", () => {
  holdTimer = setTimeout(() => {
    held = true;
    setPlaying();
  }, 250);
});
const release = (e) => {
  clearTimeout(holdTimer);
  if (held) {
    held = false;
    setPlaying();
    // A long press was a pause, not a tap: don't also skip.
    e.target.addEventListener("click", (c) => c.stopImmediatePropagation(), { capture: true, once: true });
  }
};
stage.addEventListener("pointerup", release);
stage.addEventListener("pointercancel", release);

document.addEventListener("keydown", (e) => {
  if (e.key === "ArrowRight") show(current + 1);
  else if (e.key === "ArrowLeft") show(current - 1);
  else if (e.key === " ") {
    e.preventDefault();
    setPaused(!paused);
  }
});

document.addEventListener("visibilitychange", () => {
  held = document.hidden;
  setPlaying();
});

async function share(url, text) {
  try {
    if (navigator.share) return await navigator.share({ title: "Just Visual News", text, url });
    await navigator.clipboard.writeText(url);
    flash("Link copied");
  } catch {}
}

function flash(msg) {
  const t = el("div", { className: "toast", textContent: msg });
  document.body.append(t);
  setTimeout(() => t.remove(), 1800);
}

const dayUrl = () => new URL(`today.html?d=${day.date}`, location.href).href;
// On the live site /s/<id> gives a preview card with this photo (see api/share.js).
const local = ["localhost", "127.0.0.1"].includes(location.hostname) || location.protocol === "file:";
$("share").onclick = () => {
  setPaused(true);
  const p = photos[current];
  share(p?.id && !local ? `${location.origin}/s/${p.id}` : dayUrl(), `${p?.title ?? ""} (${p?.source ?? ""})`);
};
$("shareDay").onclick = () => share(dayUrl(), "The day's news in 10 photos");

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
captionToggle.onclick = () => setCaptions(!document.body.classList.contains("captions"), true);
let headlines = true;
try {
  headlines = localStorage.getItem("headlines") !== "0";
} catch {}
setCaptions(headlines);

function renderPast(digests) {
  const others = digests.filter((d) => d !== day);
  $("past").replaceChildren(
    ...(others.length ? [el("h2", { textContent: "Earlier days" })] : []),
    el("div", { className: "past-row" }, others.map((d) => {
      const a = el("a", { className: "past-day", href: `today.html?d=${d.date}` }, [
        el("span", { textContent: d === digests[0] ? "Today" : niceDate(d.date, { weekday: "short", month: "short", day: "numeric" }) }),
      ]);
      a.style.backgroundImage = cssUrl(d.photos[0].image);
      return a;
    })),
  );
}

async function load() {
  let digests = [];
  try {
    const res = await fetch("data/digests.json", { cache: "no-cache" });
    digests = (await res.json()).digests ?? [];
  } catch (e) {
    console.error("Could not load digests.json", e);
  }
  const want = new URLSearchParams(location.search).get("d");
  day = digests.find((d) => d.date === want) ?? digests[0];
  if (!day?.photos?.length) {
    $("empty").hidden = false;
    document.body.classList.add("ended");
    return;
  }
  photos = day.photos;
  const isToday = day === digests[0];
  $("dateLabel").textContent = niceDate(day.date, { weekday: "long", month: "long", day: "numeric" });
  document.querySelector(".today-title b").textContent = isToday ? `Today in ${photos.length} photos` : `The day in ${photos.length} photos`;
  progress.replaceChildren(...photos.map(() => el("i", {}, [el("b")])));
  progress.style.setProperty("--secs", `${SECONDS}s`);
  renderPast(digests);
  show(0);
}

load();
