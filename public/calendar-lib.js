// Pure helpers for the Calendar page (calendar.html): public holidays for the
// reader's countries, festivals, world days and the main world events, laid out
// as a month of pictures. No network and no DOM here, so it is tested in
// test/calendar.test.mjs.
//
// Everything the reader picks (which countries, which kinds) stays on the
// device in localStorage. Nothing personal is asked for.

const DAY = 86400000;
export const MAX_COUNTRIES = 3;
export const KINDS = ["holiday", "festival", "event", "day", "sky"];
export const KIND_LABEL = { holiday: "Holidays", festival: "Festivals", event: "World events", day: "World days", sky: "Sky" };

export const isoDay = (ms) => new Date(ms).toISOString().slice(0, 10);
const ms = (date) => Date.parse(`${date}T00:00:00Z`);
export const addDays = (date, n) => isoDay(ms(date) + n * DAY);

// The reader's own calendar date (not UTC), so "today" flips at their midnight.
export function localToday(now = new Date()) {
  const d = now instanceof Date ? now : new Date(now);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export const daysBetween = (from, to) => Math.round((ms(to) - ms(from)) / DAY);

// 🇺🇸 from "US".
export const flag = (cc) => (/^[A-Z]{2}$/.test(cc ?? "") ? String.fromCodePoint(...[...cc].map((c) => 0x1f1a5 + c.charCodeAt(0))) : "🏳️");

// A first guess at the reader's country from the browser's language setting
// (en-US → US, hi-IN → IN). Never asks for a location.
export function guessCountry(languages = [], available = null) {
  for (const lang of languages) {
    const m = /^[a-z]{2,3}[-_]([A-Za-z]{2})\b/.exec(lang ?? "");
    const cc = m?.[1]?.toUpperCase();
    if (cc && (!available || available.has(cc))) return cc;
  }
  return "US";
}

export function cleanCountries(list) {
  const out = [];
  for (const cc of Array.isArray(list) ? list : []) {
    const c = String(cc ?? "").toUpperCase();
    if (/^[A-Z]{2}$/.test(c) && !out.includes(c)) out.push(c);
  }
  return out.slice(0, MAX_COUNTRIES);
}

// ---------------------------------------------------------------- holidays

const TYPE_ORDER = ["Public", "Bank", "Optional", "School", "Authorities", "Observance"];

// One Nager.Date holiday → one calendar item. US national public holidays are
// the federal ones, so they are named that way.
export function fromNager(h, cc) {
  if (!h?.date || !/^\d{4}-\d{2}-\d{2}$/.test(h.date) || !h.name) return null;
  const types = Array.isArray(h.types) ? h.types : ["Public"];
  const type = TYPE_ORDER.find((t) => types.includes(t)) ?? "Public";
  const national = h.global !== false;
  const regions = Array.isArray(h.counties) ? h.counties.map((c) => String(c).split("-").pop()).slice(0, 12) : [];
  let badge;
  if (type === "Public") badge = !national ? (cc === "US" ? "In some states" : "In some regions") : cc === "US" ? "Federal holiday" : "Public holiday";
  else badge = { Bank: "Bank holiday", Optional: "Optional day off", School: "School holiday", Authorities: "Offices closed", Observance: "Observance" }[type];
  return {
    id: `${cc}-${h.date}-${slug(h.name)}`,
    date: h.date,
    end: h.date,
    name: h.name,
    local: h.localName && h.localName !== h.name ? h.localName : null,
    emoji: holidayEmoji(h.name),
    kind: "holiday",
    cc,
    badge,
    dayOff: type === "Public" && national,
    regions: national ? [] : regions,
    terms: termsFrom(h.name),
    wiki: null,
  };
}

const slug = (s) => String(s).toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);

// Words in a holiday's name worth looking for in today's headlines.
const STOP = new Set(["day", "the", "of", "and", "s", "holiday", "national", "public", "bank", "observed", "monday", "friday", "birthday", "first", "second", "new"]);
export function termsFrom(name) {
  const n = String(name).toLowerCase().replace(/['’]s\b/g, "");
  const words = n.split(/[^a-z0-9à-ÿ]+/).filter((w) => w.length > 3 && !STOP.has(w));
  return [n.trim(), ...words].filter((t, i, a) => t && a.indexOf(t) === i);
}

const EMOJI = [
  [/new year/i, "🎆"], [/christmas|xmas|nativity/i, "🎄"], [/boxing|st\.? stephen/i, "🎁"], [/easter|good friday|holy|ascension|whit|pentecost|corpus christi|assumption|all saints|epiphany/i, "⛪"],
  [/independence|national day|republic|constitution|liberation|freedom|revolution|unity|statehood|federation|union/i, "🎉"],
  [/labou?r|may day|workers/i, "🛠️"], [/thanksgiving/i, "🦃"], [/memorial|veterans|remembrance|armistice|heroes|martyr|anzac/i, "🎖️"],
  [/martin luther king/i, "✊"], [/juneteenth/i, "✊🏾"], [/president|washington|lincoln/i, "🏛️"], [/columbus|indigenous/i, "🧭"],
  [/king|queen|monarch|emperor|sovereign/i, "👑"], [/mother/i, "💐"], [/father/i, "👔"], [/child/i, "🧒"], [/women/i, "♀️"],
  [/eid|ramadan|islamic|hijri|ashura|mawlid|prophet/i, "🌙"], [/diwali|deepavali/i, "🪔"], [/lunar|chinese new|spring festival|tet\b/i, "🧧"],
  [/buddha|vesak/i, "🪷"], [/yom|rosh|passover|hanukkah|purim|shavuot|sukkot/i, "✡️"], [/carnival|shrove|mardi/i, "🎭"],
  [/canada/i, "🍁"], [/australia/i, "🦘"], [/victoria/i, "👑"], [/family|civic|heritage|culture/i, "🏡"], [/summer/i, "☀️"], [/autumn|mid-autumn/i, "🍂"],
];
export function holidayEmoji(name) {
  for (const [re, e] of EMOJI) if (re.test(name)) return e;
  return "📅";
}

// Public holidays for countries Nager.Date doesn't cover, from events.json.
export function nationalFallback(national, cc, year) {
  const entry = national?.[cc];
  if (!entry) return [];
  return entry.holidays.map((h) => ({
    id: `${cc}-${year}-${h.md}-${slug(h.name)}`,
    date: `${year}-${h.md}`,
    end: `${year}-${h.md}`,
    name: h.name,
    local: null,
    emoji: h.emoji ?? "🎉",
    kind: "holiday",
    cc,
    badge: "Public holiday",
    dayOff: true,
    regions: [],
    terms: termsFrom(h.name),
    wiki: null,
  }));
}

// ---------------------------------------------------------------- festivals and events

// events.json items → dated items for the given years. Yearly ones ('md')
// repeat; moving ones keep only the dates listed.
export function expandItems(items, years) {
  const out = [];
  for (const it of Array.isArray(items) ? items : []) {
    const runs = [];
    if (it.md) for (const y of years) runs.push({ date: `${y}-${it.md}`, end: it.end ? `${y}-${it.end}` : `${y}-${it.md}` });
    for (const d of it.dates ?? []) if (years.includes(Number(d.date.slice(0, 4)))) runs.push({ date: d.date, end: d.end ?? d.date });
    for (const r of runs) {
      if (Number.isNaN(ms(r.date))) continue;
      out.push({
        id: `${it.id}-${r.date.slice(0, 4)}`,
        date: r.date,
        end: r.end < r.date ? r.date : r.end,
        name: it.name,
        local: null,
        emoji: it.emoji ?? "📅",
        kind: it.kind ?? "event",
        cc: null,
        where: it.where ?? [],
        off: it.off ?? [],
        approx: !!it.approx,
        note: it.note ?? null,
        terms: (it.terms ?? []).map((t) => t.toLowerCase()),
        wiki: it.wiki ?? null,
      });
    }
  }
  return out;
}

// Festivals that are also a public holiday in one of the reader's countries
// (Christmas Day, Diwali in Singapore) appear once: the festival keeps its
// picture and the holiday's badge is added to it.
export function mergeAll(holidays, items, countries = []) {
  const out = items.map((it) => ({ ...it, holidayIn: it.off.filter((c) => countries.includes(c)), alsoNamed: [] }));
  const rest = [];
  for (const h of holidays) {
    const twin = out.find((it) => it.kind === "festival" && sameDay(h.date, it) && it.terms.some((t) => nameHas(h.name, t) || nameHas(h.local ?? "", t)));
    if (twin) {
      if (h.dayOff && !twin.holidayIn.includes(h.cc)) twin.holidayIn.push(h.cc);
      if (!twin.alsoNamed.includes(h.name) && h.name !== twin.name) twin.alsoNamed.push(h.name);
    } else rest.push(h);
  }
  // Two countries with the same holiday on the same day (New Year's Day) show
  // as one card with both flags.
  const byKey = new Map();
  for (const h of rest) {
    const key = `${h.date}|${slug(h.name)}`;
    const seen = byKey.get(key);
    if (seen) {
      seen.ccs.push(h.cc);
      seen.dayOff ||= h.dayOff;
    } else byKey.set(key, { ...h, ccs: [h.cc] });
  }
  return [...byKey.values(), ...out].sort(byDate);
}

const sameDay = (date, it) => date >= it.date && date <= it.end;
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const nameHas = (name, term) => term && new RegExp(`(^|[^\\p{L}])${esc(term)}($|[^\\p{L}])`, "iu").test(name);

const KIND_RANK = { holiday: 0, festival: 1, event: 2, day: 3, sky: 4 };
export const byDate = (a, b) => a.date.localeCompare(b.date) || KIND_RANK[a.kind] - KIND_RANK[b.kind] || a.name.localeCompare(b.name);

// The kinds the reader switched on. Festivals and days kept mainly elsewhere
// still show; those kept in the reader's countries are marked.
export function filterKinds(all, kinds) {
  const on = new Set(kinds?.length ? kinds : KINDS);
  return all.filter((e) => on.has(e.kind));
}

// ---------------------------------------------------------------- views

// Weeks of a month for the grid, Sunday or Monday first. Each cell is a date
// string, or null for the padding before the 1st and after the last day.
export function monthGrid(year, month, { mondayFirst = false } = {}) {
  const first = new Date(Date.UTC(year, month, 1));
  const days = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const lead = (first.getUTCDay() + (mondayFirst ? 6 : 0)) % 7;
  const cells = [...Array(lead).fill(null), ...Array.from({ length: days }, (_, i) => isoDay(Date.UTC(year, month, i + 1)))];
  while (cells.length % 7) cells.push(null);
  const weeks = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}

// What is on a given day (multi-day events count on every day they run).
export const onDay = (all, date) => all.filter((e) => date >= e.date && date <= e.end);

// Index for the grid: date → items, spreading multi-day runs over each day
// (capped so a month-long event doesn't fill every cell).
export function dayIndex(all, from, to) {
  const map = new Map();
  for (const e of all) {
    if (e.end < from || e.date > to) continue;
    const long = daysBetween(e.date, e.end) > 10;
    for (let d = e.date > from ? e.date : from; d <= e.end && d <= to; d = addDays(d, 1)) {
      if (long && d !== e.date && d !== e.end) continue;
      if (!map.has(d)) map.set(d, []);
      map.get(d).push(e);
    }
  }
  return map;
}

// The next things to look forward to, soonest first, including anything on now.
export function upcoming(all, today, days = 60) {
  const until = addDays(today, days);
  return all.filter((e) => e.end >= today && e.date <= until).sort(byDate);
}

export function countdown(e, today) {
  const n = daysBetween(today, e.date);
  if (n > 0) return n === 1 ? "Tomorrow" : n < 14 ? `In ${n} days` : n < 60 ? `In ${Math.round(n / 7)} weeks` : `In ${Math.round(n / 30)} months`;
  if (e.end > today && e.end !== e.date) return `On now · until ${shortDate(e.end)}`;
  if (n === 0) return "Today";
  return n === -1 ? "Yesterday" : `${-n} days ago`;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
export const shortDate = (date) => `${MONTHS[Number(date.slice(5, 7)) - 1]} ${Number(date.slice(8, 10))}`;
export const weekday = (date) => WEEKDAYS[new Date(ms(date)).getUTCDay()];
export function dateRange(e) {
  if (e.end === e.date) return `${weekday(e.date)}, ${shortDate(e.date)}`;
  const sameMonth = e.date.slice(0, 7) === e.end.slice(0, 7);
  return `${shortDate(e.date)} – ${sameMonth ? Number(e.end.slice(8, 10)) : shortDate(e.end)}`;
}

// Photos from today's feed about this day, by whole-word match on headlines.
export function photosFor(e, stories, max = 4) {
  if (!e.terms?.length) return [];
  const res = e.terms.filter((t) => t.length > 3).map((t) => new RegExp(`(^|[^\\p{L}])${esc(t)}($|[^\\p{L}])`, "iu"));
  if (!res.length) return [];
  return (stories ?? []).filter((s) => s.image && res.some((re) => re.test(s.title ?? ""))).slice(0, max);
}

// Moving dates in events.json run out each year. Lists festivals with nothing
// dated in the next `days` days after their last listed date.
export function staleItems(items, today, days = 60) {
  const limit = addDays(today, days);
  return (items ?? []).filter((it) => !it.md && it.kind !== "event" && it.kind !== "sky" && it.dates?.length && it.dates.every((d) => (d.end ?? d.date) < limit)).map((it) => it.id);
}

// An .ics file of what's shown, for the reader's own calendar app. Built on the device.
export function toICS(list, now = Date.now()) {
  const escTxt = (s) => String(s).replace(/[\\;,]/g, (c) => `\\${c}`).replace(/\n/g, "\\n");
  const stamp = new Date(now).toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "");
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Just Visual News//Calendar//EN", "CALSCALE:GREGORIAN", "X-WR-CALNAME:Holidays & events · Just Visual News"];
  for (const e of list) {
    lines.push(
      "BEGIN:VEVENT",
      `UID:${e.id}@justvisualnews`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${e.date.replace(/-/g, "")}`,
      `DTEND;VALUE=DATE:${addDays(e.end, 1).replace(/-/g, "")}`,
      `SUMMARY:${escTxt(`${e.emoji ?? ""} ${e.name}`.trim())}`,
      "TRANSP:TRANSPARENT",
    );
    const about = [e.badge, e.approx ? "Date may shift by a day" : null, e.note].filter(Boolean).join(". ");
    if (about) lines.push(`DESCRIPTION:${escTxt(about)}`);
    lines.push("END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return lines.join("\r\n") + "\r\n";
}
