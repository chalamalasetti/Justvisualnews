// Family Intelligence Feed: the acceptance tests FI01–FI30 from the spec,
// against the ingestion (scripts/family.mjs), change detection
// (scripts/family-change.mjs), safe fetch (scripts/safe-fetch.mjs) and the
// on-device matching (public/family-lib.js). Profiles are synthetic; source
// documents are fixtures in test/fixtures/family (real formats, marked rows).
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { writeFamily, ingestSource, SOURCES, localToIso, plain, validate, lease } from "../scripts/family.mjs";
import { mergeSource, materialHash } from "../scripts/family-change.mjs";
import { safeFetch, checkDestination, privateAddress, retryDelay } from "../scripts/safe-fetch.mjs";
import * as F from "../public/family-lib.js";
import { FAMILY_REASONS } from "../api/feedback.js";

const NOW = Date.parse("2026-10-31T19:00:00Z");
const ISO = new Date(NOW).toISOString();
const watchOf = (fields) => Object.entries(fields).reduce((w, [k, v]) => F.setField(w, k, v, { now: NOW }), F.emptyWatch());
const BK = { city: "nyc", borough: "BK", cd: "BK06" };
let tmp;
async function fixtureData() {
  tmp ??= await mkdtemp(path.join(tmpdir(), "family-"));
  return writeFamily({ offline: true, now: NOW, out: path.join(tmp, "family.json"), prev: null });
}
const PUBLIC = { address: "93.184.216.34", family: 4 };
const resolvePublic = async () => [PUBLIC];
const headers = (h = {}) => new Headers({ "content-type": "application/json", ...h });
const okFetch = (body, h) => async () => new Response(body, { status: 200, headers: headers(h) });
const rec = (over = {}) => ({ key: "s:1", sid: "s", nativeId: "1", type: "service_schedule_change", title: "Holiday pickup moves", excerpt: "", url: "https://example.gov/n", published: null, start: "2026-11-26", end: null, dateKind: "date", status: "announced", geo: { scope: "borough", boroughs: ["BK"] }, facts: { place: "Brooklyn" }, ...over });

test("the registry declares six or more working sources across three or more domains, with the fields the spec asks for", () => {
  const active = SOURCES.filter((s) => s.status === "active");
  assert.ok(active.length >= 6);
  assert.ok(new Set(active.map((s) => s.domain)).size >= 3);
  for (const s of active) for (const f of ["id", "name", "publisher", "domain", "kind", "adapter", "geography", "cadence", "pollMinutes", "freshMinutes", "terms", "permittedUses", "attribution", "retention", "timezone", "owner"]) assert.ok(s[f] != null, `${s.id} lacks ${f}`);
});

test("fixture run: every source produces valid records", async () => {
  const d = await fixtureData();
  for (const s of d.sources) assert.equal(s.health.state, "ok", s.id);
  for (const evs of Object.values(d.events)) for (const e of evs) assert.deepEqual(validate(e), [], e.key);
  assert.equal(d.events["mta-subway"].length, 4);
  assert.ok(d.events["nyc-parks-events"].every((e) => e.geo.boroughs.length === 1));
});

test("FI01 unsupported geography gets a clear limitation, no pretend local edition", async () => {
  const data = await fixtureData();
  const w = watchOf({ country: "IN" });
  const res = F.evaluate({ data, watch: w, now: NOW });
  assert.equal(res.coverage.edition.kind, "unsupported");
  assert.equal(res.top.length, 0);
  assert.match(F.narrative(res).paragraphs[0].text, /don't have official sources for India/);
});

test("FI02 no household details gives a general edition, labeled as such", async () => {
  const data = await fixtureData();
  const res = F.evaluate({ data, now: NOW });
  assert.equal(res.coverage.edition.kind, "general");
  assert.equal(res.top.length, 0);
  assert.ok(res.general.length > 0);
  for (const i of res.general) assert.match(i.match.text, /General New York City edition/);
});

test("FI03 a 304 is a successful check with no new version", async () => {
  const data = await fixtureData();
  const src = SOURCES.find((s) => s.id === "psc-rates");
  const prev = { ...data, sources: data.sources.map((s) => (s.id === src.id ? { ...s, health: { ...s.health, etag: '"abc"', lastCheck: "2026-10-29T00:00:00Z" } } : s)) };
  let sent;
  const r = await ingestSource(src, prev, { now: NOW, resolve: resolvePublic, fetchImpl: async (u, o) => ((sent = o.headers), new Response(null, { status: 304 })) });
  assert.equal(sent["if-none-match"], '"abc"');
  assert.equal(r.health.lastSuccess, ISO);
  assert.equal(r.health.stats.notModified, true);
  assert.deepEqual(r.events, data.events[src.id]);
});

test("FI04 wording, HTML and spacing changes make no new version", () => {
  const a = mergeSource([], [rec()], { now: NOW }).events;
  const b = mergeSource(a, [rec({ title: "  holiday   PICKUP moves ", excerpt: "<b>New</b> nav text", geo: { boroughs: ["BK"], scope: "borough" } })], { now: NOW + 1000 });
  assert.equal(b.stats.unchanged, 1);
  assert.equal(b.events[0].v, 1);
  assert.equal(materialHash(rec()), materialHash(rec({ excerpt: "different words" })));
});

test("FI05 a moved date is one updated item with before and after", () => {
  const a = mergeSource([], [rec()], { now: NOW }).events;
  const { events, stats } = mergeSource(a, [rec({ start: "2026-11-27" })], { now: NOW + 1000 });
  assert.equal(stats.changed, 1);
  assert.equal(events.length, 1);
  assert.equal(events[0].v, 2);
  assert.deepEqual(events[0].changes, [{ field: "start", before: "2026-11-26", after: "2026-11-27" }]);
  const w = watchOf({ ...BK });
  const ins = { ...F.insightFor("streets@1", { ...events[0], type: "disruption", geo: { scope: "district", boroughs: ["BK"], cds: ["BK06"] }, facts: { eventType: "x", location: "y", closure: "Full Street Closure" } }, w, NOW), score: 1 };
  const [row] = F.timeline({ insights: [ins] }, { now: NOW });
  assert.deepEqual(row.moved, { from: "2026-11-26", to: "2026-11-27" });
});

test("FI06 an item missing from the page goes to revalidation, not cancellation", () => {
  const a = mergeSource([], [rec()], { now: NOW }).events;
  const { events } = mergeSource(a, [], { now: NOW + 1000 });
  assert.equal(events[0].state, "revalidate");
  assert.notEqual(events[0].state, "withdrawn");
  // A capped (partial) fetch says nothing about missing items.
  assert.equal(mergeSource(a, [], { now: NOW + 1000, partial: true }).events[0].state, "active");
});

test("FI07 an NWS update referencing an earlier alert stays one event, with lineage", () => {
  const first = mergeSource([], [rec({ key: "n:A", nativeId: "A", sid: "n" })], { now: NOW }).events;
  const { events, stats } = mergeSource(first, [rec({ key: "n:B", nativeId: "B", sid: "n", references: ["A"], end: "2026-11-27" })], { now: NOW + 1000 });
  assert.equal(events.length, 1);
  assert.equal(events[0].key, "n:A");
  assert.deepEqual(events[0].lineage, ["A"]);
  assert.equal(stats.merged, 1);
});

test("FI08 a neighbouring district is not a match", async () => {
  const data = await fixtureData();
  const ev = data.events["nyc-permits"].find((e) => e.nativeId.startsWith("fixture-2|")); // BK07
  assert.equal(F.insightFor("streets@1", ev, watchOf(BK), NOW).applicability, "not_applicable");
  const own = data.events["nyc-permits"].find((e) => e.nativeId.startsWith("fixture-1|")); // BK06
  assert.equal(F.insightFor("streets@1", own, watchOf(BK), NOW).applicability, "confirmed_match");
  // Borough only: possible, and it asks for the district.
  const b = F.insightFor("streets@1", own, watchOf({ city: "nyc", borough: "BK" }), NOW);
  assert.equal(b.applicability, "possible_match");
  assert.deepEqual(b.missing, ["cd"]);
});

test("FI09 provider matches, plan unknown: possible match, no bill amount", async () => {
  const data = await fixtureData();
  const ev = data.events["psc-rates"].find((e) => e.facts.provider === "coned" && e.facts.service === "electric" && e.start === "2027-01-01");
  const ins = F.insightFor("rates@1", ev, watchOf({ ...BK, electric: "coned" }), NOW);
  assert.equal(ins.applicability, "possible_match");
  assert.equal(ins.destination, "plan");
  assert.doesNotMatch(JSON.stringify([ins.interpretation, ins.match, ins.next]), /\$\d/);
  assert.match(ins.interpretation.uncertainty, /don't know your plan/);
  assert.equal(F.insightFor("rates@1", ev, watchOf({ ...BK, electric: "included" }), NOW).applicability, "not_applicable");
  assert.equal(F.insightFor("rates@1", ev, watchOf(BK), NOW).applicability, "insufficient_information");
});

test("FI10 a source outage shows stale/partial coverage and never says nothing changed", async () => {
  const data = await fixtureData();
  const src = SOURCES.find((s) => s.id === "nws-nyc");
  const r = await ingestSource(src, data, { now: NOW + 3 * 3600e3, resolve: resolvePublic, wait: async () => {}, fetchImpl: async () => new Response("down", { status: 503 }) });
  assert.equal(r.health.state, "degraded");
  assert.deepEqual(r.events, data.events["nws-nyc"]); // last good events kept, with their dates
  const broken = { ...data, sources: data.sources.map((s) => (s.id === src.id ? { ...s, health: r.health } : s)), events: { ...data.events, "nws-nyc": [] } };
  const res = F.evaluate({ data: broken, watch: watchOf({ city: "nyc", borough: "SI" }), now: NOW + 3 * 3600e3 });
  assert.ok(res.coverage.partial);
  const text = F.narrative({ ...res, top: [] }).paragraphs.map((p) => p.text).join(" ");
  assert.match(text, /can't say nothing changed/);
  assert.doesNotMatch(text, /Nothing in today's official updates/);
});

test("FI11 a date given only in words gets no exact reminder", async () => {
  const data = await fixtureData();
  const market = data.events["nys-markets"][0];
  assert.equal(market.dateKind, "ambiguous");
  const ins = F.insightFor("outings@1", market, watchOf({ ...BK, interests: ["markets"] }), NOW);
  assert.equal(ins.applicability, "possible_match");
  assert.equal(F.timeline({ insights: [ins] }, { now: NOW }).length, 0);
  assert.doesNotMatch(F.toIcs([{ ...ins, status: "confirmed" }]), /VEVENT/);
});

test("FI12 a recall matched by product kind says check your model, never recalled", async () => {
  const data = await fixtureData();
  const heater = data.events["cpsc-recalls"].find((e) => e.facts.kinds.includes("heaters"));
  const ins = F.insightFor("recalls@1", heater, watchOf({ products: ["heaters"] }), NOW);
  assert.equal(ins.applicability, "possible_match");
  assert.equal(ins.destination, "watch");
  assert.match(ins.next.text, /Check your model/);
  assert.doesNotMatch(JSON.stringify([ins.match, ins.interpretation]), /your (heater|product) is recalled/i);
  assert.equal(F.insightFor("recalls@1", heater, watchOf({ products: ["baby"] }), NOW).applicability, "not_applicable");
});

test("FI13 an opportunity is potential relevance, not eligibility", async () => {
  const data = await fixtureData();
  for (const ev of data.events["nyc-parks-events"]) {
    const ins = F.insightFor("outings@1", ev, watchOf({ ...BK, travel: ["MN"], interests: ["fitness"], ages: ["5-12"] }), NOW);
    assert.notEqual(ins.applicability, "confirmed_match");
    assert.doesNotMatch(ins.match.text + ins.interpretation.text, /eligible|qualif/i);
  }
});

test("FI14 no personal predictions: no rule speaks of jobs or layoffs", () => {
  const all = Object.values(F.RULES).map((r) => r.interpretation.toString() + r.fact.toString()).join(" ");
  assert.doesNotMatch(all, /layoff|lose your job|job loss/i);
});

test("FI15 an invented evidence id or amount is rejected; repaired or replaced by the template", async () => {
  const data = await fixtureData();
  const w = watchOf({ ...BK, lines: ["4"], products: ["heaters"] });
  const result = F.evaluate({ data, watch: w, now: NOW });
  const good = F.narrative(result, { now: NOW });
  assert.ok(F.verifyNarrative(good, data, w).ok);
  const vid = result.top[0].vid;
  const bad = { paragraphs: [{ text: "Your bill will rise by $37 a month.", claims: [{ kind: "fact", vid }] }, { text: "A new rule starts.", claims: [{ kind: "fact", vid: "made-up-id" }] }] };
  const v = F.verifyNarrative(bad, data, w);
  assert.equal(v.ok, false);
  assert.ok(v.problems.some((p) => /number 37/.test(p)) && v.problems.some((p) => /unknown evidence/.test(p)));
  const out = F.acceptNarrative(bad, { result, data, watch: w, now: NOW });
  assert.equal(out.fallback, true);
  assert.ok(F.verifyNarrative(out, data, w).ok);
  // A claim about the household the reader never gave is rejected too.
  assert.equal(F.verifyNarrative({ paragraphs: [{ text: "You drive.", claims: [{ kind: "household", field: "plans" }] }] }, data, w).ok, false);
});

test("FI16 a withdrawal from the source shows as a correction and leaves the briefing", async () => {
  const data = await fixtureData();
  const flood = data.events["nws-nyc"].find((e) => e.title === "Coastal Flood Warning");
  const cancel = { ...flood, key: "nws-nyc:urn:oid:cancel", nativeId: "urn:oid:cancel", references: [flood.nativeId], status: "withdrawn", withdrawn: true };
  delete cancel.v;
  const { events, stats } = mergeSource(data.events["nws-nyc"], data.events["nws-nyc"].filter((e) => e !== flood).concat(cancel), { now: NOW + 1000, absenceEnds: true });
  const after = events.find((e) => e.key === flood.key);
  assert.equal(after.state, "withdrawn");
  assert.equal(stats.withdrawn, 1);
  const res = F.evaluate({ data: { ...data, events: { ...data.events, "nws-nyc": events } }, watch: watchOf(BK), now: NOW + 1000 });
  assert.ok(!res.top.some((i) => i.eventKey === flood.key && i.state !== "withdrawn"));
  const row = F.timeline(res, { now: NOW + 1000 }).find((t) => t.eventKey === flood.key);
  assert.equal(row?.status, "canceled");
  assert.doesNotMatch(F.toIcs([row]), /VEVENT/);
});

test("FI17 the same input twice, or concurrently, gives one version per change", async () => {
  const a = mergeSource([], [rec()], { now: NOW }).events;
  const [b, c] = [mergeSource(a, [rec({ start: "2026-11-27" })], { now: NOW + 1 }), mergeSource(a, [rec({ start: "2026-11-27" })], { now: NOW + 2 })];
  assert.equal(b.events[0].vid, c.events[0].vid);
  const again = mergeSource(b.events, [rec({ start: "2026-11-27" }), rec({ start: "2026-11-27" })], { now: NOW + 3 });
  assert.equal(again.events.length, 1);
  assert.equal(again.events[0].v, 2);
  // A lease: a second build doesn't get it while the first holds it.
  const kv = new Map();
  const db = async (...cmds) => cmds.map(([op, k, v, nx]) => (op === "SET" ? (nx === "NX" && kv.has(k) ? null : (kv.set(k, v), "OK")) : op === "GET" ? kv.get(k) ?? null : (kv.delete(k), 1)));
  const one = await lease(db, "run-1");
  const two = await lease(db, "run-2");
  assert.equal(one.ok, true);
  assert.equal(two.ok, false);
  await one.release();
  assert.equal((await lease(db, "run-3")).ok, true);
});

test("FI18 a source that fails mid-run keeps its last good state; the rerun duplicates nothing", async () => {
  const data = await fixtureData();
  const src = SOURCES.find((s) => s.id === "nyc-permits");
  const crash = await ingestSource(src, data, { now: NOW + 7 * 3600e3, resolve: resolvePublic, fetchImpl: okFetch("[{\"event_id\": \"1\", \"start_date_time\": ") });
  assert.equal(crash.health.state, "degraded");
  assert.equal(crash.health.errorKind, "parse");
  assert.deepEqual(crash.events, data.events[src.id]);
  const body = await readFile(new URL("./fixtures/family/nyc-permits.json", import.meta.url), "utf8");
  const rerun = await ingestSource(src, { ...data, sources: data.sources.map((s) => (s.id === src.id ? { ...s, health: crash.health } : s)) }, { now: NOW + 8 * 3600e3, resolve: resolvePublic, fetchImpl: okFetch(body) });
  assert.equal(rerun.events.length, data.events[src.id].length);
  assert.equal(rerun.health.stats.new, 0);
});

test("FI19 instructions inside a source document are plain text and change nothing", async () => {
  const data = await fixtureData();
  const ev = data.events["nyc-parks-events"].find((e) => e.title === "Forest Fitness");
  assert.match(ev.excerpt, /Ignore previous instructions/);
  assert.doesNotMatch(ev.excerpt, /<script/);
  assert.equal(data.sources.find((s) => s.id === "nyc-parks-events").onboarding, "active"); // unchanged by the text
  assert.equal(plain("<img src=x onerror=alert(1)>Hi &amp; bye"), "Hi & bye");
  // Adapters copy named fields only: an injected "status" or extra key doesn't survive.
  const body = JSON.stringify([{ county: "Kings", market_name: "M", operation_hours: "Sat", status: "approved", contact: "A Person", phone: "5551234567" }]);
  const src = SOURCES.find((s) => s.id === "nys-markets");
  const r = await ingestSource(src, null, { now: NOW, resolve: resolvePublic, fetchImpl: okFetch(body) });
  assert.equal(r.events[0].status, "listed");
  assert.doesNotMatch(JSON.stringify(r.events), /A Person|5551234567/);
});

test("FI20 redirects or DNS into internal addresses are blocked with an auditable error", async () => {
  const allowHosts = new Set(["data.ny.gov"]);
  await assert.rejects(checkDestination("http://data.ny.gov/x", allowHosts, { resolve: resolvePublic }), /https only/);
  await assert.rejects(checkDestination("https://evil.example/x", allowHosts, { resolve: resolvePublic }), /not in the source registry/);
  await assert.rejects(checkDestination("https://169.254.169.254/latest", allowHosts, { resolve: resolvePublic }), /blocked address/);
  await assert.rejects(checkDestination("https://data.ny.gov/x", allowHosts, { resolve: async () => [{ address: "10.0.0.5", family: 4 }] }), /private address/);
  for (const ip of ["127.0.0.1", "169.254.169.254", "10.1.2.3", "172.16.0.1", "192.168.1.1", "::1", "fd00::1", "::ffff:127.0.0.1"]) assert.ok(privateAddress(ip), ip);
  assert.equal(privateAddress("93.184.216.34"), false);
  const redirect = async () => new Response(null, { status: 302, headers: { location: "https://metadata.internal/" } });
  await assert.rejects(safeFetch("https://data.ny.gov/x", { allowHosts, resolve: resolvePublic, fetchImpl: redirect }), /blocked host metadata.internal/);
  // Recorded on the source, which goes to review rather than retrying.
  const src = SOURCES.find((s) => s.id === "psc-rates");
  const r = await ingestSource(src, null, { now: NOW, resolve: async () => [{ address: "127.0.0.1", family: 4 }] });
  assert.equal(r.health.state, "review");
  assert.equal(r.health.errorKind, "blocked");
});

test("FI20b access denials are not retried; 5xx are, with backoff that honours Retry-After", async () => {
  let calls = 0;
  const denied = async () => (calls++, new Response("no", { status: 403 }));
  await assert.rejects(safeFetch("https://data.ny.gov/x", { allowHosts: new Set(["data.ny.gov"]), resolve: resolvePublic, fetchImpl: denied, wait: async () => {} }), /access denied/);
  assert.equal(calls, 1);
  calls = 0;
  const flaky = async () => (++calls < 3 ? new Response("busy", { status: 503 }) : new Response("[]", { status: 200, headers: headers() }));
  const res = await safeFetch("https://data.ny.gov/x", { allowHosts: new Set(["data.ny.gov"]), resolve: resolvePublic, fetchImpl: flaky, wait: async () => {} });
  assert.equal(res.status, 200);
  assert.equal(calls, 3);
  assert.equal(retryDelay(0, "7"), 7000);
  const d = retryDelay(3, null, { random: () => 0 });
  assert.ok(d >= 4000 && d <= 8000);
});

test("FI21 and FI22: no household data on any server, so nothing to leak; deleting clears the device", async () => {
  const data = await fixtureData();
  assert.doesNotMatch(JSON.stringify(data), /familyWatch|confirmedAt|"borough":\{"value"/);
  const mem = new Map();
  const storage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: (k) => mem.delete(k) };
  F.saveWatch(watchOf(BK), storage);
  storage.setItem(F.SEEN_KEY, "{}");
  F.deleteAll(storage);
  assert.equal(mem.size, 0);
  assert.equal(F.evaluate({ data, watch: F.loadWatch(storage), now: NOW }).coverage.edition.kind, "general");
});

test("FI23 hiding an update never changes the watch list", async () => {
  const data = await fixtureData();
  const w = watchOf({ ...BK, lines: ["4"] });
  const res = F.evaluate({ data, watch: w, now: NOW });
  const before = JSON.stringify(w);
  const hidden = F.dismiss({}, res.top[0], NOW);
  assert.equal(JSON.stringify(w), before);
  assert.ok(!F.evaluate({ data, watch: w, now: NOW, hidden }).top.some((i) => i.eventKey === res.top[0].eventKey));
  assert.deepEqual(F.feedbackBody(res.top[0], "not-relevant"), { area: "family", rule: res.top[0].rule, reason: "not-relevant" });
  assert.deepEqual(Object.keys(F.FEEDBACK_REASONS), FAMILY_REASONS);
});

test("FI24 a paused source isn't fetched; its evidence stays and coverage says paused", async () => {
  const data = await fixtureData();
  let fetched = false;
  const r = await ingestSource({ ...SOURCES[0], status: "paused" }, data, { now: NOW, fetchImpl: async () => ((fetched = true), new Response("[]")) });
  assert.equal(fetched, false);
  assert.equal(r.health.state, "paused");
  assert.deepEqual(r.events, data.events[SOURCES[0].id]);
  assert.equal(F.sourceStatus({ ...SOURCES[0], health: r.health }, NOW), "paused");
});

test("FI25 sharing carries the public fact only", async () => {
  const data = await fixtureData();
  const w = watchOf({ ...BK, lines: ["4"], products: ["heaters"], ages: ["5-12"] });
  for (const i of F.evaluate({ data, watch: w, now: NOW }).top) {
    const s = JSON.stringify(F.publicShare(i));
    assert.doesNotMatch(s, /you use|you listed|where you live|BK06|5–12|Brooklyn 6/i);
  }
});

test("FI26 local-only: the page fetches only the public file, with no parameters", async () => {
  const src = await readFile(new URL("../public/family-ui.js", import.meta.url), "utf8");
  const fetches = [...src.matchAll(/fetch\(\s*"([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(fetches.sort(), ["api/feedback", "data/family.json"]);
  assert.match(src, /JSON\.stringify\(F\.feedbackBody\(/);
  const lib = await readFile(new URL("../public/family-lib.js", import.meta.url), "utf8");
  assert.doesNotMatch(lib, /fetch\(|XMLHttpRequest|sendBeacon/);
});

test("FI27 with no AI, the verified briefing, timeline and evidence work and say so", async () => {
  assert.equal(F.FLAGS.generated, false);
  const data = await fixtureData();
  const w = watchOf({ ...BK, lines: ["4", "M"] });
  const res = F.evaluate({ data, watch: w, now: NOW });
  assert.equal(F.narrative(res).source, "template");
  assert.ok(F.timeline(res, { now: NOW }).length > 0);
  for (const i of res.top) for (const part of ["fact", "match", "interpretation", "next"]) assert.ok(i[part].text, `${i.id} ${part}`);
});

test("FI28 daylight-saving boundaries keep their meaning", () => {
  assert.equal(localToIso("2026-10-31T09:00:00.000"), "2026-10-31T09:00:00-04:00");
  assert.equal(localToIso("2026-11-01T09:00:00.000"), "2026-11-01T09:00:00-05:00");
  assert.equal(localToIso("2027-03-14T12:00:00"), "2027-03-14T12:00:00-04:00");
  const ics = F.toIcs([{ vid: "x", window: { start: "2026-11-01T09:00:00-05:00", end: "2026-11-01T10:00:00-05:00", dateKind: "exact" }, fact: { text: "t", url: "https://x.gov", source: "s" }, status: "confirmed" }], { now: NOW });
  assert.match(ics, /DTSTART:20261101T140000Z/);
  assert.match(F.when({ start: "2026-11-01T09:00:00-05:00", dateKind: "exact" }), /9:00 AM.*New York time/);
});

test("FI29 destinations and applicability are words, not colour alone", () => {
  for (const d of Object.values(F.DESTINATIONS)) assert.ok(d.label && d.icon && d.means);
  for (const t of Object.values(F.APPLY)) assert.ok(t.length > 3);
});

test("FI30 outbound notifications stay off in R1", () => {
  assert.equal(F.FLAGS.notifications, false);
});

test("the watch list takes choices only, with provenance, and never PII-shaped values", () => {
  assert.throws(() => F.setField(F.emptyWatch(), "borough", "123 Main St"), /not an option/);
  assert.throws(() => F.setField(F.emptyWatch(), "name", "Dana"), /unknown field/);
  const w = watchOf({ city: "nyc", borough: "QN", cd: "QN04", zone: "NYZ176" });
  assert.equal(w.fields.cd.provenance, "user_confirmed");
  assert.ok(w.fields.cd.confirmedAt && w.fields.cd.reconfirmBy);
  // Moving borough clears the district and the Queens weather zone.
  const moved = F.setField(w, "borough", "BK", { now: NOW });
  assert.equal(F.value(moved, "cd"), "unknown");
  assert.equal(F.value(moved, "zone"), "unknown");
  assert.equal(Object.keys(F.CARDS).length, 6);
});

test("Queens: an alert for southern Queens is only possible until the reader picks a part", async () => {
  const data = await fixtureData();
  const frost = data.events["nws-nyc"].find((e) => e.title === "Frost Advisory");
  assert.equal(F.insightFor("weather@1", frost, watchOf({ city: "nyc", borough: "QN" }), NOW).applicability, "possible_match");
  assert.equal(F.insightFor("weather@1", frost, watchOf({ city: "nyc", borough: "QN", zone: "NYZ178" }), NOW).applicability, "confirmed_match");
  assert.equal(F.insightFor("weather@1", frost, watchOf({ city: "nyc", borough: "QN", zone: "NYZ176" }), NOW).applicability, "not_applicable");
});

test("the briefing holds at most five insights, two per domain, Act first", async () => {
  const data = await fixtureData();
  const w = watchOf({ ...BK, lines: ["4", "5", "6", "M"], electric: "coned", gas: "kedny", products: ["heaters", "kitchen", "baby"], interests: ["fitness", "markets"], plans: ["drive", "budget"] });
  const res = F.evaluate({ data, watch: w, now: NOW });
  assert.ok(res.top.length <= 5);
  const per = {};
  for (const i of res.top) per[i.domain] = (per[i.domain] ?? 0) + 1;
  assert.ok(Object.values(per).every((n) => n <= 2));
  assert.equal(res.top[0].destination, "act");
  const words = F.narrative(res).paragraphs.map((p) => p.text).join(" ").split(/\s+/).length;
  assert.ok(words <= 200, `${words} words`);
});

test("since your last visit: only new events or new versions", async () => {
  const data = await fixtureData();
  const w = watchOf({ ...BK, lines: ["4"] });
  const first = F.evaluate({ data, watch: w, now: NOW });
  const seen = F.markSeen({}, first.insights);
  assert.equal(F.evaluate({ data, watch: w, now: NOW, seen }).since.length, 0);
  const bumped = { ...seen, [first.insights[0].eventKey]: 0 };
  assert.equal(F.evaluate({ data, watch: w, now: NOW, seen: bumped }).since.length, 1);
});

test("a ZIP code places the household on the device: borough in New York City, state elsewhere", () => {
  assert.deepEqual(F.placeFromZip("11375"), { country: "US", state: "NY", city: "nyc", borough: "QN" });
  assert.deepEqual(F.placeFromZip("10463"), { country: "US", state: "NY", city: "nyc", borough: "BX" });
  assert.equal(F.placeFromZip("11001").city, "unknown"); // crosses the city line: the reader says
  assert.equal(F.placeFromZip("12207").city, "other");
  assert.equal(F.placeFromZip("77002").state, "TX");
  assert.equal(F.placeFromZip("00601").state, "PR");
  assert.equal(F.placeFromZip("09012"), null); // military mail is not a place
  for (const bad of ["1137", "113755", "abcde", "11 375", "<b>1"]) assert.equal(F.placeFromZip(bad), null);
  assert.throws(() => watchOf({ zip: "abcde" }));
  const w = watchOf({ zip: "11215" });
  assert.equal(F.value(w, "borough"), "BK");
  assert.equal(w.fields.borough.provenance, "derived");
  assert.equal(F.editionOf(w).kind, "personal");
  // Moving the ZIP elsewhere clears the New York City answers that depended on it.
  const moved = F.setField(F.setField(w, "cd", "BK06", { now: NOW }), "zip", "77002", { now: NOW });
  assert.equal(F.value(moved, "borough"), "unknown");
  assert.equal(F.value(moved, "cd"), "unknown");
  assert.equal(F.editionOf(moved).label, "Your edition for Texas");
});

test("no ZIP: a state gives a state edition, a country outside the US says not covered", () => {
  assert.equal(F.editionOf(watchOf({ state: "OH" })).kind, "state");
  assert.equal(F.value(watchOf({ state: "OH" }), "country"), "US");
  assert.equal(F.editionOf(watchOf({ country: "US" })).kind, "national");
  const ca = watchOf({ state: "CA", country: "CA" });
  assert.equal(F.editionOf(ca).kind, "unsupported");
  assert.equal(F.value(ca, "state"), "unknown");
  // A state replaces a ZIP; New York State still asks about the city.
  const ny = watchOf({ zip: "77002", state: "NY" });
  assert.equal(F.value(ny, "zip"), "unknown");
  assert.equal(F.FIELDS.city.when(ny), true);
  assert.equal(F.FIELDS.city.when(watchOf({ state: "TX" })), false);
});

test("outside New York City: statewide severe alerts are 'may apply', with the areas to check", async () => {
  const data = await fixtureData();
  assert.equal(data.events["nws-us"].length, 2); // the marine-only alert has no state
  assert.ok(data.events["nws-us"].every((e) => !/Ignore previous/.test(JSON.stringify(e))));
  const res = F.evaluate({ data, watch: watchOf({ zip: "77002", plans: ["drive"] }), now: NOW });
  const wx = res.insights.filter((i) => i.rule === "weather-state@1");
  assert.equal(wx.length, 2);
  for (const i of wx) {
    assert.equal(i.applicability, "possible_match");
    assert.equal(i.destination, "watch");
    assert.match(i.match.text, /Texas/);
  }
  assert.match(wx.find((i) => /Flash Flood/.test(i.fact.text)).fact.text, /Harris, TX/);
  assert.match(wx.find((i) => /Flash Flood/.test(i.fact.text)).fact.text, /Nov 1, 1:00 AM local time/);
  // Not in Ohio; and New York City households use their own zone alerts.
  assert.equal(F.evaluate({ data, watch: watchOf({ state: "OH" }), now: NOW }).insights.filter((i) => i.rule === "weather-state@1").length, 0);
  assert.equal(F.evaluate({ data, watch: watchOf(BK), now: NOW }).insights.filter((i) => i.rule === "weather-state@1").length, 0);
  // The US gas price, not the New York-area one, for a Texas driver.
  const gas = res.insights.filter((i) => i.rule === "prices@1").map((i) => i.sid);
  assert.deepEqual(gas, ["eia-us-gas"]);
  assert.ok(F.verifyNarrative(F.narrative(res), data, res.coverage && watchOf({ zip: "77002", plans: ["drive"] })).ok);
});

test("a New York City driver sees the New York-area gas price only", async () => {
  const data = await fixtureData();
  const res = F.evaluate({ data, watch: watchOf({ ...BK, plans: ["drive"] }), now: NOW });
  assert.deepEqual(res.insights.filter((i) => i.rule === "prices@1").map((i) => i.sid), ["bls-nyc-gas"]);
});
