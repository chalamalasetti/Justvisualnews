// Opt-in notifications, sent with standard Web Push (free, no account). Each reader
// picks any of three kinds:
//   - "Your 3-minute briefing is ready" once a day at a time they choose
//   - big breaking stories (a new event many newsrooms are leading with)
//   - new photos on the stories, places, people and sections they follow, and new
//     official figures on the For My Life topics they watch (topic names only:
//     the household profile never leaves the reader's device)
// Alerts (the last two) are never sent between 10pm and 7am local time, and are
// capped at a daily number the reader picks.
//   GET    /api/push              { enabled, publicKey }
//   POST   /api/push              { subscription, tz, time: "07:30" | null, breaking, follows: [...], life: ["fuel", ...], max } saves or updates
//   DELETE /api/push              { endpoint } stops it
//   GET    /api/push?send=1       sends every notification that's due now (called every 15 min
//                                 by .github/workflows/briefing-push.yml); safe to call any time
// Subscriptions live in the same Upstash Redis as the votes. The signing keys
// (VAPID) are made on first use and kept there too, so there's nothing to set up.

import { createHash } from "node:crypto";
import webpush from "web-push";
import { redis } from "./vote.js";
import { matches } from "../public/follow.js";

const SUBS = "push:subs";
const KEYS = "push:vapid";
// A reader who picked 7:00 still gets it if the 15-minute check runs late, but not after 10:00.
const LATE_MIN = 180;
// Events already sent as breaking news (story ids), so each goes out once.
const BREAKING = "push:breaking";
// A breaking story: this many outlets on it, first seen within the last few hours.
export const BREAK_SOURCES = 5;
const BREAK_FRESH_MS = 4 * 3600_000;
const QUIET_FROM = 22 * 60;
const QUIET_TO = 7 * 60;
export const MAX_CHOICES = [1, 3, 5];
const FOLLOW_TYPES = new Set(["story", "place", "name", "topic"]);
export const LIFE_TOPICS = { fuel: "Fuel", energy: "Home energy", groceries: "Grocery prices", rates: "Interest rates", work: "Jobs", housing: "Rent & home costs", education: "Childcare & tuition", currency: "Currencies" };
// Figures that don't carry news for a topic watcher on their own (context series).
const LIFE_SKIP = new Set(["crude", "cpi", "unemployment", "insurance"]);

export const cleanLife = (list) => (Array.isArray(list) ? [...new Set(list.filter((t) => typeof t === "string" && LIFE_TOPICS[t]))] : []);

// New official figures on the watched topics since the last alert. Only topic
// names are known here, so the alert says what was published, never what it
// means for the household; the page works that out on the device.
export function lifeNews(topics, household, sent = []) {
  const done = new Set(sent);
  const fresh = [];
  for (const src of household?.sources ?? []) {
    if (!topics.includes(src.domain) || LIFE_SKIP.has(src.id) || src.industry) continue;
    const ev = household.series?.[src.id]?.latest?.evidence;
    if (ev && !done.has(ev)) fresh.push({ src, ev });
  }
  return fresh;
}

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
  if (!validTime(sub.time)) return null;
  const { date, minute } = localNow(sub.tz, now);
  const [h, m] = sub.time.split(":").map(Number);
  const target = h * 60 + m;
  return sub.last !== date && minute >= target && minute < target + LATE_MIN ? date : null;
}

export const isQuiet = (tz, now = Date.now()) => {
  const { minute } = localNow(tz, now);
  return minute >= QUIET_FROM || minute < QUIET_TO;
};

// How many more alerts this reader may get today.
export function alertsLeft(sub, now = Date.now()) {
  const { date } = localNow(sub.tz, now);
  const used = sub.sent?.date === date ? sub.sent.n : 0;
  return Math.max(0, (sub.max ?? 3) - used);
}

// Only the fields a follow needs, size-limited; anything odd is dropped.
export function cleanFollows(list) {
  if (!Array.isArray(list)) return [];
  const str = (v, n) => (typeof v === "string" && v.trim() && v.length <= n ? v.trim() : null);
  return list
    .filter((f) => f && FOLLOW_TYPES.has(f.type))
    .map((f) => {
      const value = str(f.value, 120);
      const words = Array.isArray(f.words) ? f.words.map((w) => str(w, 30)).filter(Boolean).slice(0, 8) : [];
      const label = str(f.label, 80) ?? value;
      if (f.type === "story" ? words.length < 2 : !value) return null;
      return { type: f.type, ...(value && { value }), ...(words.length && { words }), ...(label && { label }) };
    })
    .filter(Boolean)
    .slice(0, 30);
}

// Same rules as "Following" on the home page (public/follow.js), except a name
// must be a whole word, so following "Rome" doesn't match "Romeo".
export function followMatches(f, s) {
  if (f.type === "name") {
    const esc = f.value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`(^|[^\\p{L}])${esc}($|[^\\p{L}])`, "iu").test(String(s.title ?? ""));
  }
  return matches(f, s);
}

// The breaking event to send now, if any: the most important briefing event that
// many outlets are on, that started recently, and that hasn't been sent before.
export function pickBreaking(briefing, alreadySent, now = Date.now()) {
  const sent = new Set(alreadySent);
  return (
    (briefing?.items ?? []).find(
      (it) =>
        (it.sourceCount ?? it.sources?.length ?? 0) >= BREAK_SOURCES &&
        it.first &&
        now - Date.parse(it.first) < BREAK_FRESH_MS &&
        !it.graphic &&
        !(it.storyIds ?? [it.id]).some((id) => sent.has(id)),
    ) ?? null
  );
}

// New stories for a reader's follows since their last follow alert, one alert's worth.
export function followNews(follows, stories, since) {
  const hits = [];
  for (const s of stories ?? []) {
    if (!s.published || Date.parse(s.published) <= since || !s.title) continue;
    const f = follows.find((x) => followMatches(x, s));
    if (f) hits.push({ s, f });
  }
  hits.sort((a, b) => b.s.published.localeCompare(a.s.published));
  if (!hits.length) return null;
  const [{ s, f }] = hits;
  const more = hits.length - 1;
  return {
    title: `New on ${f.label ?? f.value ?? "a story you follow"}`,
    body: more ? `${s.title} (and ${more} more)` : s.title,
    image: s.image,
    url: s.id ? `/?s=${s.id}&from=push` : "/?from=push#following",
    tag: "follow",
  };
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

async function getJson(origin, file) {
  try {
    const res = await fetch(`${origin}/data/${file}`, { signal: AbortSignal.timeout(5000) });
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}

export async function sendDue(db, { origin, now = Date.now(), send = webpush.sendNotification, data = getJson } = {}) {
  const keys = await vapid(db);
  const [flat] = await db(["HGETALL", SUBS]);
  const subs = [];
  for (let i = 0; i + 1 < (flat ?? []).length; i += 2) subs.push([flat[i], JSON.parse(flat[i + 1])]);
  const morning = subs.filter(([, s]) => isDue(s, now));
  const alerting = subs.filter(([, s]) => (s.breaking || s.follows?.length || s.life?.length) && !isQuiet(s.tz, now) && alertsLeft(s, now) > 0);
  const out = { checked: subs.length, sent: 0, removed: 0, breaking: null };
  if (!morning.length && !alerting.length) return out;

  const briefing = await data(origin, "briefing.json");
  const options = { vapidDetails: { subject: `${origin}/about.html`, publicKey: keys.publicKey, privateKey: keys.privateKey }, TTL: 3 * 3600 };
  const deliver = async (id, s, payload, update) => {
    try {
      await send(s.subscription, JSON.stringify(payload), options);
      Object.assign(s, update);
      await db(["HSET", SUBS, id, JSON.stringify(s)]);
      out.sent++;
    } catch (e) {
      // Gone or no longer valid: the reader turned notifications off in the browser.
      if (e.statusCode === 404 || e.statusCode === 410) {
        await db(["HDEL", SUBS, id]);
        s.gone = true;
        out.removed++;
      }
    }
  };
  const counted = (s) => {
    const { date } = localNow(s.tz, now);
    return { sent: { date, n: (s.sent?.date === date ? s.sent.n : 0) + 1 } };
  };

  // 1. The morning briefing.
  const top = briefing?.items?.[0];
  await Promise.all(
    morning.map(([id, s]) =>
      deliver(id, s, {
        title: "Your 3-minute briefing is ready",
        body: top ? `Top story: ${top.title}` : "The ten stories that matter today, in pictures.",
        ...(top?.image && { image: top.image }),
        url: "/?from=push",
        tag: "briefing",
      }, { last: isDue(s, now) }),
    ),
  );

  // 2. Breaking news, to everyone who asked for it (one event per run).
  const breakers = alerting.filter(([, s]) => s.breaking && !s.gone);
  if (breakers.length) {
    const [kept] = await db(["GET", BREAKING]);
    const record = kept ? JSON.parse(kept) : [];
    const recent = record.filter((r) => now - r.at < 3 * 86_400_000);
    const event = pickBreaking(briefing, recent.flatMap((r) => r.ids), now);
    if (event) {
      // Claim it first, so two overlapping runs don't both send it.
      recent.push({ at: now, ids: event.storyIds ?? [event.id] });
      await db(["SET", BREAKING, JSON.stringify(recent)]);
      out.breaking = event.title;
      const payload = {
        title: `Breaking: ${event.sourceCount ?? event.sources?.length} newsrooms on this`,
        body: event.title,
        ...(event.image && { image: event.image }),
        url: `/?from=push#b-${event.id}`,
        tag: `breaking-${event.id}`,
      };
      await Promise.all(breakers.map(([id, s]) => deliver(id, s, payload, counted(s))));
    }
  }

  // 3. Follows: at most one alert per reader per run, folding several stories together.
  const followers = alerting.filter(([, s]) => s.follows?.length && !s.gone && alertsLeft(s, now) > 0);
  if (followers.length) {
    const news = await data(origin, "news.json");
    if (news?.stories?.length) {
      await Promise.all(
        followers.map(([id, s]) => {
          const alert = followNews(s.follows, news.stories, s.fsince ?? now);
          return alert ? deliver(id, s, alert, { ...counted(s), fsince: now }) : null;
        }),
      );
    }
  }

  // 4. For My Life: one digest per run when watched official figures update.
  const watchers = subs.filter(([, s]) => s.life?.length && !s.gone);
  if (watchers.length) {
    const household = await data(origin, "household.json");
    if (household?.series) {
      await Promise.all(
        watchers.map(async ([id, s]) => {
          const fresh = lifeNews(s.life, household, s.lifeSent ?? []);
          const all = Object.values(household.series).map((x) => x.latest?.evidence).filter(Boolean);
          // First run after turning this on: today's figures are the baseline, not news.
          if (!s.lifeSent) {
            s.lifeSent = all;
            await db(["HSET", SUBS, id, JSON.stringify(s)]);
            return;
          }
          if (!fresh.length || isQuiet(s.tz, now) || alertsLeft(s, now) <= 0) return;
          // Claim the exact set first so overlapping runs or retries can't send it twice.
          const key = createHash("sha256").update(`${id}|${fresh.map((f) => f.ev).sort().join(",")}`).digest("hex").slice(0, 24);
          const [claimed] = await db(["SET", `push:life:${key}`, "1", "NX", "EX", String(3 * 86400)]);
          if (claimed !== "OK") return;
          const topics = [...new Set(fresh.map((f) => LIFE_TOPICS[f.src.domain]))];
          await deliver(
            id,
            s,
            {
              title: `New official figures: ${topics.join(", ")}`,
              body: "See what they may mean for your household.",
              url: "/life.html?from=push",
              tag: "life",
            },
            { ...counted(s), lifeSent: [...new Set([...(s.lifeSent ?? []), ...all])].slice(-400) },
          );
        }),
      );
    }
  }
  return out;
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
      const time = body.time ?? null;
      if ((time !== null && !validTime(time)) || !validZone(body.tz)) return reply(400, { error: "bad time" });
      const follows = cleanFollows(body.follows);
      const breaking = body.breaking === true;
      const max = MAX_CHOICES.includes(body.max) ? body.max : 3;
      const id = idOf(sub.endpoint);
      const [oldRaw] = await db(["HGET", SUBS, id]);
      const old = oldRaw ? JSON.parse(oldRaw) : {};
      // No "life" at all: the page couldn't read the topics (the household is
      // behind the private lock), so keep the ones we have rather than clearing them.
      const life = body.life === undefined ? cleanLife(old.life) : cleanLife(body.life);
      if (!time && !breaking && !follows.length && !life.length) {
        await db(["HDEL", SUBS, id]);
        return reply(200, { ok: true, off: true });
      }
      // A new reader whose time has already passed today starts tomorrow, not with an instant ping.
      let last = old.last;
      if (time && !last) {
        const today = localNow(body.tz);
        const [h, m] = time.split(":").map(Number);
        if (today.minute >= h * 60 + m) last = today.date;
      }
      const saved = {
        subscription: { endpoint: sub.endpoint, keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth } },
        time,
        tz: body.tz,
        breaking,
        follows,
        life,
        ...(life.length && old.lifeSent && { lifeSent: old.lifeSent }),
        max,
        // Follow alerts only cover stories from now on, not a backlog.
        fsince: old.fsince ?? Date.now(),
        ...(last && { last }),
        ...(old.sent && { sent: old.sent }),
      };
      await db(["HSET", SUBS, id, JSON.stringify(saved)]);
      return reply(200, { ok: true, time, breaking, follows: follows.length, life: life.length, max });
    }
    reply(405, { error: "method" });
  } catch {
    reply(503, { enabled: false });
  }
}
