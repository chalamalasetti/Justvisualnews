// "Your 3-minute briefing is ready": an opt-in morning notification at a time
// each reader picks, sent with standard Web Push (free, no account).
//   GET    /api/push              { enabled, publicKey }
//   POST   /api/push              { subscription, time: "07:30", tz: "Europe/London" } saves or updates
//   DELETE /api/push              { endpoint } stops it
//   GET    /api/push?send=1       sends every notification that's due now (called every 15 min
//                                 by .github/workflows/briefing-push.yml); safe to call any time
// Subscriptions live in the same Upstash Redis as the votes. The signing keys
// (VAPID) are made on first use and kept there too, so there's nothing to set up.

import { createHash } from "node:crypto";
import webpush from "web-push";
import { redis } from "./vote.js";

const SUBS = "push:subs";
const KEYS = "push:vapid";
// A reader who picked 7:00 still gets it if the 15-minute check runs late, but not after 10:00.
const LATE_MIN = 180;

const idOf = (endpoint) => createHash("sha256").update(endpoint).digest("hex").slice(0, 24);

export function validTime(t) {
  return typeof t === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(t);
}

export function validZone(tz) {
  try {
    new Intl.DateTimeFormat("en", { timeZone: tz });
    return typeof tz === "string" && tz.length < 64;
  } catch {
    return false;
  }
}

// The reader's local date and minute of the day.
export function localNow(tz, now = Date.now()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
      .formatToParts(now)
      .map((p) => [p.type, p.value]),
  );
  return { date: `${parts.year}-${parts.month}-${parts.day}`, minute: Number(parts.hour) * 60 + Number(parts.minute) };
}

// Due once a day, from the chosen time until LATE_MIN later.
export function isDue(sub, now = Date.now()) {
  const { date, minute } = localNow(sub.tz, now);
  const [h, m] = sub.time.split(":").map(Number);
  const target = h * 60 + m;
  return sub.last !== date && minute >= target && minute < target + LATE_MIN ? date : null;
}

async function readJson(req) {
  if (req.body && typeof req.body === "object") return req.body;
  if (typeof req.body === "string") return JSON.parse(req.body);
  let raw = "";
  for await (const chunk of req) raw += chunk;
  return raw ? JSON.parse(raw) : {};
}

async function vapid(db) {
  const [kept] = await db(["GET", KEYS]);
  if (kept) return JSON.parse(kept);
  const keys = webpush.generateVAPIDKeys();
  // NX: if two requests race, both end up using whichever was saved first.
  await db(["SET", KEYS, JSON.stringify(keys), "NX"]);
  const [saved] = await db(["GET", KEYS]);
  return JSON.parse(saved);
}

async function topStory(origin) {
  try {
    const res = await fetch(`${origin}/data/briefing.json`, { signal: AbortSignal.timeout(4000) });
    const b = await res.json();
    return b.items?.[0]?.title ?? null;
  } catch {
    return null;
  }
}

export async function sendDue(db, { origin, now = Date.now(), send = webpush.sendNotification } = {}) {
  const keys = await vapid(db);
  const [flat] = await db(["HGETALL", SUBS]);
  const subs = [];
  for (let i = 0; i + 1 < (flat ?? []).length; i += 2) subs.push([flat[i], JSON.parse(flat[i + 1])]);
  const due = subs.map(([id, s]) => [id, s, isDue(s, now)]).filter(([, , date]) => date);
  if (!due.length) return { checked: subs.length, sent: 0, removed: 0 };
  const top = await topStory(origin);
  const payload = JSON.stringify({
    title: "Your 3-minute briefing is ready",
    body: top ? `Top story: ${top}` : "The ten stories that matter today, in pictures.",
    url: "/?from=push",
  });
  let sent = 0;
  let removed = 0;
  const options = { vapidDetails: { subject: `${origin}/about.html`, publicKey: keys.publicKey, privateKey: keys.privateKey }, TTL: 3 * 3600 };
  await Promise.all(
    due.map(async ([id, s, date]) => {
      try {
        await send(s.subscription, payload, options);
        await db(["HSET", SUBS, id, JSON.stringify({ ...s, last: date })]);
        sent++;
      } catch (e) {
        // Gone or no longer valid: the reader turned notifications off in the browser.
        if (e.statusCode === 404 || e.statusCode === 410) {
          await db(["HDEL", SUBS, id]);
          removed++;
        }
      }
    }),
  );
  return { checked: subs.length, sent, removed };
}

export default async function handler(req, res) {
  const reply = (status, body) => {
    res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" });
    res.end(JSON.stringify(body));
  };
  const db = redis();
  if (!db) return reply(200, { enabled: false });
  const url = new URL(req.url, "http://x");
  const origin = `https://${req.headers["x-forwarded-host"] ?? req.headers.host}`;
  try {
    if (req.method === "GET" && url.searchParams.has("send")) return reply(200, await sendDue(db, { origin }));
    if (req.method === "GET") return reply(200, { enabled: true, publicKey: (await vapid(db)).publicKey });
    const body = await readJson(req);
    if (req.method === "DELETE") {
      if (typeof body.endpoint !== "string") return reply(400, { error: "endpoint needed" });
      await db(["HDEL", SUBS, idOf(body.endpoint)]);
      return reply(200, { ok: true });
    }
    if (req.method === "POST") {
      const sub = body.subscription;
      if (!sub?.endpoint?.startsWith("https://") || !sub.keys?.p256dh || !sub.keys?.auth) return reply(400, { error: "bad subscription" });
      if (!validTime(body.time) || !validZone(body.tz)) return reply(400, { error: "bad time" });
      const id = idOf(sub.endpoint);
      const [old] = await db(["HGET", SUBS, id]);
      // A new reader whose time has already passed today starts tomorrow, not with an instant ping.
      const today = localNow(body.tz);
      const [h, m] = body.time.split(":").map(Number);
      const last = old ? JSON.parse(old).last : today.minute >= h * 60 + m ? today.date : undefined;
      const saved = { subscription: { endpoint: sub.endpoint, keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth } }, time: body.time, tz: body.tz, ...(last && { last }) };
      await db(["HSET", SUBS, id, JSON.stringify(saved)]);
      return reply(200, { ok: true, time: body.time });
    }
    reply(405, { error: "method" });
  } catch {
    reply(503, { enabled: false });
  }
}
