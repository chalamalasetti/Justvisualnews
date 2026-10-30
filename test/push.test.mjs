import { test } from "node:test";
import assert from "node:assert/strict";
import handler, { isDue, localNow, validTime, validZone, sendDue } from "../api/push.js";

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
  const out = await sendDue(db, { origin: "http://127.0.0.1:9", now: NOW, send });
  assert.deepEqual(out, { checked: 3, sent: 1, removed: 1 });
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
