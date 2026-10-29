// Time machine: one slider across every day the site remembers. Each day shows
// its top photos: the daily ten from digests.json where we have them, else the
// leading photo of each country from history.json. The slider's track is
// painted with each day's colours. ?d=YYYY-MM-DD opens on that day.

const $ = (id) => document.getElementById(id);
const slider = $("slider");
const grid = $("grid");
const PLAY_MS = 1600;

let days = [];
let playing = null;

const el = (tag, props = {}, children = []) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};
const niceDate = (date, opts) => new Date(`${date}T12:00:00Z`).toLocaleDateString(undefined, { timeZone: "UTC", ...opts });

// Oldest first, so the slider runs left to right into today.
export function buildDays(digests = [], history = []) {
  const byDate = new Map();
  for (const h of history) {
    const photos = Object.entries(h.places ?? {}).map(([place, list]) => ({ ...list[0], place })).filter((p) => p.image);
    const colors = Object.values(h.places ?? {}).flat().map((p) => p.color).filter(Boolean);
    byDate.set(h.date, { date: h.date, photos: photos.slice(0, 12), colors, countries: photos.length });
  }
  for (const d of digests) {
    const day = byDate.get(d.date) ?? { date: d.date, colors: [], countries: 0 };
    day.photos = d.photos;
    day.digest = true;
    byDate.set(d.date, day);
  }
  return [...byDate.values()].filter((d) => d.photos?.length).sort((a, b) => a.date.localeCompare(b.date));
}

function paintTrack() {
  // Each day gets a stripe of its photos' colours, so the track itself shows the mood over time.
  $("track").replaceChildren(
    ...days.map((d) => {
      const c = d.colors.length ? d.colors : ["#3f3f46"];
      const stops = c.slice(0, 8).map((col, i, a) => `${col} ${(i / a.length) * 100}% ${((i + 1) / a.length) * 100}%`).join(", ");
      return el("span", { style: `background: linear-gradient(180deg, ${stops})` });
    }),
  );
}

function show(i) {
  const d = days[i];
  if (!d) return;
  slider.value = String(i);
  const isToday = i === days.length - 1;
  $("dayName").textContent = isToday ? "Today" : niceDate(d.date, { weekday: "long", month: "long", day: "numeric" });
  $("dayInfo").textContent = `${niceDate(d.date, { month: "short", day: "numeric", year: "numeric" })} · ${d.photos.length} photos${d.countries ? ` · news from ${d.countries} countries` : ""}`;
  $("watch").href = `today.html?d=${d.date}`;
  $("watch").hidden = !d.digest;
  const url = new URL(location);
  isToday ? url.searchParams.delete("d") : url.searchParams.set("d", d.date);
  history.replaceState(null, "", url);

  grid.replaceChildren(
    ...d.photos.map((p, j) => {
      const img = el("img", { src: p.image, alt: p.title, loading: j < 6 ? "eager" : "lazy", decoding: "async" });
      img.referrerPolicy = "no-referrer";
      img.addEventListener("load", () => img.classList.add("loaded"), { once: true });
      img.addEventListener("error", () => img.closest("a")?.remove(), { once: true });
      return el("a", { className: "time-tile", href: p.link, target: "_blank", rel: "noopener", style: p.color ? `background:${p.color}` : "" }, [
        img,
        el("span", { className: "time-cap", textContent: `${p.place ? `${p.place.replace("United States of America", "United States")} · ` : ""}${p.source ?? ""}` }),
      ]);
    }),
  );
  // Warm the neighbours so dragging feels instant.
  for (const n of [days[i - 1], days[i + 1]]) n?.photos.slice(0, 6).forEach((p) => (new Image().src = p.image));
}

function stop() {
  clearInterval(playing);
  playing = null;
  $("play").textContent = "▶ Play";
}

$("play").onclick = () => {
  if (playing) return stop();
  let i = Number(slider.value);
  if (i >= days.length - 1) i = -1;
  $("play").textContent = "❚❚ Pause";
  show(++i);
  playing = setInterval(() => (i >= days.length - 1 ? stop() : show(++i)), PLAY_MS);
};
slider.addEventListener("input", () => {
  stop();
  show(Number(slider.value));
});
addEventListener("keydown", (e) => {
  if (e.target === slider) return;
  if (e.key === "ArrowLeft") show(Math.max(0, Number(slider.value) - 1));
  if (e.key === "ArrowRight") show(Math.min(days.length - 1, Number(slider.value) + 1));
});

async function load() {
  const get = (url) => fetch(url, { cache: "no-cache" }).then((r) => (r.ok ? r.json() : {})).catch(() => ({}));
  const [dg, hist] = await Promise.all([get("data/digests.json"), get("data/history.json")]);
  days = buildDays(dg.digests, hist.days);
  if (!days.length) {
    $("empty").hidden = false;
    return;
  }
  slider.max = String(days.length - 1);
  $("firstDay").textContent = niceDate(days[0].date, { month: "short", day: "numeric" });
  if (days.length < 3) {
    $("note").hidden = false;
    $("note").textContent = `The time machine remembers ${days.length} day${days.length > 1 ? "s" : ""} so far and grows by one every day, up to a month.`;
  }
  paintTrack();
  const want = days.findIndex((d) => d.date === new URLSearchParams(location.search).get("d"));
  show(want >= 0 ? want : days.length - 1);
}

load();
