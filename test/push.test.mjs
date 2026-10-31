import { test } from "node:test";
import assert from "node:assert/strict";
import handler, { isDue, localNow, validTime, validZone, sendDue, isQuiet, alertsLeft, cleanFollows, followMatches, pickBreaking, followNews, cleanLife, lifeNews } from "../api/push.js";

// 2026-10-30 12:10 UTC = 07:10 in Chicago (CDT), 12:10 in London (GMT).
const NOW = Date.parse("2026-10-30T12:10:00Z");

test("times and zones are checked", () => {
  assert.ok(validTime("07:30") && !validTime("7:30") && !validTime("24:00"));
  assert.ok(validZone("America/Chicago") && !validZone("Mars/Base"));
  assert.deepEqual(localNow("America/Chicago", NOW), { date: "2026-10-30", minute: 7 * 60 + 10 });
});

test("due once a day from the chosen local time, for three hours", () => {
  assert.equal(isDue({ time: "07:00", tz: "America/Chicago" }, NOW), "2026-10-30");
  assert.equal(isDue({ time: "07:30", tz: "America/Chicago" }, NOW), null, "not yet");
  assert.equal(isDue({ time: "07:00", tz: "America/Chicago", last: "2026-10-30" }, NOW), null, "already sent today");
  assert.equal(isDue({ time: "07:00", tz: "Europe/London" }, NOW), null, "too late, wait for tomorrow");
});

test("sendDue sends what's due, marks it, and drops dead subscriptions", async () => {
  const store = new Map([
    ["push:vapid", JSON.stringify({ publicKey: "pub", privateKey: "priv" })],
  ]);
  const subs = new Map([
    ["a", JSON.stringify({ subscription: { endpoint: "https://push/a" }, time: "07:00", tz: "America/Chicago" })],
    ["b", JSON.stringify({ subscription: { endpoint: "https://push/b" }, time: "07:00", tz: "America/Chicago" })],
    ["c", JSON.stringify({ subscription: { endpoint: "https://push/c" }, time: "09:00", tz: "America/Chicago" })],
  ]);
  const db = async (...cmds) =>
    cmds.map(([op, key, ...rest]) => {
      if (op === "GET") return store.get(key) ?? null;
      if (op === "HGETALL") return [...subs].flat();
      if (op === "HSET") return subs.set(rest[0], rest[1]) && 1;
      if (op === "HDEL") return subs.delete(rest[0]) ? 1 : 0;
      return null;
    });
  const sent = [];
  const send = async (sub, payload) => {
    if (sub.endpoint.endsWith("/b")) throw Object.assign(new Error("gone"), { statusCode: 410 });
    sent.push([sub.endpoint, JSON.parse(payload)]);
  };
  const out = await sendDue(db, { origin: "http://127.0.0.1:9", now: NOW, send, data: async () => null });
  assert.deepEqual(out, { checked: 3, sent: 1, removed: 1, breaking: null });
  assert.equal(sent[0][1].title, "Your 3-minute briefing is ready");
  assert.equal(JSON.parse(subs.get("a")).last, "2026-10-30");
  assert.ok(!subs.has("b"));
});

test("push API says disabled when no database is connected", async () => {
  delete process.env.KV_REST_API_URL;
  delete process.env.UPSTASH_REDIS_REST_URL;
  let body;
  const res = { writeHead: () => res, end: (b) => (body = JSON.parse(b)) };
  await handler({ method: "GET", url: "/api/push", headers: {} }, res);
  assert.deepEqual(body, { enabled: false });
});

// A fake Redis with one hash of subscriptions and plain keys.
function fakeDb(subs, store = new Map()) {
  store.set("push:vapid", JSON.stringify({ publicKey: "pub", privateKey: "priv" }));
  return async (...cmds) =>
    cmds.map(([op, key, ...rest]) => {
      if (op === "GET") return store.get(key) ?? null;
      if (op === "SET") return rest.includes("NX") && store.has(key) ? null : store.set(key, rest[0]) && "OK";
      if (op === "HGETALL") return [...subs].flat();
      if (op === "HSET") return subs.set(rest[0], rest[1]) && 1;
      if (op === "HDEL") return subs.delete(rest[0]) ? 1 : 0;
      return null;
    });
}

test("alerts stay quiet overnight and respect the daily cap", () => {
  assert.equal(isQuiet("America/Chicago", NOW), false, "07:10 is after 7am");
  assert.equal(isQuiet("Australia/Sydney", NOW), true, "23:10 in Sydney");
  assert.equal(alertsLeft({ tz: "America/Chicago", max: 3 }, NOW), 3);
  assert.equal(alertsLeft({ tz: "America/Chicago", max: 3, sent: { date: "2026-10-30", n: 3 } }, NOW), 0);
  assert.equal(alertsLeft({ tz: "America/Chicago", max: 1, sent: { date: "2026-10-29", n: 1 } }, NOW), 1, "yesterday's count doesn't carry over");
});

test("follows are cleaned and matched", () => {
  const clean = cleanFollows([
    { type: "story", words: ["erin", "patterson", "appeal"], value: "Erin Patterson appeal", since: 1 },
    { type: "story", words: ["one"] },
    { type: "evil", value: "x" },
    { type: "name", value: "Rome", label: "Rome, Italy" },
    { type: "place", value: "Japan" },
  ]);
  assert.equal(clean.length, 3);
  assert.deepEqual(Object.keys(clean[0]).sort(), ["label", "type", "value", "words"]);
  const rome = clean[1];
  assert.ok(followMatches(rome, { title: "Floods close Rome's metro" }));
  assert.ok(!followMatches(rome, { title: "Romeo and Juliet returns" }));
  assert.ok(followMatches(clean[2], { title: "Anything", place: "Japan" }));
  assert.ok(followMatches(clean[0], { title: "Erin Patterson loses appeal" }));
});

const LATER = Date.parse("2026-10-30T14:00:00Z");
const bigEvent = (extra = {}) => ({ id: "ev1", title: "Strong quake hits Turkey", image: "https://img/q.jpg", sourceCount: 7, first: "2026-10-30T12:30:00Z", storyIds: ["ev1", "ev2"], ...extra });

test("breaking news needs many outlets, a fresh start, and is sent once", () => {
  const b = { items: [bigEvent({ id: "old", storyIds: ["old"], first: "2026-10-29T12:00:00Z" }), bigEvent({ id: "small", storyIds: ["small"], sourceCount: 2 }), bigEvent()] };
  assert.equal(pickBreaking(b, [], LATER).id, "ev1");
  assert.equal(pickBreaking(b, ["ev2"], LATER), null, "already sent under another lead story");
  assert.equal(pickBreaking({ items: [bigEvent({ graphic: true })] }, [], LATER), null);
});

test("follow alerts fold several new stories into one", () => {
  const follows = [{ type: "place", value: "Japan", label: "Japan" }];
  const stories = [
    { id: "a1", title: "Tokyo marathon", place: "Japan", published: "2026-10-30T13:00:00Z", image: "https://img/a" },
    { id: "a2", title: "Osaka expo", place: "Japan", published: "2026-10-30T13:30:00Z", image: "https://img/b" },
    { id: "a3", title: "Old Japan story", place: "Japan", published: "2026-10-29T13:30:00Z" },
    { id: "a4", title: "Paris rain", place: "France", published: "2026-10-30T13:40:00Z" },
  ];
  const alert = followNews(follows, stories, Date.parse("2026-10-30T12:00:00Z"));
  assert.equal(alert.title, "New on Japan");
  assert.equal(alert.body, "Osaka expo (and 1 more)");
  assert.equal(alert.url, "/?s=a2&from=push");
  assert.equal(followNews(follows, stories, LATER), null);
});

test("sendDue sends breaking news and follow alerts, once, within limits", async () => {
  const sub = (extra) => JSON.stringify({ subscription: { endpoint: "https://push/x" }, time: null, tz: "America/Chicago", max: 3, fsince: Date.parse("2026-10-30T12:00:00Z"), ...extra });
  const subs = new Map([
    ["breaker", sub({ breaking: true })],
    ["follower", sub({ follows: [{ type: "place", value: "Turkey", label: "Turkey" }] })],
    ["capped", sub({ breaking: true, max: 1, sent: { date: "2026-10-30", n: 1 } })],
    ["night", sub({ breaking: true, tz: "Asia/Tokyo" })],
  ]);
  const db = fakeDb(subs);
  const data = async (_, file) =>
    file === "briefing.json" ? { items: [bigEvent()] } : { stories: [{ id: "t1", title: "Rescuers search rubble", place: "Turkey", published: "2026-10-30T13:00:00Z", image: "https://img/t" }] };
  const got = [];
  const send = async (s, payload) => got.push(JSON.parse(payload));
  const out = await sendDue(db, { origin: "http://x", now: LATER, send, data });
  assert.equal(out.breaking, "Strong quake hits Turkey");
  assert.equal(out.sent, 2);
  assert.deepEqual(got.map((p) => p.tag).sort(), ["breaking-ev1", "follow"]);
  assert.equal(got.find((p) => p.tag === "follow").title, "New on Turkey");
  assert.equal(JSON.parse(subs.get("breaker")).sent.n, 1);
  assert.equal(JSON.parse(subs.get("follower")).fsince, LATER);

  got.length = 0;
  const again = await sendDue(db, { origin: "http://x", now: LATER + 15 * 60_000, send, data });
  assert.equal(again.sent, 0, "nothing new on the next run");
});

test("saving settings: everything off removes the reader", async () => {
  process.env.KV_REST_API_URL = "http://redis.test";
  process.env.KV_REST_API_TOKEN = "t";
  const calls = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    const cmds = JSON.parse(init.body);
    calls.push(...cmds);
    return new Response(JSON.stringify(cmds.map(() => ({ result: null }))));
  };
  const run = async (body) => {
    let out;
    const res = { writeHead: () => res, end: (b) => (out = JSON.parse(b)) };
    await handler({ method: "POST", url: "/api/push", headers: { host: "x" }, body }, res);
    return out;
  };
  try {
    const subscription = { endpoint: "https://push/z", keys: { p256dh: "p", auth: "a" } };
    const on = await run({ subscription, tz: "America/Chicago", time: null, breaking: true, follows: [{ type: "topic", value: "science" }], max: 5 });
    assert.deepEqual(on, { ok: true, time: null, breaking: true, follows: 1, life: 0, max: 5 });
    const off = await run({ subscription, tz: "America/Chicago", time: null, breaking: false, follows: [] });
    assert.deepEqual(off, { ok: true, off: true });
    assert.ok(calls.some((c) => c[0] === "HDEL"));
  } finally {
    globalThis.fetch = realFetch;
    delete process.env.KV_REST_API_URL;
    delete process.env.KV_REST_API_TOKEN;
  }
});

test("For My Life alerts: topic names only, a baseline first, then one digest per new figure, never twice", async () => {
  assert.deepEqual(cleanLife(["fuel", "fuel", "gold", 3, "rates"]), ["fuel", "rates"]);
  const household = (gasDate) => ({
    sources: [
      { id: "gas", domain: "fuel" },
      { id: "crude", domain: "fuel" },
      { id: "fed", domain: "rates" },
      { id: "jobs_health", domain: "work", industry: "healthcare" },
    ],
    series: {
      gas: { latest: { evidence: `ev_gas_${gasDate}` } },
      crude: { latest: { evidence: "ev_crude_2026-10-29" } },
      fed: { latest: { evidence: "ev_fed_2026-10-30" } },
      jobs_health: { latest: { evidence: "ev_jobs_health_2026-09-01" } },
    },
  });
  assert.deepEqual(lifeNews(["fuel"], household("2026-10-26"), []).map((f) => f.ev), ["ev_gas_2026-10-26"]);

  const subs = new Map([["w", JSON.stringify({ subscription: { endpoint: "https://push/w" }, time: null, tz: "America/Chicago", max: 3, life: ["fuel"] })]]);
  const db = fakeDb(subs);
  let hh = household("2026-10-26");
  const data = async (_, file) => (file === "household.json" ? hh : { items: [] });
  const got = [];
  const send = async (s, payload) => got.push(JSON.parse(payload));
  await sendDue(db, { origin: "http://x", now: LATER, send, data });
  assert.equal(got.length, 0, "turning it on sets a baseline; no instant ping");
  hh = household("2026-11-02");
  await sendDue(db, { origin: "http://x", now: LATER + 60_000, send, data });
  assert.equal(got.length, 1);
  assert.equal(got[0].title, "New official figures: Fuel");
  assert.doesNotMatch(JSON.stringify(got[0]), /\$|gallon|household profile/);
  await sendDue(db, { origin: "http://x", now: LATER + 120_000, send, data });
  // A retry that lost its saved state still can't resend: the claim key holds.
  const s = JSON.parse(subs.get("w"));
  subs.set("w", JSON.stringify({ ...s, lifeSent: ["ev_gas_2026-10-26"] }));
  await sendDue(db, { origin: "http://x", now: LATER + 180_000, send, data });
  assert.equal(got.length, 1, "sent once");
});
