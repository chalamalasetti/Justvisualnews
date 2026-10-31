// For My Life, R3: the decision calendar, a record of past briefings, and bill
// comparisons. Pure functions (tested in test/life-plan.test.mjs); everything
// they work on stays in this browser's localStorage, like the profile.

import { toD, fixed, usd } from "./life-lib.js";

export const DATES_KEY = "lifeDates";
export const HISTORY_KEY = "lifeHistory";
export const BILLS_KEY = "lifeBills";
const DAY = 86400000;

// ---------------------------------------------------------------- calendar

// Dates the reader adds. Each ties to a topic and a proportionate, factual tip.
export const DATE_KINDS = {
  lease: { label: "Lease renewal", icon: "🏠", domain: "housing", tip: "Asking rents for similar homes nearby are the best comparison before you renew." },
  mortgage: { label: "Mortgage rate reset", icon: "🏦", domain: "rates", tip: "Your loan papers say how the new rate is set and when you'll be told." },
  insurance: { label: "Insurance renewal", icon: "🛡", domain: "housing", tip: "Your renewal notice shows the new premium. Comparing a couple of quotes is free." },
  utility: { label: "Energy plan ends", icon: "💡", domain: "energy", tip: "Your provider's published rates show what you'd pay after the plan ends." },
  school: { label: "School or college deadline", icon: "🎓", domain: "education", tip: "Check the deadline and who qualifies on the school's site or studentaid.gov." },
  other: { label: "Something else", icon: "📌", domain: null, tip: "" },
};

// Scheduled Federal Reserve rate decisions (second day of each meeting), as
// published at federalreserve.gov/monetarypolicy/fomccalendars.htm.
export const FED_DECISIONS = ["2026-01-28", "2026-03-18", "2026-04-29", "2026-06-17", "2026-07-29", "2026-09-16", "2026-10-28", "2026-12-09"];

// The BLS jobs report usually comes out on the first Friday of the month.
export function firstFriday(year, month) {
  const d = new Date(Date.UTC(year, month, 1));
  while (d.getUTCDay() !== 5) d.setUTCDate(d.getUTCDate() + 1);
  // New Year's Day is a holiday; the report then comes a week later.
  if (month % 12 === 0 && d.getUTCDate() === 1) d.setUTCDate(8);
  return d.toISOString().slice(0, 10);
}

const isoDay = (ms) => new Date(ms).toISOString().slice(0, 10);
const validDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s ?? "") && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));

export function cleanDates(list) {
  return (Array.isArray(list) ? list : [])
    .filter((d) => d && validDate(d.date) && DATE_KINDS[d.kind])
    // No free text: a date and a kind only, so nothing personal can be typed in.
    .map((d) => ({ id: String(d.id ?? `${d.kind}-${d.date}`).slice(0, 40), date: d.date, kind: d.kind }))
    .slice(0, 50);
}

// Everything coming up within `days`: the reader's own dates plus official
// release dates for the topics they care about. Sorted, soonest first.
export function upcoming(dates, { now = Date.now(), days = 90, topics = null } = {}) {
  const from = isoDay(now);
  const to = isoDay(now + days * DAY);
  const out = [];
  for (const d of cleanDates(dates)) {
    if (d.date < from || d.date > to) continue;
    const k = DATE_KINDS[d.kind];
    out.push({ ...d, own: true, icon: k.icon, title: k.label, domain: k.domain, tip: k.tip });
  }
  const want = (t) => !topics || topics.includes(t);
  if (want("rates"))
    for (const date of FED_DECISIONS) if (date >= from && date <= to) out.push({ id: `fed-${date}`, date, kind: "official", icon: "🏦", title: "Federal Reserve rate decision", domain: "rates", tip: "Scheduled. Banks often reprice some products in the weeks after a change.", source: "https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm" });
  if (want("work")) {
    const n = new Date(now);
    for (let i = 0; i < 4; i++) {
      const date = firstFriday(n.getUTCFullYear(), n.getUTCMonth() + i);
      if (date >= from && date <= to) out.push({ id: `jobs-${date}`, date, kind: "official", icon: "💼", title: "US jobs report (usually this day)", domain: "work", tip: "New job numbers for your field come out with it.", source: "https://www.bls.gov/schedule/news_release/empsit.htm" });
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || (a.own ? -1 : 1));
}

export const daysUntil = (date, now = Date.now()) => Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${isoDay(now)}T00:00:00Z`)) / DAY);

// An .ics file for the reader's own calendar app. Built on the device; nothing is uploaded.
export function toICS(events, now = Date.now()) {
  const esc = (s) => String(s).replace(/[\\;,]/g, (c) => `\\${c}`).replace(/\n/g, "\\n");
  const stamp = new Date(now).toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "");
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Just Visual News//For My Life//EN", "CALSCALE:GREGORIAN"];
  for (const e of events) {
    const day = e.date.replace(/-/g, "");
    const next = isoDay(Date.parse(`${e.date}T00:00:00Z`) + DAY).replace(/-/g, "");
    lines.push("BEGIN:VEVENT", `UID:${e.id}@justvisualnews`, `DTSTAMP:${stamp}`, `DTSTART;VALUE=DATE:${day}`, `DTEND;VALUE=DATE:${next}`, `SUMMARY:${esc(`${e.icon ?? ""} ${e.title}`.trim())}`);
    if (e.tip) lines.push(`DESCRIPTION:${esc(e.tip)}`);
    lines.push("END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return lines.join("\r\n") + "\r\n";
}

// ---------------------------------------------------------------- history

const KEEP_DAYS = 180;

// One line per topic per day: what the briefing said, how it applied, and the
// figure behind it. Kept on this device for 180 days.
export function recordHistory(history, result, data, now = Date.now()) {
  const day = isoDay(now);
  const list = (Array.isArray(history) ? history : []).filter((h) => h.day >= isoDay(now - KEEP_DAYS * DAY));
  for (const ins of [...(result?.insights ?? []), ...(result?.more ?? []), ...(result?.checked ?? [])]) {
    const id = ins.series?.[0];
    const s = id && data?.series?.[id];
    const entry = {
      day,
      domain: ins.domain,
      headline: ins.headline,
      applicability: ins.applicability,
      figure: s ? { id, date: s.latest.date, value: s.latest.value, ...(s.yoy != null && { yoy: s.yoy }) } : null,
    };
    const i = list.findIndex((h) => h.day === day && h.domain === ins.domain);
    if (i >= 0) list[i] = entry;
    else list.push(entry);
  }
  return list.sort((a, b) => a.day.localeCompare(b.day)).slice(-1500);
}

// Past entries for a topic, newest first, keeping only days when something changed.
export function changesFor(history, domain) {
  const rows = (history ?? []).filter((h) => h.domain === domain).sort((a, b) => a.day.localeCompare(b.day));
  const out = [];
  for (const h of rows) {
    const prev = out.at(-1);
    if (!prev || prev.headline !== h.headline || prev.applicability !== h.applicability || prev.figure?.date !== h.figure?.date) out.push(h);
  }
  return out.reverse();
}

// ---------------------------------------------------------------- bills

// What each kind of bill can be compared with, and how its usage is measured.
export const BILL_KINDS = {
  electricity: { label: "Electricity", icon: "💡", series: "electricity", unit: "kWh", priceUnit: "USD/kWh" },
  gas: { label: "Natural gas", icon: "🔥", series: "pipedgas", unit: "therm", priceUnit: "USD/therm" },
  fuel: { label: "Fuel", icon: "⛽", series: "gas", unit: "gallon", priceUnit: "USD/gallon" },
  groceries: { label: "Groceries", icon: "🛒", series: "food" },
  rent: { label: "Rent", icon: "🏠", series: "rent" },
  insurance: { label: "Home or renters insurance", icon: "🛡", series: "insurance" },
  water: { label: "Water", icon: "🚰" },
  internet: { label: "Internet or phone", icon: "📶" },
  other: { label: "Other", icon: "🧾" },
};

const money = /^\d{1,7}(\.\d{1,2})?$/;
const amountOk = (s) => money.test(String(s ?? "").trim());
export function cleanBills(list) {
  return (Array.isArray(list) ? list : [])
    .filter((b) => b && BILL_KINDS[b.kind] && /^\d{4}-\d{2}$/.test(b.month ?? "") && amountOk(b.amount))
    .map((b) => ({
      id: String(b.id ?? `${b.kind}-${b.month}`).slice(0, 40),
      kind: b.kind,
      month: b.month,
      amount: String(b.amount).trim(),
      ...(b.usage != null && b.usage !== "" && /^\d{1,7}(\.\d{1,3})?$/.test(String(b.usage).trim()) && { usage: String(b.usage).trim() }),
    }))
    .slice(0, 300);
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const monthLabel = (ym) => `${MONTHS[Number(ym.slice(5)) - 1]} ${ym.slice(0, 4)}`;

// Percentage change a → b with exact decimals, one place.
function pctChange(a, b) {
  const A = toD(a);
  if (A === 0n) return null;
  return fixed(((toD(b) - A) * 100n * 10n ** 9n) / A, 1);
}

// The official figure for a month: the monthly point, or for weekly series
// the last one inside that month.
function officialFor(series, ym) {
  const pts = (series?.history ?? []).filter((p) => p.date.slice(0, 7) === ym);
  return pts.at(-1) ?? null;
}

// Compare a reader's two latest bills of each kind with each other and with
// the official price change over the same months. Never adds bills together.
export function compareBills(bills, data) {
  const out = [];
  const byKind = {};
  for (const b of cleanBills(bills)) (byKind[b.kind] ??= []).push(b);
  for (const [kind, list] of Object.entries(byKind)) {
    const meta = BILL_KINDS[kind];
    list.sort((a, b) => a.month.localeCompare(b.month));
    const last = list.at(-1);
    const prev = [...list].reverse().find((b) => b.month < last.month) ?? null;
    const row = { kind, label: meta.label, icon: meta.icon, last, prev, lines: [], refs: [] };
    if (!prev) {
      row.lines.push(`${monthLabel(last.month)}: ${usd(toD(last.amount))}. Add an earlier bill to see the change.`);
      out.push(row);
      continue;
    }
    const ch = pctChange(prev.amount, last.amount);
    const diff = toD(last.amount) - toD(prev.amount);
    row.change = ch;
    row.lines.push(
      `Your bill went from ${usd(toD(prev.amount))} in ${monthLabel(prev.month)} to ${usd(toD(last.amount))} in ${monthLabel(last.month)}` +
        (diff === 0n ? ", the same." : `, ${diff > 0n ? "up" : "down"} ${usd(diff < 0n ? -diff : diff)} (${ch.replace("-", "−")}%).`),
    );
    if (meta.unit && prev.usage && last.usage && toD(prev.usage) > 0n && toD(last.usage) > 0n) {
      const ratePrev = (toD(prev.amount) * 10n ** 9n) / toD(prev.usage);
      const rateLast = (toD(last.amount) * 10n ** 9n) / toD(last.usage);
      row.lines.push(
        `Per ${meta.unit}, including fixed charges and taxes, that's ${usd(ratePrev, 3)} then ${usd(rateLast, 3)}. Usage went from ${prev.usage} to ${last.usage} ${meta.unit === "kWh" || last.usage === "1" ? meta.unit : meta.unit + "s"}.`,
      );
    }
    const s = meta.series && data?.series?.[meta.series];
    const src = s && data.sources?.find((x) => x.id === meta.series);
    const a = s && officialFor(s, prev.month);
    const b = s && officialFor(s, last.month);
    if (a && b) {
      const och = pctChange(String(a.value), String(b.value));
      row.official = och;
      row.refs = [`ev_${meta.series}_${a.date}`, `ev_${meta.series}_${b.date}`];
      row.lines.push(`Over the same months, the official ${src.label.replace(/, US.*$/, "").toLowerCase()} figure changed ${och.startsWith("-") ? "−" + och.slice(1) : "+" + och}%.`);
      row.lines.push("Seasons, how much you used, and changes to your plan or provider can all explain a difference. This compares; it doesn't judge.");
      row.source = src;
    } else if (meta.series) {
      row.lines.push("There's no official figure for both of these months yet, so there's nothing to compare with.");
    }
    out.push(row);
  }
  return out;
}
