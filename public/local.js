// Local: news and weather for the reader's US zip code. The zip lives in
// localStorage ("zip") and can be passed as ?zip=12345 to share a town.
// Everything comes from /api/local; the advice is worked out in local-advice.js.

import { sky, clock, windows, clothing, umbrella, driving, thermostat, dosAndDonts, versusYesterday, peakUv, aqiLevel, comfort } from "./local-advice.js";
import { newsCard } from "./news-card.js";
import { loadPlaces, savePlaces, addPlace, placeId, suggestTag } from "./places-lib.js";
import { DEFAULT_LOCAL } from "./spotlight-lib.js";

const $ = (id) => document.getElementById(id);
const store = (k, v) => {
  try {
    if (v === undefined) return localStorage.getItem(k);
    if (v === null) localStorage.removeItem(k);
    else localStorage.setItem(k, v);
  } catch {}
  return null;
};

function el(tag, props = {}, children = []) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter((c) => c != null));
  return node;
}
const svgEl = (markup) => {
  const t = document.createElement("template");
  t.innerHTML = markup.trim();
  return t.content.firstChild;
};
const deg = (v) => (v == null ? "—" : `${Math.round(v)}°`);
const minutes = (iso) => (iso ? Number(iso.slice(11, 13)) * 60 + Number(iso.slice(14, 16)) : null);

function tile(cls, title, children) {
  return el("section", { className: `lc-tile ${cls}` }, [el("h2", { className: "lc-h", textContent: title }), ...children]);
}

// A ring gauge: value 0–1 of the way round, coloured, with big text in the middle.
function ring(frac, color, big, small) {
  const r = 42;
  const c = 2 * Math.PI * r;
  const f = Math.max(0, Math.min(1, frac));
  return svgEl(`<svg class="lc-ring" viewBox="0 0 100 100" role="img" aria-label="${big} ${small}">
    <circle cx="50" cy="50" r="${r}" fill="none" stroke="var(--chip)" stroke-width="10"/>
    <circle cx="50" cy="50" r="${r}" fill="none" stroke="${color}" stroke-width="10" stroke-linecap="round"
      stroke-dasharray="${(c * f).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 50 50)"/>
    <text x="50" y="50" text-anchor="middle" dominant-baseline="central" class="lc-ring-big">${big}</text>
    <text x="50" y="72" text-anchor="middle" class="lc-ring-small">${small}</text>
  </svg>`);
}

// --- Weather sections ----------------------------------------------------

function hero(r) {
  const w = r.weather;
  const c = w.current ?? {};
  const s = sky(c.weather_code, c.is_day);
  const vs = versusYesterday(w);
  const y = w.yesterday ?? {};
  const t = w.today ?? {};
  // Yesterday and today's ranges on one shared scale.
  const lo = Math.min(y.temperature_2m_min ?? 99, t.temperature_2m_min ?? 99) - 3;
  const hi = Math.max(y.temperature_2m_max ?? -99, t.temperature_2m_max ?? -99) + 3;
  const bar = (label, d, cls) => {
    const left = ((d.temperature_2m_min - lo) / (hi - lo)) * 100;
    const width = ((d.temperature_2m_max - d.temperature_2m_min) / (hi - lo)) * 100;
    return el("div", { className: `lc-range ${cls}` }, [
      el("span", { className: "lc-range-day", textContent: label }),
      el("span", { className: "lc-range-ico", textContent: sky(d.weather_code).icon }),
      el("span", { className: "lc-range-track" }, [
        Object.assign(el("span", { className: "lc-range-fill" }), { style: `left:${left}%;width:${Math.max(width, 3)}%` }),
      ]),
      el("span", { className: "lc-range-nums", textContent: `${deg(d.temperature_2m_min)} / ${deg(d.temperature_2m_max)}` }),
    ]);
  };
  const delta = vs.now ?? vs.high;
  return el("section", { className: "lc-hero" }, [
    el("div", { className: "lc-now" }, [
      el("div", { className: "lc-place", textContent: `${r.place.city}, ${r.place.state} · ${r.place.zip}` }),
      el("div", { className: "lc-big" }, [el("span", { className: "lc-big-ico", textContent: s.icon }), el("span", { textContent: deg(c.temperature_2m) })]),
      el("div", { className: "lc-sky", textContent: `${s.label} · feels like ${deg(c.apparent_temperature)}` }),
      r.nws?.periods?.[0] ? el("p", { className: "lc-nws", textContent: `${r.nws.periods[0].name}: ${r.nws.periods[0].detail}` }) : null,
      placeButton(r.place),
    ]),
    el("div", { className: "lc-vs" }, [
      delta != null
        ? el("div", { className: `lc-delta ${delta > 1 ? "up" : delta < -1 ? "down" : "same"}` }, [
            el("b", { textContent: delta > 1 ? `▲ ${delta}°` : delta < -1 ? `▼ ${-delta}°` : "≈ 0°" }),
            el("span", { textContent: vs.line }),
          ])
        : null,
      y.temperature_2m_max != null ? bar("Yesterday", y, "y") : null,
      bar("Today", t, "t"),
      w.tomorrow ? bar("Tomorrow", w.tomorrow, "m") : null,
      vs.rainNote ? el("p", { className: "lc-note", textContent: vs.rainNote }) : null,
    ]),
  ]);
}

// Follow this town alongside places anywhere else, on the My places page.
function placeButton(pl) {
  const p = { name: pl.city, region: pl.stateName, country: "United States", cc: "US", lat: +pl.lat, lon: +pl.lon, kind: "city", zip: pl.zip };
  const btn = el("button", { type: "button", className: "chip lc-add" });
  const paint = () => {
    const on = loadPlaces().some((x) => placeId(x) === placeId(p));
    btn.textContent = on ? "✓ In My places" : "+ Add to My places";
    btn.onclick = on
      ? () => (location.href = "places.html")
      : () => {
          const list = loadPlaces();
          const next = addPlace(list, p, suggestTag(p, list));
          if (next) savePlaces(next);
          else location.href = "places.html";
          paint();
        };
  };
  paint();
  return btn;
}

function alertsBlock(alerts) {
  if (!alerts) return el("p", { className: "lc-alert-none muted", textContent: "Couldn't reach the National Weather Service for alerts just now." });
  if (!alerts.length) return el("p", { className: "lc-alert-none", textContent: "✅ No active National Weather Service alerts or advisories" });
  return el(
    "div",
    { className: "lc-alerts" },
    alerts.map((a) =>
      el("details", { className: `lc-alert sev-${(a.severity ?? "unknown").toLowerCase()}` }, [
        el("summary", {}, [
          el("b", { textContent: `⚠️ ${a.event}` }),
          el("span", { textContent: a.ends ? ` · until ${new Date(a.ends).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" })}` : "" }),
        ]),
        el("p", { textContent: a.headline ?? "" }),
        el("p", { className: "lc-alert-text", textContent: a.description }),
        a.instruction ? el("p", { className: "lc-alert-text", textContent: a.instruction }) : null,
      ]),
    ),
  );
}

function wearTile(w) {
  const c = clothing(w);
  return tile("lc-wear", "What to wear", [
    el("div", { className: "lc-emojis", textContent: c.items.join(" ") }),
    el("p", { className: "lc-line", textContent: c.line }),
    c.feel != null ? el("p", { className: "lc-sub", textContent: `Feels like about ${c.feel}° while you're out` }) : null,
    c.notes.length ? el("ul", { className: "lc-list" }, c.notes.map((n) => el("li", { textContent: n }))) : null,
  ]);
}

function umbrellaTile(w) {
  const u = umbrella(w);
  const icon = { yes: "☔", maybe: "🌂", snow: "🌨️", no: "🌂" }[u.need];
  const color = { yes: "#3b82f6", maybe: "#eab308", snow: "#93c5fd", no: "#22c55e" }[u.need];
  return tile(`lc-umb need-${u.need}`, "Umbrella", [
    el("div", { className: "lc-split" }, [ring(u.chance / 100, color, `${u.chance}%`, "rain chance"), el("span", { className: "lc-mega", textContent: icon })]),
    el("p", { className: "lc-line", textContent: u.line }),
    el("p", { className: "lc-sub", textContent: u.when ? `Wettest ${u.when}${u.amount ? ` · about ${u.amount}" of rain` : ""}` : "Dry for the rest of today" }),
  ]);
}

function roadTile(w) {
  const d = driving(w);
  return tile(`lc-road lvl-${d.level}`, "Fog & roads", [
    el("div", { className: "lc-split" }, [
      el("span", { className: "lc-mega", textContent: d.fog ? "🌫️" : "🚗" }),
      el("div", { className: "lc-stat" }, [el("b", { textContent: d.visibility != null ? `${d.visibility >= 10 ? "10+" : d.visibility} mi` : "—" }), el("span", { textContent: "lowest visibility, next 12h" })]),
    ]),
    el("p", { className: "lc-line lc-badge", textContent: d.label }),
    el("ul", { className: "lc-list" }, d.issues.map((i) => el("li", { textContent: i }))),
  ]);
}

function sunTile(w) {
  const t = w.today ?? {};
  const rise = minutes(t.sunrise);
  const set = minutes(t.sunset);
  const now = minutes(w.now);
  const f = rise != null && set != null ? (now - rise) / (set - rise) : -1;
  const up = f >= 0 && f <= 1;
  const a = Math.PI * (1 - Math.max(0, Math.min(1, f)));
  const x = 100 + 80 * Math.cos(a);
  const y = 90 - 80 * Math.sin(a);
  const hrs = t.daylight_duration ? `${Math.floor(t.daylight_duration / 3600)}h ${Math.round((t.daylight_duration % 3600) / 60)}m of daylight` : "";
  return tile("lc-sun", "Sunrise & sunset", [
    svgEl(`<svg class="lc-arc" viewBox="0 0 200 104" role="img" aria-label="Sun's path today">
      <path d="M20 90 A80 80 0 0 1 180 90" fill="none" stroke="var(--muted)" stroke-width="2" stroke-dasharray="4 5"/>
      <line x1="8" y1="90" x2="192" y2="90" stroke="var(--line)" stroke-width="2"/>
      ${up ? `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="9" fill="#fbbf24"/><circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="15" fill="#fbbf24" opacity="0.25"/>` : `<text x="100" y="62" text-anchor="middle" font-size="26">🌙</text>`}
    </svg>`),
    el("div", { className: "lc-sun-times" }, [
      el("div", {}, [el("span", { textContent: "🌅 Sunrise" }), el("b", { textContent: clock(t.sunrise) })]),
      el("div", {}, [el("span", { textContent: "🌇 Sunset" }), el("b", { textContent: clock(t.sunset) })]),
    ]),
    el("p", { className: "lc-sub", textContent: hrs }),
  ]);
}

function uvTile(w) {
  const u = peakUv(w);
  const pos = Math.min(100, ((u.value ?? 0) / 12) * 100);
  return tile("lc-uv", "Peak UV", [
    el("div", { className: "lc-stat lc-stat-big" }, [el("b", { textContent: u.value ?? "—", style: `color:${u.color}` }), el("span", { textContent: u.label })]),
    el("div", { className: "lc-scale uv" }, [Object.assign(el("i"), { style: `left:${pos}%` })]),
    el("p", { className: "lc-sub", textContent: [u.at && `Strongest around ${u.at}`, u.protectFrom && `protect skin ${u.protectFrom}`].filter(Boolean).join(" · ") || "Sun is too low to burn today" }),
  ]);
}

function airTile(air) {
  if (!air) return tile("lc-air", "Air quality", [el("p", { className: "lc-sub", textContent: "Air quality data is not available right now." })]);
  const lvl = aqiLevel(air.aqi);
  return tile("lc-air", "Air quality (AQI)", [
    el("div", { className: "lc-split" }, [
      ring((air.aqi ?? 0) / 300, lvl.color, air.aqi ?? "—", "US AQI"),
      el("div", { className: "lc-stat" }, [el("b", { textContent: lvl.label, style: `color:${lvl.color}` }), el("span", { textContent: air.aqiMaxToday != null ? `peak today ${air.aqiMaxToday}` : "" })]),
    ]),
    el("p", { className: "lc-sub", textContent: lvl.advice }),
    el("p", { className: "lc-chips" }, [
      air.pm25 != null ? el("span", { textContent: `PM2.5 ${air.pm25} µg/m³` }) : null,
      air.ozone != null ? el("span", { textContent: `Ozone ${air.ozone} µg/m³` }) : null,
    ]),
  ]);
}

function pollenTile(air, place) {
  const link = el("a", { href: `https://www.pollen.com/forecast/current/pollen/${place.zip}`, target: "_blank", rel: "noopener", textContent: `Pollen forecast for ${place.zip} ↗` });
  if (air?.pollen) {
    const top = Math.max(...Object.values(air.pollen), 1);
    return tile("lc-pollen", "Pollen (grains/m³)", [
      el("div", { className: "lc-bars" }, Object.entries(air.pollen).map(([k, v]) =>
        el("div", { className: "lc-barrow" }, [el("span", { textContent: k }), el("span", { className: "lc-bar" }, [Object.assign(el("i"), { style: `width:${(v / top) * 100}%` })]), el("b", { textContent: v })]),
      )),
      el("p", { className: "lc-sub" }, [link]),
    ]);
  }
  return tile("lc-pollen", "Pollen", [
    el("div", { className: "lc-mega", textContent: "🌼" }),
    el("p", { className: "lc-line", textContent: "No free pollen forecast covers the US yet" }),
    el("p", { className: "lc-sub" }, ["The open pollen models only map Europe so far. ", link]),
  ]);
}

function humidTile(w) {
  const c = w.current ?? {};
  const cf = comfort(c.dew_point_2m);
  return tile("lc-humid", "Humidity & dew point", [
    el("div", { className: "lc-split" }, [
      ring((c.relative_humidity_2m ?? 0) / 100, "#38bdf8", `${c.relative_humidity_2m ?? "—"}%`, "humidity"),
      el("div", { className: "lc-stat" }, [el("b", { textContent: `${deg(c.dew_point_2m)} dew point` }), el("span", { textContent: cf.label, style: `color:${cf.color}` })]),
    ]),
    el("p", { className: "lc-sub", textContent: "Dew point says how muggy it feels: under 55° is comfortable, over 65° is sticky." }),
  ]);
}

function thermoTile(w) {
  const th = thermostat(w);
  const dial = th.home
    ? svgEl(`<svg class="lc-dial mode-${th.mode.toLowerCase()}" viewBox="0 0 100 100" role="img" aria-label="Set to ${th.home} degrees">
        <circle cx="50" cy="50" r="44" fill="var(--chip)"/>
        <circle cx="50" cy="50" r="44" fill="none" stroke="currentColor" stroke-width="5" stroke-dasharray="200 77" transform="rotate(130 50 50)" stroke-linecap="round"/>
        <text x="50" y="48" text-anchor="middle" dominant-baseline="central" class="lc-ring-big">${th.home}°</text>
        <text x="50" y="70" text-anchor="middle" class="lc-ring-small">${th.mode} · home</text>
      </svg>`)
    : el("span", { className: "lc-mega", textContent: th.icon });
  return tile("lc-thermo", "Thermostat", [
    el("div", { className: "lc-split" }, [
      dial,
      th.home
        ? el("div", { className: "lc-modes" }, [
            el("span", { textContent: `🏠 Home ${th.home}°` }),
            el("span", { textContent: `🌙 Asleep ${th.sleep}°` }),
            el("span", { textContent: `🚪 Away ${th.away}°` }),
          ])
        : el("div", { className: "lc-stat" }, [el("b", { textContent: "Turn it off" }), el("span", { textContent: "open the windows instead" })]),
    ]),
    el("ul", { className: "lc-list" }, th.tips.map((t) => el("li", { textContent: t }))),
  ]);
}

function hourly(w) {
  const { next12 } = windows(w);
  const start = w.hours.indexOf(next12[0]);
  const rows = w.hours.slice(start, start + 24);
  const temps = rows.map((h) => h.temperature_2m);
  const lo = Math.min(...temps);
  const span = Math.max(1, Math.max(...temps) - lo);
  return el("section", { className: "lc-hours", ariaLabel: "Next 24 hours" }, rows.map((h, i) => {
    const s = sky(h.weather_code, h.is_day);
    const hr = Number(h.time.slice(11, 13));
    return el("div", { className: "lc-hour" }, [
      el("span", { className: "lc-hour-t", textContent: i === 0 ? "Now" : `${hr % 12 || 12}${hr < 12 ? "a" : "p"}` }),
      el("span", { className: "lc-hour-i", textContent: s.icon }),
      el("span", { className: "lc-hour-temp", textContent: deg(h.temperature_2m), style: `transform:translateY(-${Math.round(((h.temperature_2m - lo) / span) * 24)}px)` }),
      el("span", { className: "lc-hour-rain", title: `${h.precipitation_probability ?? 0}% chance of rain` }, [Object.assign(el("i"), { style: `height:${h.precipitation_probability ?? 0}%` })]),
      el("span", { className: "lc-hour-p", textContent: `${h.precipitation_probability ?? 0}%` }),
    ]);
  }));
}

function dosBlock(r) {
  const { dos, donts } = dosAndDonts(r.weather, r.air, r.alerts ?? []);
  return el("section", { className: "lc-dos" }, [
    el("div", { className: "lc-do" }, [el("h2", { className: "lc-h", textContent: "✅ Do" }), el("ul", {}, dos.map((d) => el("li", { textContent: d })))]),
    el("div", { className: "lc-dont" }, [el("h2", { className: "lc-h", textContent: "⛔ Don't" }), el("ul", {}, donts.map((d) => el("li", { textContent: d })))]),
  ]);
}

// --- News ------------------------------------------------------------------

function newsBlock(r) {
  const stories = r.news ?? [];
  return el("section", { className: "lc-newswrap" }, [
    el("h2", { className: "lc-section", textContent: `📰 News around ${r.place.city}` }),
    stories.length
      ? el("div", { className: "wall lc-wall" }, stories.map((s, i) => newsCard(s, i)))
      : el("p", { className: "empty", textContent: "No local stories found in the last week. Try a nearby bigger town's zip." }),
  ]);
}

// --- Page ------------------------------------------------------------------

// True while we're showing the New York City default to a reader with no zip yet.
let showingDefault = false;

function defaultNote() {
  const input = el("input", { inputMode: "numeric", autocomplete: "postal-code", pattern: "\\d{5}", maxLength: 5, placeholder: "Your zip", ariaLabel: "US zip code", required: true });
  const form = el("form", { className: "lc-zipform" }, [input, el("button", { className: "chip on", type: "submit", textContent: "Show my town" })]);
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    if (/^\d{5}$/.test(input.value.trim())) load(input.value.trim());
    else {
      input.setCustomValidity("Enter a 5-digit zip code");
      form.reportValidity();
    }
  });
  input.addEventListener("input", () => input.setCustomValidity(""));
  return el("div", { className: "lc-default" }, [
    el("p", {}, [el("b", { textContent: "🗽 Showing New York City." }), " Enter your own zip to see your town. It stays on this device."]),
    form,
  ]);
}

function render(r) {
  const w = r.weather;
  const parts = [];
  if (showingDefault) parts.push(defaultNote());
  if (w) {
    parts.push(
      hero(r),
      alertsBlock(r.alerts),
      el("h2", { className: "lc-section", textContent: "Next 24 hours" }),
      hourly(w),
      el("div", { className: "lc-grid" }, [wearTile(w), umbrellaTile(w), roadTile(w), sunTile(w), uvTile(w), airTile(r.air), pollenTile(r.air, r.place), humidTile(w), thermoTile(w)]),
      dosBlock(r),
    );
    const c = w.current ?? {};
    if (!showingDefault) store("localCard", JSON.stringify({ zip: r.place.zip, city: r.place.city, lat: +r.place.lat, lon: +r.place.lon, temp: Math.round(c.temperature_2m), icon: sky(c.weather_code, c.is_day).icon }));
  } else {
    parts.push(el("p", { className: "empty", textContent: `Weather for ${r.place.city} isn't loading right now. News is below.` }));
  }
  parts.push(newsBlock(r));
  parts.push(
    el("p", { className: "lc-credit" }, [
      "Weather from ", el("a", { href: "https://open-meteo.com/", target: "_blank", rel: "noopener", textContent: "Open-Meteo" }),
      " and the ", el("a", { href: `https://forecast.weather.gov/MapClick.php?lat=${r.place.lat}&lon=${r.place.lon}`, target: "_blank", rel: "noopener", textContent: "National Weather Service" }),
      ". News found by Bing News and Google News. Thermostat settings follow ENERGY STAR guidance.",
    ]),
  );
  $("report").replaceChildren(...parts);
  document.title = `${r.place.city}, ${r.place.state}: local news & weather · Just Visual News`;
}

let loading = 0;
async function load(zip, { fallback = false } = {}) {
  const mine = ++loading;
  showingDefault = fallback;
  $("zip").value = fallback ? "" : zip;
  $("setup").hidden = true;
  $("report").replaceChildren(el("div", { className: "lc-loading" }, [el("div", { className: "skeleton" }), el("div", { className: "skeleton" }), el("div", { className: "skeleton" })]));
  try {
    const res = await fetch(`/api/local?zip=${zip}`);
    const body = await res.json();
    if (mine !== loading) return;
    if (!res.ok) throw new Error(body.error || "Something went wrong");
    if (!fallback) {
      store("zip", zip);
      const url = new URL(location.href);
      url.searchParams.set("zip", zip);
      history.replaceState(null, "", url);
    }
    render(body);
  } catch (e) {
    if (mine !== loading) return;
    $("report").replaceChildren(el("p", { className: "empty", textContent: e.message === "Failed to fetch" ? "You seem to be offline." : e.message }));
    if (!store("zip")) $("setup").hidden = false;
  }
}

for (const form of [$("zipForm"), $("setupForm")]) {
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const zip = form.querySelector("input").value.trim();
    if (/^\d{5}$/.test(zip)) load(zip);
    else {
      form.querySelector("input").setCustomValidity("Enter a 5-digit zip code");
      form.reportValidity();
    }
  });
  form.querySelector("input").addEventListener("input", (e) => e.target.setCustomValidity(""));
}

// Same headline (Aa) and theme settings as the rest of the site.
function setCaptions(on, save) {
  document.body.classList.toggle("captions", on);
  $("captionToggle").setAttribute("aria-pressed", on);
  if (save) store("headlines", on ? "1" : "0");
}
$("captionToggle").onclick = () => setCaptions(!document.body.classList.contains("captions"), true);
setCaptions(store("headlines") !== "0");

const start = new URLSearchParams(location.search).get("zip") || store("zip");
// No zip yet: show New York City straight away instead of an empty page.
// Nothing is saved until the reader types their own zip.
if (start && /^\d{5}$/.test(start)) load(start);
else load(DEFAULT_LOCAL.zip, { fallback: true });
