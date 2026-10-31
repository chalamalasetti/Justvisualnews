// Change detection for the family-updates ingestion (scripts/family.mjs).
//
// Every adapter turns a source document into plain records with typed fields.
// This module decides, record by record, whether anything *material* changed:
//   - The material hash covers typed fields only (type, title words, dates,
//     status, places, facts). Excerpt wording, HTML, whitespace, ordering and
//     counters are not in it, so formatting noise never makes a new version.
//   - A changed date, place, status or amount makes a new version that keeps the
//     before and after values.
//   - A record that disappears from the source is not treated as canceled: it
//     goes to "revalidate" and is dropped quietly once it has ended. Only a source
//     that explicitly says so (an NWS "Cancel") can withdraw an event.
//   - Records from the same reporting lineage (an NWS update that references an
//     earlier alert) stay one event; copies never count as extra corroboration.
// Version ids are derived from content, so two runs over the same input produce
// the same versions: running twice, or concurrently, never duplicates anything.

import { createHash } from "node:crypto";

export const MATERIAL_FIELDS = ["type", "title", "start", "end", "status", "geo", "facts"];
const MAX_VERSIONS = 4;
// About half a day of 30-minute runs before an unlisted item is dropped as gone (still never "canceled").
const MISSING_RUNS_LIMIT = 24;

const norm = (s) => String(s ?? "").normalize("NFKC").replace(/\s+/g, " ").trim().toLowerCase();

function canonical(v) {
  if (Array.isArray(v)) return [...v].map(canonical).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
  if (v && typeof v === "object") return Object.fromEntries(Object.keys(v).sort().map((k) => [k, canonical(v[k])]));
  if (typeof v === "string") return norm(v);
  return v ?? null;
}

export const materialOf = (rec) => Object.fromEntries(MATERIAL_FIELDS.map((f) => [f, canonical(rec[f])]));
export const materialHash = (rec) => createHash("sha256").update(JSON.stringify(materialOf(rec))).digest("hex").slice(0, 16);
export const versionId = (key, hash) => createHash("sha256").update(`${key}|${hash}`).digest("hex").slice(0, 12);

// Which typed fields differ, with their values before and after.
export function diff(before, after) {
  const a = materialOf(before);
  const b = materialOf(after);
  const out = [];
  for (const f of MATERIAL_FIELDS) {
    if (f === "facts" || f === "geo") {
      for (const k of new Set([...Object.keys(a[f] ?? {}), ...Object.keys(b[f] ?? {})])) {
        if (JSON.stringify(a[f]?.[k] ?? null) !== JSON.stringify(b[f]?.[k] ?? null)) out.push({ field: `${f}.${k}`, before: before[f]?.[k] ?? null, after: after[f]?.[k] ?? null });
      }
    } else if (JSON.stringify(a[f]) !== JSON.stringify(b[f])) {
      out.push({ field: f, before: before[f] ?? null, after: after[f] ?? null });
    }
  }
  return out;
}

// Over once its end has passed. Items without an end (a rate case, a price, an
// open-ended alert) stay until the source stops listing them.
const ended = (ev, now) => {
  if (!ev.end) return false;
  const t = Date.parse(ev.end.length === 10 ? `${ev.end}T23:59:59-05:00` : ev.end);
  return Number.isFinite(t) && t < now;
};

// Merge one source's fresh records into its previous events.
//   prev:    events from the last good run (array), or []
//   records: what the adapter extracted now
// Returns { events, stats } where stats counts new, changed, unchanged,
// revalidating and dropped events. Pure: no I/O, no clock beyond `now`.
//   absenceEnds: the source's own contract says a missing item has ended (a
//   GTFS-realtime FULL_DATASET feed, the NWS "active alerts" list), so it is
//   dropped as ended rather than put up for revalidation.
export function mergeSource(prev = [], records = [], { now = Date.now(), maxEvents = 200, absenceEnds = false, partial = false } = {}) {
  // partial: the fetch hit its row limit, so a missing item says nothing at all.
  const iso = new Date(now).toISOString();
  const byKey = new Map(prev.map((e) => [e.key, e]));
  // Lineage: a record that references an earlier native id joins that event.
  const byNative = new Map();
  for (const e of prev) for (const id of [e.nativeId, ...(e.lineage ?? [])]) byNative.set(`${e.sid}:${id}`, e.key);
  const stats = { new: 0, changed: 0, unchanged: 0, revalidate: 0, dropped: 0, withdrawn: 0, merged: 0 };
  const out = new Map();
  const seenHash = new Map(); // exact duplicates within this batch

  for (const r of records) {
    const hash = materialHash(r);
    const refKey = (r.references ?? []).map((id) => byNative.get(`${r.sid}:${id}`) ?? (out.has(`${r.sid}:${id}`) ? `${r.sid}:${id}` : null)).find(Boolean);
    const key = byKey.has(r.key) || out.has(r.key) ? r.key : refKey ?? r.key;
    if (seenHash.get(key) === hash) continue; // the same record twice in one document
    const before = out.get(key) ?? byKey.get(key);
    const lineage = [...new Set([...(before?.lineage ?? []), ...(r.references ?? []), ...(before && before.nativeId !== r.nativeId ? [before.nativeId] : [])])].filter((id) => id !== r.nativeId);
    if (key !== r.key) stats.merged++;
    const base = { ...r, key, hash, lineage, firstSeen: before?.firstSeen ?? iso, lastSeen: iso, missingRuns: 0 };
    delete base.references;
    if (!before) {
      out.set(key, { ...base, v: 1, vid: versionId(key, hash), changedAt: iso, state: r.withdrawn ? "withdrawn" : "active", versions: [] });
      stats.new++;
    } else if (before.hash === hash) {
      // Same facts. Keep the version and its history; refresh only the wording.
      out.set(key, { ...base, v: before.v, vid: before.vid, changedAt: before.changedAt, state: before.state === "revalidate" ? "active" : before.state, versions: before.versions ?? [] });
      stats.unchanged++;
    } else {
      const changes = diff(before, r);
      const state = r.withdrawn ? "withdrawn" : "active";
      if (r.withdrawn) stats.withdrawn++;
      const versions = [{ v: before.v, vid: before.vid, at: before.changedAt, title: before.title, start: before.start ?? null, end: before.end ?? null, status: before.status ?? null }, ...(before.versions ?? [])].slice(0, MAX_VERSIONS);
      out.set(key, { ...base, v: before.v + 1, vid: versionId(key, hash), changedAt: iso, changes, state, versions });
      stats.changed++;
    }
    seenHash.set(key, hash);
  }

  // Missing from this fetch: revalidate, never invent a cancellation.
  for (const e of prev) {
    if (out.has(e.key)) continue;
    if (ended(e, now) || (absenceEnds && e.state !== "withdrawn")) {
      stats.dropped++;
      continue;
    }
    if (partial) {
      out.set(e.key, e);
      continue;
    }
    const missingRuns = (e.missingRuns ?? 0) + 1;
    if (e.state === "withdrawn" || missingRuns <= MISSING_RUNS_LIMIT) {
      out.set(e.key, { ...e, state: e.state === "withdrawn" ? "withdrawn" : "revalidate", missingRuns });
      if (e.state !== "withdrawn") stats.revalidate++;
    } else stats.dropped++;
  }

  // Drop events that have ended; keep the soonest first, within the cap.
  const events = [...out.values()]
    .filter((e) => !ended(e, now) || e.state === "withdrawn" && Date.parse(e.changedAt) > now - 2 * 864e5)
    .sort((a, b) => String(a.start ?? "9").localeCompare(String(b.start ?? "9")) || a.key.localeCompare(b.key))
    .slice(0, maxEvents);
  return { events, stats };
}
