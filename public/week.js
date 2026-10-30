// "This week in 10 photos": the best of the last seven daily top-10s. Takes each
// day's number one first, then each day's number two, and so on, keeping any one
// outlet to three photos, until there are ten.
// ?w=<Monday> shows a past calendar week, as saved by the build (scripts/weekly.mjs).

const COUNT = 10;
const DAYS = 7;
const PER_SOURCE = 3;

const $ = (id) => document.getElementById(id);
const niceDate = (date, opts) => new Date(`${date}T12:00:00Z`).toLocaleDateString(undefined, { timeZone: "UTC", ...opts });

function el(tag, props = {}, children = []) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

export function pickWeek(digests, count = COUNT) {
  const days = digests.filter((d) => d.photos?.length).sort((a, b) => b.date.localeCompare(a.date)).slice(0, DAYS);
  const picked = [];
  const seen = new Set();
  const perSource = {};
  for (let rank = 0; picked.length < count && rank < 10; rank++) {
    for (const d of days) {
      const p = d.photos[rank];
      if (!p || picked.length >= count || seen.has(p.link)) continue;
      if ((perSource[p.source] ?? 0) >= PER_SOURCE) continue;
      seen.add(p.link);
      perSource[p.source] = (perSource[p.source] ?? 0) + 1;
      picked.push({ ...p, date: d.date });
    }
  }
  return { photos: picked, from: days.at(-1)?.date, to: days[0]?.date };
}

let toastTimer;
function toast(msg) {
  const t = $("toast");
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), 2200);
}

$("shareWeek").onclick = async () => {
  const data = { title: "This week in 10 photos", text: "The week's news in ten photos", url: location.href };
  try {
    if (navigator.share) return await navigator.share(data);
    await navigator.clipboard.writeText(data.url);
    toast("Link copied");
  } catch {}
};

async function savedWeek(start) {
  try {
    const { weeks } = await (await fetch("data/weekly.json", { cache: "no-cache" })).json();
    const w = weeks.find((w) => w.start === start);
    if (w?.photos?.length) return { photos: w.photos, from: w.start, to: w.end };
  } catch {}
  return null;
}

async function load() {
  const want = new URLSearchParams(location.search).get("w");
  let week = want && (await savedWeek(want));
  if (week) $("title").firstChild.textContent = "The week in 10 photos ";
  else {
    let digests = [];
    try {
      digests = (await (await fetch("data/digests.json", { cache: "no-cache" })).json()).digests ?? [];
    } catch {}
    week = pickWeek(digests);
  }
  const { photos, from, to } = week;
  $("empty").hidden = photos.length > 0;
  if (from && to) $("range").textContent = from === to ? `· ${niceDate(to, { day: "numeric", month: "short" })}` : `· ${niceDate(from, { day: "numeric", month: "short" })} – ${niceDate(to, { day: "numeric", month: "short" })}`;
  $("week").replaceChildren(
    ...photos.map((p, i) => {
      const img = el("img", { src: p.image, alt: p.title, loading: i < 4 ? "eager" : "lazy", decoding: "async" });
      img.referrerPolicy = "no-referrer";
      const card = el("a", { className: "week-card", href: p.link, target: "_blank", rel: "noopener" }, [
        img,
        el("span", { className: "week-n", textContent: i + 1 }),
        el("span", { className: "week-cap" }, [
          el("b", { textContent: p.title }),
          el("small", { textContent: `${p.source} · ${niceDate(p.date, { weekday: "long" })}` }),
        ]),
      ]);
      img.addEventListener("error", () => card.remove(), { once: true });
      return card;
    }),
  );
}

// Same headline setting as the rest of the site (the Aa button).
let headlines = true;
try {
  headlines = localStorage.getItem("headlines") !== "0";
} catch {}
document.body.classList.toggle("captions", headlines);

load();
