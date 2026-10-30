// Two calm touches on the home page:
//   the background takes its colours from the reader's sky (api/sky.js), always a
//   hopeful palette, so a rainy morning feels fresh rather than grey;
//   "A lighter moment" after the briefing: a quote, Wikimedia Commons' picture of
//   the day and good things that happened on this day (public/data/lift.json).

const SKY_KEY = "sky";
const SKY_MS = 30 * 60 * 1000;
const root = document.getElementById("lift");

function el(tag, props = {}, children = []) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter((c) => c != null && c !== false));
  return node;
}

const GREETING = {
  sunny: "Enjoy the light.",
  starry: "A calm night for catching up.",
  cloudy: "Soft light, easy reading.",
  mist: "A gentle, quiet start.",
  rain: "Good weather for a warm drink.",
  snow: "Stay cosy out there.",
  storm: "Stay safe and dry.",
};

// Without a weather answer (offline, or running locally) the clock picks the mood.
function clockMood(hour = new Date().getHours()) {
  return hour >= 6 && hour < 19 ? "sunny" : "starry";
}

function setSky(mood) {
  document.documentElement.dataset.sky = mood;
}

async function loadSky() {
  try {
    const kept = JSON.parse(localStorage.getItem(SKY_KEY) || "null");
    if (kept && Date.now() - kept.at < SKY_MS) return kept.sky;
  } catch {}
  try {
    const res = await fetch("api/sky", { signal: AbortSignal.timeout(6000) });
    if (!res.ok) return null;
    const sky = await res.json();
    if (!sky.mood) return null;
    try {
      localStorage.setItem(SKY_KEY, JSON.stringify({ at: Date.now(), sky }));
    } catch {}
    return sky;
  } catch {
    return null;
  }
}

function weatherLine(sky) {
  const where = sky.city ? ` in ${sky.city}` : "";
  const temp = sky.temp != null ? `, ${sky.temp}${sky.unit}` : "";
  return el("p", { className: "lift-sky" }, [
    el("span", { className: "lift-sky-dot", ariaHidden: "true" }),
    `${sky.label}${where}${temp}. ${GREETING[sky.mood] ?? ""}`,
  ]);
}

const longDate = (iso) => new Date(`${iso}T12:00:00Z`).toLocaleDateString([], { day: "numeric", month: "long" });

function quoteCard(q) {
  return el("figure", { className: "lift-card lift-quote" }, [
    el("span", { className: "lift-kicker", textContent: "Quote of the day" }),
    el("blockquote", { textContent: `“${q.text}”` }),
    el("figcaption", { textContent: `— ${q.author}` }),
  ]);
}

function pictureCard(p) {
  const img = el("img", { src: p.image, alt: p.caption || "Wikimedia Commons picture of the day", loading: "lazy", decoding: "async" });
  if (p.width) Object.assign(img, { width: p.width, height: p.height });
  const credit = [p.artist, p.license].filter(Boolean).join(" · ");
  return el("figure", { className: "lift-card lift-picture" }, [
    el("a", { href: p.link, target: "_blank", rel: "noopener", className: "lift-photo" }, [img]),
    el("figcaption", {}, [
      el("span", { className: "lift-kicker", textContent: "Picture of the day" }),
      p.caption && el("span", { className: "lift-caption", textContent: p.caption }),
      el("span", { className: "lift-credit" }, [
        credit ? `${credit} · ` : "",
        el("a", { href: p.link, target: "_blank", rel: "noopener", textContent: "Wikimedia Commons ↗" }),
      ]),
    ]),
  ]);
}

function historyCard(events, date) {
  return el("div", { className: "lift-card lift-history" }, [
    el("span", { className: "lift-kicker", textContent: `On this day · ${longDate(date)}` }),
    el(
      "ul",
      {},
      events.map((e) =>
        el("li", {}, [
          e.image && el("img", { src: e.image, alt: "", loading: "lazy", decoding: "async" }),
          el("span", {}, [
            el("b", { textContent: `${e.year} ` }),
            e.link ? el("a", { href: e.link, target: "_blank", rel: "noopener", textContent: e.text }) : e.text,
          ]),
        ]),
      ),
    ),
    el("span", { className: "lift-credit" }, ["From ", el("a", { href: "https://en.wikipedia.org/wiki/Wikipedia:Selected_anniversaries", target: "_blank", rel: "noopener", textContent: "Wikipedia" })]),
  ]);
}

async function renderLift(skyPromise) {
  if (!root) return;
  let lift;
  try {
    const res = await fetch("data/lift.json", { cache: "no-cache" });
    if (!res.ok) return;
    lift = await res.json();
  } catch {
    return;
  }
  const sky = await skyPromise;
  root.replaceChildren(
    el("div", { className: "lift-head" }, [
      el("h2", { textContent: "A lighter moment" }),
      sky && weatherLine(sky),
    ]),
    el("div", { className: "lift-grid" }, [
      lift.picture && pictureCard(lift.picture),
      el("div", { className: "lift-side" }, [lift.quote && quoteCard(lift.quote), lift.onThisDay?.length > 0 && historyCard(lift.onThisDay, lift.date)]),
    ]),
  );
  root.hidden = false;
}

setSky(clockMood());
const skyPromise = loadSky().then((sky) => {
  if (sky?.mood) setSky(sky.mood);
  return sky;
});
renderLift(skyPromise);
