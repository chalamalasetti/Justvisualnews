// The "Today" moment at the top of the home page: a sky that matches the visitor's
// weather and time of day, a quote, the Wikimedia picture of the day and a bright
// moment from history. Everything here is optional: if a source fails, its card hides.
import { quoteFor, skyFor, brightEvents, stripHtml } from "./moment-lib.js";

const root = document.getElementById("moment");
const WEATHER_MS = 30 * 60 * 1000;

const get = (k) => { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch { return null; } };
const set = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };

function el(tag, props = {}, kids = []) {
  const n = Object.assign(document.createElement(tag), props);
  for (const k of [].concat(kids)) if (k != null) n.append(k);
  return n;
}

const today = new Date();
// Last known weather, if it's recent enough to still describe the sky.
const recent = () => { const w = get("sky"); return w && Date.now() - w.at < 3 * 3600 * 1000 ? w : null; };
const dateKey = `${today.getFullYear()}-${today.getMonth() + 1}-${today.getDate()}`;

// ---- Sky ----------------------------------------------------------------

function paint(w) {
  const s = skyFor({ hour: new Date().getHours(), code: w?.code, isDay: w?.isDay });
  const r = document.documentElement;
  r.style.setProperty("--sky-a", s.a);
  r.style.setProperty("--sky-b", s.b);
  r.dataset.sky = `${s.phase}${s.cond ? " " + s.cond : ""}`;
  return s;
}

const fahrenheit = () => /^en-(US|LR|MM)$/i.test(navigator.language || "en-US");

async function where() {
  const card = get("localCard");
  if (Number.isFinite(card?.lat) && Number.isFinite(card?.lon)) return { lat: card.lat, lon: card.lon, place: card.city };
  if (card?.zip) {
    try {
      const z = await fetch(`https://api.zippopotam.us/us/${encodeURIComponent(card.zip)}`).then((r) => r.json());
      const p = z.places?.[0];
      if (p) return { lat: +p.latitude, lon: +p.longitude, place: card.city || p["place name"] };
    } catch {}
  }
  const geo = get("skyGeo");
  if (geo) return geo;
  // Only use the browser's location if the visitor already allowed it; never prompt on load.
  try {
    const p = await navigator.permissions?.query({ name: "geolocation" });
    if (p?.state === "granted") return await locate();
  } catch {}
  return null;
}

function locate() {
  return new Promise((ok, fail) =>
    navigator.geolocation.getCurrentPosition(
      (p) => {
        // Two decimals is about a kilometre: plenty for weather, kinder to privacy.
        const g = { lat: +p.coords.latitude.toFixed(2), lon: +p.coords.longitude.toFixed(2) };
        set("skyGeo", g);
        ok(g);
      },
      fail,
      { maximumAge: 3 * 3600 * 1000, timeout: 10000 },
    ),
  );
}

async function weather(loc) {
  const cached = get("sky");
  if (cached && Date.now() - cached.at < WEATHER_MS && cached.lat === loc.lat && cached.lon === loc.lon) return cached;
  const f = fahrenheit();
  const u = `https://api.open-meteo.com/v1/forecast?latitude=${loc.lat}&longitude=${loc.lon}&current=temperature_2m,weather_code,is_day&timezone=auto${f ? "&temperature_unit=fahrenheit" : ""}`;
  const c = (await fetch(u).then((r) => r.json())).current;
  if (!c) throw new Error("no weather");
  const w = { at: Date.now(), lat: loc.lat, lon: loc.lon, place: loc.place || "", code: c.weather_code, isDay: c.is_day, temp: Math.round(c.temperature_2m), unit: f ? "F" : "C" };
  set("sky", w);
  return w;
}

function skyChip(s, w) {
  const chip = root.querySelector(".mo-sky");
  chip.replaceChildren(
    el("span", { className: "mo-sky-ico", textContent: s.icon, ariaHidden: "true" }),
    el("b", { textContent: s.greeting }),
  );
  if (w) {
    chip.append(el("span", { textContent: ` · ${w.temp}°${w.unit} ${s.word.toLowerCase()}${w.place ? " in " + w.place : ""}` }));
  } else if (navigator.geolocation) {
    const btn = el("button", { type: "button", className: "link mo-geo", textContent: "Match the colours to my weather" });
    btn.onclick = async () => {
      btn.disabled = true;
      btn.textContent = "Finding your sky…";
      try {
        const w2 = await weather(await locate());
        skyChip(paint(w2), w2);
      } catch {
        btn.textContent = "Couldn't get your weather";
      }
    };
    chip.append(" · ", btn);
  }
}

async function sky() {
  skyChip(paint(recent()), null);
  try {
    const loc = await where();
    if (!loc) return;
    const w = await weather(loc);
    skyChip(paint(w), w);
  } catch {}
}

// ---- Cards --------------------------------------------------------------

function quoteCard() {
  const q = quoteFor(today);
  return el("figure", { className: "mo-card mo-quote" }, [
    el("span", { className: "mo-label", textContent: "Thought for today" }),
    el("blockquote", { textContent: `“${q.text}”` }),
    el("figcaption", { textContent: `— ${q.by}` }),
  ]);
}

function pictureCard(img) {
  const thumb = img?.thumbnail?.source;
  if (!thumb) return null;
  const desc = stripHtml(img.description?.text || img.title?.replace(/^File:|\.\w+$/g, "") || "");
  const artist = stripHtml(img.artist?.text || "");
  const credit = [artist && `Photo: ${artist}`, img.license?.type, "Wikimedia Commons"].filter(Boolean).join(" · ");
  const pic = el("img", { src: thumb, alt: desc, loading: "lazy", decoding: "async" });
  pic.onload = () => pic.classList.add("loaded");
  pic.onerror = () => a.remove();
  const a = el("a", { className: "mo-card mo-photo", href: img.file_page || "https://commons.wikimedia.org/wiki/Commons:Picture_of_the_day", target: "_blank", rel: "noopener" }, [
    pic,
    el("span", { className: "mo-over" }, [
      el("span", { className: "mo-label", textContent: "Picture of the day" }),
      el("span", { className: "mo-text", textContent: desc }),
      el("span", { className: "mo-credit", textContent: credit }),
    ]),
  ]);
  return a;
}

function historyCard(events) {
  const list = brightEvents(events).slice(0, 8);
  if (!list.length) return null;
  let i = 0;
  const pic = el("img", { alt: "", loading: "lazy", decoding: "async" });
  pic.onload = () => pic.classList.add("loaded");
  pic.onerror = () => card.classList.add("no-photo");
  const year = el("b", { className: "mo-year" });
  const text = el("span", { className: "mo-text" });
  const more = el("a", { className: "mo-credit", target: "_blank", rel: "noopener" });
  const count = el("span", { className: "mo-count" });
  const show = () => {
    const e = list[i];
    const page = e.pages?.find((p) => p.thumbnail) || e.pages?.[0];
    card.classList.toggle("no-photo", !page?.thumbnail);
    pic.classList.remove("loaded");
    if (page?.thumbnail) pic.src = page.thumbnail.source;
    const ago = today.getFullYear() - e.year;
    year.textContent = ago > 0 ? `${e.year} · ${ago} years ago today` : String(e.year);
    text.textContent = e.text;
    more.textContent = page ? `${stripHtml(page.titles?.normalized || page.title || "")} on Wikipedia ↗` : "";
    more.href = page?.content_urls?.desktop?.page || "https://en.wikipedia.org/wiki/Wikipedia:Selected_anniversaries";
    count.textContent = `${i + 1}/${list.length}`;
  };
  const step = (d) => { i = (i + d + list.length) % list.length; show(); };
  const card = el("div", { className: "mo-card mo-history" }, [
    pic,
    el("span", { className: "mo-over" }, [
      el("span", { className: "mo-label", textContent: "On this day" }),
      year, text, more,
    ]),
    list.length > 1
      ? el("span", { className: "mo-steps" }, [
          el("button", { type: "button", textContent: "‹", ariaLabel: "Earlier moment", onclick: () => step(-1) }),
          count,
          el("button", { type: "button", textContent: "›", ariaLabel: "Next moment", onclick: () => step(1) }),
        ])
      : null,
  ]);
  show();
  return card;
}

async function featured() {
  const cached = get("moment");
  if (cached?.date === dateKey && cached.data) return cached.data;
  const mm = String(today.getMonth() + 1).padStart(2, "0");
  const dd = String(today.getDate()).padStart(2, "0");
  const res = await fetch(`https://en.wikipedia.org/api/rest_v1/feed/featured/${today.getFullYear()}/${mm}/${dd}`);
  if (!res.ok) throw new Error(res.status);
  const j = await res.json();
  const data = { image: j.image || null, onthisday: j.onthisday || [] };
  set("moment", { date: dateKey, data });
  return data;
}

async function cards() {
  const row = root.querySelector(".mo-row");
  row.append(quoteCard());
  try {
    const d = await featured();
    const pic = pictureCard(d.image);
    const hist = historyCard(d.onthisday);
    if (pic) row.append(pic);
    if (hist) row.append(hist);
  } catch {}
  root.querySelector(".mo-credit-line").hidden = row.children.length < 2;
}

if (root) {
  sky();
  if (get("momentHidden") === dateKey) {
    root.classList.add("collapsed");
  }
  root.querySelector(".mo-hide").onclick = () => {
    const hide = !root.classList.contains("collapsed");
    root.classList.toggle("collapsed", hide);
    root.querySelector(".mo-hide").setAttribute("aria-expanded", String(!hide));
    set("momentHidden", hide ? dateKey : null);
  };
  root.querySelector(".mo-hide").setAttribute("aria-expanded", String(!root.classList.contains("collapsed")));
  root.hidden = false;
  cards();
  // Repaint as the evening turns to night while the page stays open.
  setInterval(() => paint(recent()), 10 * 60 * 1000);
}
