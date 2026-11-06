// Spotlight: the pure half of the home page tile previews (spotlight.js draws
// them). Each Explore tile gets a preview built from data we already publish
// (news.json, events.json, games.json, digests.json, weekly.json,
// landmarks.json) plus Open-Meteo weather, so a reader sees what's inside a
// tile before opening it. The slideshow order mixes in a "front page" slide
// now and then, so the carousel keeps coming back to the news itself.
//
// Everything here is plain data in, plain data out, so test/spotlight.test.mjs
// can run it without a browser.

import { expandItems, upcoming, countdown, photosFor, localToday } from "./calendar-lib.js";
import { sky } from "./local-advice.js";

// Readers who haven't set a zip see New York City. Nothing is saved for them:
// the default only changes once they type their own zip on the Local page.
export const DEFAULT_LOCAL = Object.freeze({ zip: "10001", city: "New York", state: "NY", lat: 40.7506, lon: -73.9972, isDefault: true });

export function localPlace(card) {
  if (card && card.city && Number.isFinite(+card.lat) && Number.isFinite(+card.lon)) return { ...card, lat: +card.lat, lon: +card.lon, isDefault: false };
  return { ...DEFAULT_LOCAL };
}

export const forecastUrl = (lats, lons) =>
  "https://api.open-meteo.com/v1/forecast?" +
  new URLSearchParams({
    latitude: lats.join(","),
    longitude: lons.join(","),
    timezone: "auto",
    forecast_days: 3,
    temperature_unit: "fahrenheit",
    wind_speed_unit: "mph",
    current: "temperature_2m,apparent_temperature,weather_code,is_day,wind_speed_10m,relative_humidity_2m",
    daily: "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset",
  });

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const r = (v) => (Number.isFinite(v) ? Math.round(v) : null);
const deg = (v) => (r(v) == null ? "—" : `${r(v)}°`);
const hhmm = (iso) => {
  if (!iso) return "";
  const h = Number(iso.slice(11, 13));
  const m = iso.slice(14, 16);
  return `${h % 12 || 12}:${m} ${h < 12 ? "am" : "pm"}`;
};

// One Open-Meteo answer → what the Local preview shows.
export function weatherSummary(wx) {
  const c = wx?.current;
  if (!c || !Number.isFinite(c.temperature_2m)) return null;
  const s = sky(c.weather_code, c.is_day);
  const d = wx.daily ?? {};
  const days = (d.time ?? []).slice(0, 3).map((t, i) => {
    const day = new Date(`${t}T12:00:00Z`).getUTCDay();
    return {
      day: i === 0 ? "Today" : DAYS[day],
      icon: sky(d.weather_code?.[i], 1).icon,
      hi: r(d.temperature_2m_max?.[i]),
      lo: r(d.temperature_2m_min?.[i]),
      rain: r(d.precipitation_probability_max?.[i]),
    };
  });
  return {
    temp: r(c.temperature_2m),
    feels: r(c.apparent_temperature),
    icon: s.icon,
    label: s.label,
    wind: r(c.wind_speed_10m),
    humidity: r(c.relative_humidity_2m),
    sunrise: hhmm(d.sunrise?.[0]),
    sunset: hhmm(d.sunset?.[0]),
    days,
  };
}

// Countries with the most photos right now, for the map and globe previews.
export function topCountries(stories, n = 5) {
  const count = new Map();
  for (const s of stories ?? []) if (s.place) count.set(s.place, (count.get(s.place) ?? 0) + 1);
  const all = [...count].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  return { total: all.length, top: all.slice(0, n).map(([label, value]) => ({ label, value })) };
}

// Pictures to fill a preview: unique photos, newest feed order, skipping broken ones.
export function photosFrom(list, n = 4) {
  const seen = new Set();
  const out = [];
  for (const p of list ?? []) {
    if (!p?.image || seen.has(p.image)) continue;
    seen.add(p.image);
    out.push({ image: p.image, title: p.title ?? "", source: p.source ?? "" });
    if (out.length >= n) break;
  }
  return out;
}

// Guess Where? streak from its localStorage record (same rule as play.js).
export function playStreak(record, now = Date.now()) {
  const done = new Set(Object.entries(record ?? {}).filter(([, e]) => e?.done).map(([d]) => d));
  const day = (ms) => new Date(ms).toISOString().slice(0, 10);
  let t = done.has(day(now)) ? now : now - 864e5;
  let n = 0;
  while (done.has(day(t))) {
    n++;
    t -= 864e5;
  }
  return n;
}

const ago = (iso, now) => {
  const mins = Math.round((now - Date.parse(iso)) / 60000);
  if (!Number.isFinite(mins)) return "";
  if (mins < 60) return `${Math.max(mins, 1)} min ago`;
  if (mins < 1440) return `${Math.round(mins / 60)} h ago`;
  return `${Math.round(mins / 1440)} days ago`;
};
const shortDay = (iso) => {
  const d = new Date(`${iso}T12:00:00Z`);
  return `${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][d.getUTCMonth()]} ${d.getUTCDate()}`;
};

// --- Previews ------------------------------------------------------------
// Each builder takes the shared context and returns a preview, or null when
// there isn't enough to show. A preview is:
//   { key, icon, name, title, sub, chips:[{icon,label}], days, bars, list, photos, blur, href, cta }

const BUILDERS = {
  local(ctx) {
    const p = localPlace(ctx.localCard);
    const w = weatherSummary(ctx.wx);
    const where = p.isDefault ? "New York City" : p.city;
    return {
      title: w ? `${w.temp}° and ${w.label.toLowerCase()} in ${where}` : `Weather and local news for ${where}`,
      sub: p.isDefault ? "Showing New York City until you set your zip" : `Your zip ${p.zip ?? ""}`.trim(),
      chips: w
        ? [
            { icon: "🌡️", label: `Feels like ${deg(w.feels)}` },
            w.wind != null && { icon: "💨", label: `Wind ${w.wind} mph` },
            w.humidity != null && { icon: "💧", label: `Humidity ${w.humidity}%` },
            w.sunset && { icon: "🌇", label: `Sunset ${w.sunset}` },
          ].filter(Boolean)
        : [{ icon: "☂️", label: "Umbrella, clothes, roads, air" }, { icon: "📰", label: "Local news in photos" }],
      days: w?.days ?? [],
      big: w ? { value: `${w.temp}°`, icon: w.icon } : null,
      cta: p.isDefault ? "See New York City · set your zip" : `Open ${p.city}`,
    };
  },

  cal(ctx) {
    if (!ctx.events?.length) return null;
    const today = localToday(new Date(ctx.now));
    const y = Number(today.slice(0, 4));
    const next = upcoming(expandItems(ctx.events, [y, y + 1]), today, 60).slice(0, 4);
    if (!next.length) return null;
    const first = next[0];
    return {
      title: `${first.emoji} ${first.name}`,
      sub: `${countdown(first, today)} · festivals, holidays and world events`,
      list: next.map((e) => ({ icon: e.emoji, label: e.name, note: countdown(e, today) })),
      photos: photosFrom(photosFor(first, ctx.stories, 3), 3),
    };
  },

  life() {
    return {
      title: "What today's news means for your household",
      sub: "Gas, groceries, rates and rent in plain numbers",
      chips: [
        { icon: "⛽", label: "Gas prices" },
        { icon: "🛒", label: "Groceries" },
        { icon: "🏦", label: "Loan rates" },
        { icon: "🏠", label: "Rent" },
        { icon: "🔒", label: "Stays on this device" },
      ],
    };
  },

  ba(ctx) {
    const list = ctx.landmarks ?? [];
    if (!list.length) return null;
    const dayNo = Math.floor(ctx.now / 864e5);
    const l = list[dayNo % list.length];
    const pl = l.compare?.place ?? {};
    return {
      title: l.title,
      sub: [pl.name, pl.country].filter(Boolean).join(", ") + " · seen from space",
      chips: [{ icon: "🛰", label: "NASA satellite pictures" }, { icon: "↔", label: "Slide between before and after" }],
      note: l.compare?.look ?? "",
    };
  },

  places(ctx) {
    const mine = ctx.places ?? [];
    if (!mine.length) {
      return {
        title: "Follow your hometown, anywhere in the world",
        sub: "Weather and news for up to 8 places",
        chips: [{ icon: "🏡", label: "Hometown" }, { icon: "🎓", label: "College town" }, { icon: "👨‍👩‍👧", label: "Family" }, { icon: "✈️", label: "Next trip" }],
      };
    }
    const wx = Array.isArray(ctx.placesWx) ? ctx.placesWx : ctx.placesWx ? [ctx.placesWx] : [];
    const list = mine.slice(0, 4).map((p, i) => {
      const w = weatherSummary(wx[i]);
      return { icon: w?.icon ?? "📍", label: p.name, note: w ? `${w.temp}° ${w.label}` : p.country ?? "" };
    });
    return { title: list.map((x) => x.label).join(" · "), sub: `Your ${mine.length} place${mine.length > 1 ? "s" : ""} right now`, list };
  },

  play(ctx) {
    const g = (ctx.games ?? [])[0];
    const streak = playStreak(ctx.guess, ctx.now);
    const photo = g?.rounds?.[0];
    return {
      title: g ? `Puzzle #${g.number}: where in the world is this?` : "Guess where today's news photos were taken",
      sub: `${g?.rounds?.length ?? 5} photos, 4 countries each · ${streak ? `🔥 ${streak}-day streak` : "start a streak today"}`,
      photos: photo ? [{ image: photo.image, title: "", source: photo.source ?? "" }] : [],
      blur: true,
    };
  },

  globe(ctx) {
    const { total, top } = topCountries(ctx.stories, 5);
    if (!total) return null;
    return { title: `The news from ${total} countries, on a spinning globe`, sub: `${top[0].label} has the most photos right now`, bars: top };
  },

  map(ctx) {
    const { total, top } = topCountries(ctx.stories, 5);
    if (!total) return null;
    return { title: `Today's photos come from ${total} countries`, sub: "Tap a country on the map to see its pictures", bars: top };
  },

  tv(ctx) {
    const photos = photosFrom(ctx.stories, 4);
    if (!photos.length) return null;
    return { title: "The news as a full-screen slideshow", sub: "Leave it on a TV or a spare screen", photos };
  },

  today(ctx) {
    const d = (ctx.digests ?? [])[0];
    const photos = photosFrom(d?.photos ?? ctx.stories, 4);
    if (!photos.length) return null;
    return { title: "The day in ten photos", sub: photos[0].title || "Tap through like stories", photos };
  },

  reel(ctx) {
    const d = (ctx.digests ?? [])[0];
    const photos = photosFrom(d?.photos ?? ctx.stories, 3);
    if (!photos.length) return null;
    return { title: "Today as a 60-second vertical reel", sub: "Watch it, or record it to share", photos, tall: true };
  },

  week(ctx) {
    const w = (ctx.weeks ?? [])[0];
    const photos = photosFrom(w?.photos, 4);
    if (!photos.length) return null;
    return { title: w.start ? `The week of ${shortDay(w.start)} in ten photos` : "The week in ten photos", sub: photos[0].title, photos };
  },

  time(ctx) {
    const days = (ctx.digests ?? []).filter((d) => d.photos?.length);
    const last = days[days.length - 1];
    const photos = photosFrom(last?.photos ?? ctx.stories, 4);
    if (!photos.length) return null;
    return {
      title: days.length > 1 ? `Scrub back through ${days.length} days of news` : "Scrub back through the month",
      sub: last?.date ? `As far back as ${shortDay(last.date)}` : "Drag the dial to any day",
      photos,
    };
  },

  about(ctx) {
    const sources = new Set((ctx.stories ?? []).map((s) => s.source).filter(Boolean));
    return {
      title: sources.size ? `${sources.size} newsrooms, ${ctx.stories.length} photos, ranked in the open` : "How we pick the stories",
      sub: "Sources, ranking rules and corrections",
      chips: [...sources].slice(0, 6).map((s) => ({ icon: "📰", label: s })),
    };
  },

  widget() {
    return {
      title: "Put today's photos on your own site",
      sub: "Copy one line of code. Free, no sign-up",
      chips: [{ icon: "🧩", label: "Any website" }, { icon: "🎨", label: "Light or dark" }, { icon: "⚡", label: "Updates every 30 minutes" }],
    };
  },
};

export const PREVIEW_KEYS = Object.keys(BUILDERS);

// key: the tile's f-<name> class without "f-"; tile: { name, icon, href } read from the page.
export function buildPreview(key, tile, ctx) {
  const make = BUILDERS[key];
  if (!make) return null;
  let p;
  try {
    p = make({ now: Date.now(), stories: [], ...ctx });
  } catch {
    p = null;
  }
  if (!p) return null;
  return { key, icon: tile.icon, name: tile.name, href: tile.href, cta: p.cta ?? `Open ${tile.name}`, chips: [], days: [], bars: [], list: [], photos: [], ...p };
}

// The front page slide: the top photos and how fresh they are.
export function homePreview(ctx) {
  const stories = ctx.stories ?? [];
  const photos = photosFrom(stories, 5);
  if (!photos.length) return null;
  const sources = new Set(stories.map((s) => s.source).filter(Boolean)).size;
  return {
    key: "home",
    icon: "📰",
    name: "Front page",
    title: photos[0].title || "Today's top story",
    sub: `${stories.length} photos from ${sources} newsrooms${ctx.updated ? ` · updated ${ago(ctx.updated, ctx.now ?? Date.now())}` : ""}`,
    photos,
    chips: [],
    days: [],
    bars: [],
    list: [],
    href: "#hero",
    cta: "See all photos",
    home: true,
  };
}

// The slideshow order: tile previews in the reader's tile order, with the
// front page slide first and again after every `every` tiles.
export function slideOrder(keys, { every = 4, home = true } = {}) {
  const out = [];
  keys.forEach((k, i) => {
    if (home && i % every === 0) out.push("home");
    out.push(k);
  });
  return out;
}

export const wrap = (i, n) => (n ? ((i % n) + n) % n : 0);
