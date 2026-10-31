// Calendar page: public holidays for up to three countries, festivals, world
// days and the main world events, as a month of pictures plus a "coming up"
// row with photos from today's news. Choices stay in localStorage on this
// device: calCountries (country codes) and calKinds. Nothing personal is asked.

import {
  KINDS, KIND_LABEL, MAX_COUNTRIES, flag, guessCountry, cleanCountries, fromNager, nationalFallback, expandItems, mergeAll,
  filterKinds, monthGrid, dayIndex, onDay, upcoming, countdown, dateRange, shortDate, photosFor, localToday, toICS, addDays,
} from "./calendar-lib.js";

const $ = (s) => document.querySelector(s);
const el = (tag, props = {}, kids = []) => {
  const n = Object.assign(document.createElement(tag), props);
  for (const k of [].concat(kids)) if (k != null) n.append(k);
  return n;
};
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
};

// A short built-in list for when the country list can't be fetched.
const FALLBACK_COUNTRIES = [
  ["US", "United States"], ["IN", "India"], ["GB", "United Kingdom"], ["CA", "Canada"], ["AU", "Australia"], ["DE", "Germany"], ["FR", "France"],
  ["MX", "Mexico"], ["BR", "Brazil"], ["JP", "Japan"], ["CN", "China"], ["SG", "Singapore"], ["AE", "United Arab Emirates"], ["ZA", "South Africa"], ["NG", "Nigeria"],
].map(([cc, name]) => ({ cc, name }));

const today = localToday();
const thisYear = Number(today.slice(0, 4));
const params = new URLSearchParams(location.search);
const startMonth = /^\d{4}-\d{2}$/.test(params.get("m") ?? "") ? params.get("m") : today.slice(0, 7);

const state = {
  countries: [],
  kinds: store.get("calKinds", KINDS).filter((k) => KINDS.includes(k)),
  month: startMonth,
  picked: /^\d{4}-\d{2}-\d{2}$/.test(params.get("d") ?? "") ? params.get("d") : today,
  names: new Map(),
  holidays: new Map(), // "US:2026" → items
  events: null,
  stories: [],
};
if (!state.kinds.length) state.kinds = [...KINDS];

const json = async (url) => {
  const res = await fetch(url);
  if (!res.ok) throw new Error(String(res.status));
  return res.json();
};

async function loadCountries() {
  let list = [];
  try {
    list = (await json("/api/holidays?list=countries")).countries ?? [];
  } catch {
    try {
      list = (await json("https://date.nager.at/api/v3/AvailableCountries")).map((c) => ({ cc: c.countryCode, name: c.name }));
    } catch {}
  }
  if (!list.length) list = FALLBACK_COUNTRIES;
  for (const [cc, v] of Object.entries(state.events?.national ?? {})) if (!list.some((c) => c.cc === cc)) list.push({ cc, name: v.name });
  list.sort((a, b) => a.name.localeCompare(b.name));
  for (const c of list) state.names.set(c.cc, c.name);
  return list;
}

// Holidays for one country and year: from this device's cache if fresh (a week),
// then our API, then Nager.Date directly, then the built-in list.
async function loadHolidays(cc, year) {
  const key = `${cc}:${year}`;
  if (state.holidays.has(key)) return;
  const cacheKey = `calHol:${key}`;
  const cached = store.get(cacheKey, null);
  let raw = cached && Date.now() - cached.at < 7 * 86400000 ? cached : null;
  if (!raw) {
    try {
      const r = await json(`/api/holidays?cc=${cc}&year=${year}`);
      raw = { holidays: r.holidays, unsupported: !!r.unsupported };
    } catch {
      try {
        const res = await fetch(`https://date.nager.at/api/v3/PublicHolidays/${year}/${cc}`);
        raw = res.status === 200 ? { holidays: await res.json() } : { holidays: [], unsupported: true };
      } catch {
        raw = null;
      }
    }
    if (raw) store.set(cacheKey, { ...raw, at: Date.now() });
  }
  let items = (raw?.holidays ?? []).map((h) => fromNager(h, cc)).filter(Boolean);
  if (!items.length) items = nationalFallback(state.events?.national, cc, year);
  state.holidays.set(key, { items, missing: !raw, unsupported: !!raw?.unsupported && !items.length });
}

function yearsInView() {
  const y = Number(state.month.slice(0, 4));
  return [...new Set([thisYear, Number(addDays(today, 60).slice(0, 4)), y])].sort();
}

async function ensureData() {
  await Promise.all(state.countries.flatMap((cc) => yearsInView().map((y) => loadHolidays(cc, y))));
}

function allItems() {
  const years = yearsInView();
  const hol = state.countries.flatMap((cc) => years.flatMap((y) => state.holidays.get(`${cc}:${y}`)?.items ?? []));
  return filterKinds(mergeAll(hol, expandItems(state.events?.items, years), state.countries), state.kinds);
}

// ---------------------------------------------------------------- rendering

const badgesFor = (e) => {
  const out = [];
  if (e.kind === "holiday") {
    for (const cc of e.ccs ?? [e.cc]) out.push(el("span", { className: `cal-badge${e.dayOff ? " off" : ""}`, textContent: `${flag(cc)} ${e.badge}` }));
    if (e.regions?.length) out.push(el("span", { className: "cal-badge", textContent: e.regions.slice(0, 6).join(", ") + (e.regions.length > 6 ? "…" : "") }));
  } else {
    out.push(el("span", { className: `cal-badge k-${e.kind}`, textContent: KIND_LABEL[e.kind].replace(/s$/, "") }));
    for (const cc of e.holidayIn ?? []) out.push(el("span", { className: "cal-badge off", textContent: `${flag(cc)} Day off` }));
    const kept = (e.where ?? []).filter((cc) => state.countries.includes(cc) && !(e.holidayIn ?? []).includes(cc));
    for (const cc of kept) out.push(el("span", { className: "cal-badge", textContent: `${flag(cc)} Widely kept` }));
    if (e.approx) out.push(el("span", { className: "cal-badge", textContent: "~ date may shift", title: "Depends on the moon or isn't fixed yet" }));
  }
  return out;
};

const wikiHref = (e) =>
  e.wiki ? `https://en.wikipedia.org/wiki/${encodeURIComponent(e.wiki).replace(/%23/g, "#")}` : `https://en.wikipedia.org/w/index.php?search=${encodeURIComponent(`${e.name} ${e.cc ? state.names.get(e.cc) ?? "" : ""}`.trim())}`;
const newsHref = (e) => `https://news.google.com/search?q=${encodeURIComponent(e.name)}`;

function bigCard(e, { lead = false } = {}) {
  const photo = photosFor(e, state.stories, 1)[0];
  const art = el("div", { className: `cal-art k-${e.kind}` });
  if (photo) {
    const img = el("img", { alt: "", loading: lead ? "eager" : "lazy", decoding: "async", referrerPolicy: "no-referrer" });
    img.onerror = () => img.remove();
    img.src = photo.image;
    art.append(img);
  }
  art.append(el("span", { className: "cal-emoji", textContent: e.emoji, ariaHidden: "true" }));
  art.append(el("span", { className: "cal-when", textContent: countdown(e, today) }));
  const body = el("div", { className: "cal-body" }, [
    el("b", { className: "cal-name", textContent: e.name }),
    el("span", { className: "cal-date", textContent: dateRange(e) + (e.local ? ` · ${e.local}` : "") }),
    el("span", { className: "cal-badges" }, badgesFor(e)),
    e.note ? el("span", { className: "cal-note", textContent: e.note }) : null,
    el("span", { className: "cal-links" }, [
      photo ? el("a", { href: photo.link, target: "_blank", rel: "noopener", textContent: "📷 In the news" }) : null,
      el("a", { href: wikiHref(e), target: "_blank", rel: "noopener", textContent: "About" }),
      el("a", { href: newsHref(e), target: "_blank", rel: "noopener", textContent: "Coverage" }),
      el("button", { type: "button", className: "cal-ics", textContent: "＋ Calendar", onclick: () => download([e], `${e.id}.ics`) }),
    ]),
  ]);
  return el("article", { className: `cal-card${lead ? " lead" : ""}` }, [art, body]);
}

function renderUpcoming(items) {
  const list = upcoming(items, today, 60);
  const lead = list.find((e) => e.kind !== "day" && e.kind !== "sky" && e.date >= today) ?? list[0];
  const row = $("#upcoming");
  row.replaceChildren(...(lead ? [bigCard(lead, { lead: true })] : []), ...list.filter((e) => e !== lead).slice(0, 18).map((e) => bigCard(e)));
  $("#upEmpty").hidden = list.length > 0;
}

function renderChips(countryList) {
  const box = $("#countries");
  const chips = state.countries.map((cc) =>
    el("span", { className: "chip on cal-cc" }, [
      `${flag(cc)} ${state.names.get(cc) ?? cc}`,
      state.countries.length > 1 ? el("button", { type: "button", className: "cal-x", ariaLabel: `Remove ${state.names.get(cc) ?? cc}`, textContent: "×", onclick: () => setCountries(state.countries.filter((c) => c !== cc)) }) : null,
    ]),
  );
  const pick = el("select", { className: "chip cal-add", ariaLabel: "Add a country" }, [
    el("option", { value: "", textContent: state.countries.length >= MAX_COUNTRIES ? `Up to ${MAX_COUNTRIES} countries` : "＋ Add a country" }),
    ...countryList.filter((c) => !state.countries.includes(c.cc)).map((c) => el("option", { value: c.cc, textContent: `${flag(c.cc)} ${c.name}` })),
  ]);
  pick.disabled = state.countries.length >= MAX_COUNTRIES;
  pick.onchange = () => pick.value && setCountries([...state.countries, pick.value]);
  box.replaceChildren(...chips, pick);

  $("#kinds").replaceChildren(
    ...KINDS.map((k) => {
      const b = el("button", { type: "button", className: `chip k-${k}${state.kinds.includes(k) ? " on" : ""}`, textContent: KIND_LABEL[k] });
      b.setAttribute("aria-pressed", String(state.kinds.includes(k)));
      b.onclick = () => {
        const next = state.kinds.includes(k) ? state.kinds.filter((x) => x !== k) : [...state.kinds, k];
        state.kinds = next.length ? next : [...KINDS];
        store.set("calKinds", state.kinds);
        render();
      };
      return b;
    }),
  );
}

function renderMonth(items) {
  const [y, m] = state.month.split("-").map(Number);
  const mondayFirst = state.countries[0] && !["US", "CA", "MX", "BR", "JP", "IN", "IL", "PH", "SA"].includes(state.countries[0]);
  const weeks = monthGrid(y, m - 1, { mondayFirst });
  const first = `${state.month}-01`;
  const last = weeks.flat().filter(Boolean).pop();
  const index = dayIndex(items, first, last);
  $("#monthTitle").textContent = new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString(undefined, { month: "long", year: "numeric", timeZone: "UTC" });
  const heads = (mondayFirst ? ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] : ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]).map((d) => el("span", { className: "cal-dow", textContent: d }));
  const cells = weeks.flat().map((d) => {
    if (!d) return el("span", { className: "cal-cell pad", ariaHidden: "true" });
    const on = index.get(d) ?? [];
    const off = on.some((e) => (e.kind === "holiday" && e.dayOff) || e.holidayIn?.length);
    const kinds = [...new Set(on.map((e) => e.kind))];
    const b = el("button", { type: "button", className: `cal-cell${d === today ? " today" : ""}${d === state.picked ? " picked" : ""}${off ? " off" : ""}${d < today ? " past" : ""}` }, [
      el("span", { className: "cal-num", textContent: String(Number(d.slice(8))) }),
      el("span", { className: "cal-emos", textContent: on.slice(0, 3).map((e) => e.emoji).join("") }),
      el("span", { className: "cal-dots" }, kinds.map((k) => el("i", { className: `k-${k}` }))),
    ]);
    b.setAttribute("aria-label", `${shortDate(d)}${on.length ? ": " + on.map((e) => e.name).join(", ") : ""}`);
    b.onclick = () => {
      state.picked = d;
      syncUrl();
      renderMonth(items);
      renderDay(items);
    };
    return b;
  });
  $("#grid").replaceChildren(...heads, ...cells);
}

function renderDay(items) {
  const d = state.picked;
  const on = onDay(items, d);
  const title = new Date(`${d}T00:00:00Z`).toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
  $("#dayTitle").textContent = d === today ? `Today · ${title}` : title;
  $("#dayList").replaceChildren(...(on.length ? on.map((e) => bigCard(e)) : [el("p", { className: "cal-quiet", textContent: "Nothing listed on this day. A quiet one." })]));
}

function renderNotes() {
  const notes = [];
  for (const cc of state.countries) {
    const info = yearsInView().map((y) => state.holidays.get(`${cc}:${y}`)).filter(Boolean);
    const name = state.names.get(cc) ?? cc;
    if (info.some((i) => i.missing && !i.items.length)) notes.push(`${flag(cc)} ${name}'s holidays couldn't be loaded right now. Try again in a minute.`);
    else if (info.some((i) => i.unsupported)) notes.push(`${flag(cc)} Our holiday source doesn't cover ${name} yet, so only festivals and world events show for it.`);
  }
  $("#notes").replaceChildren(...notes.map((t) => el("p", { textContent: t })));
}

let countryList = [];
function render() {
  const items = allItems();
  renderChips(countryList);
  renderUpcoming(items);
  renderMonth(items);
  renderDay(items);
  renderNotes();
  $("#icsAll").onclick = () => download(upcoming(items, today, 365), "holidays-and-events.ics");
}

function syncUrl() {
  const url = new URL(location.href);
  state.month === today.slice(0, 7) ? url.searchParams.delete("m") : url.searchParams.set("m", state.month);
  state.picked === today ? url.searchParams.delete("d") : url.searchParams.set("d", state.picked);
  history.replaceState(null, "", url);
}

async function setCountries(list) {
  state.countries = cleanCountries(list);
  if (!state.countries.length) state.countries = ["US"];
  store.set("calCountries", state.countries);
  render();
  await ensureData();
  render();
}

async function moveMonth(step) {
  let [y, m] = state.month.split("-").map(Number);
  m += step;
  if (m < 1) [y, m] = [y - 1, 12];
  if (m > 12) [y, m] = [y + 1, 1];
  if (step === 0) [y, m] = today.slice(0, 7).split("-").map(Number);
  state.month = `${y}-${String(m).padStart(2, "0")}`;
  state.picked = step === 0 ? today : state.month === today.slice(0, 7) ? today : `${state.month}-01`;
  syncUrl();
  render();
  await ensureData();
  render();
}

function download(list, name) {
  const blob = new Blob([toICS(list)], { type: "text/calendar" });
  const a = el("a", { href: URL.createObjectURL(blob), download: name });
  document.body.append(a);
  a.click();
  setTimeout(() => (URL.revokeObjectURL(a.href), a.remove()), 1000);
}

async function start() {
  $("#prev").onclick = () => moveMonth(-1);
  $("#next").onclick = () => moveMonth(1);
  $("#todayBtn").onclick = () => moveMonth(0);
  $("#todayBig").textContent = new Date().toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" });

  const [events, news] = await Promise.all([
    json("events.json").catch(() => ({ items: [], national: {} })),
    json("data/news.json").catch(() => ({ stories: [] })),
  ]);
  state.events = events;
  state.stories = news.stories ?? [];
  countryList = await loadCountries();
  const saved = cleanCountries(store.get("calCountries", []));
  const fromUrl = cleanCountries((params.get("c") ?? "").split(","));
  state.countries = fromUrl.length ? fromUrl : saved.length ? saved : [guessCountry(navigator.languages ?? [navigator.language], new Set(countryList.map((c) => c.cc)))];
  render();
  await ensureData();
  render();
  document.body.classList.add("ready");
}

start();
