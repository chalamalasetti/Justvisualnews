// "Was this useful?" on the three-minute briefing: one tap, counted per day in
// the same Upstash Redis as the votes. No names or addresses are kept.
//   POST /api/feedback  { useful: true | false, reason?, reasonOnly? }  counts one answer
//   POST /api/feedback  { area: "life", domain, rule, reason }  For My Life feedback on one
//        insight: only the rule and the reason are counted, never the household profile
//   POST /api/feedback  { area: "family", rule, reason }  Family Intelligence Feed: the rule
//        and the reason only, never the watch list or the event
//   POST /api/feedback  { area: "chat", kind, text, page }  a short note typed into the
//        "Ask the news" chat. Refused (422) if it looks like it holds personal details,
//        so those are never stored. No address, cookie or ID is kept with it; only a
//        salted, day-scoped hash of the address is used to cap notes at 5 a day.
//   GET  /api/feedback  the last 14 days: [{ date, yes, no, reasons: { … }, life: { … } }]
//   GET  /api/feedback?inbox=1                the oldest chat notes waiting for review
//   POST /api/feedback  { area: "inbox-ack", count }  drops the oldest `count` notes
//        Both inbox calls answer only the feedback-inbox workflow of this repo, which
//        proves itself with a GitHub OpenID Connect token (see _github-oidc.js).

import { createHash } from "node:crypto";
import { redis } from "./vote.js";
import { verifyWorkflowToken } from "./_github-oidc.js";
import { FEEDBACK_KINDS, checkFeedback, cleanPage } from "../public/feedback-lib.js";

export const REASONS = ["too-long", "missed-story", "not-my-topics", "hard-to-follow", "too-gloomy", "more-pictures"];
// For My Life: which rule, and what the reader said about it.
export const LIFE_DOMAINS = ["fuel", "energy", "groceries", "rates"];
export const LIFE_REASONS = ["useful", "not-apply", "incorrect", "unclear"];
// Family Intelligence Feed: the rule and the reason only (spec reasons).
export const FAMILY_REASONS = ["wrong-location", "wrong-service", "outdated", "duplicate", "not-relevant", "unsupported", "other"];
const KEEP_S = 120 * 24 * 60 * 60;
export const INBOX = "feedback:inbox";
const INBOX_MAX = 500;
const INBOX_KEEP_S = 60 * 24 * 60 * 60;
const PER_DAY = 5;

const day = (ms) => new Date(ms).toISOString().slice(0, 10);

export function tally(flat = []) {
  const out = { yes: 0, no: 0, reasons: {} };
  for (let i = 0; i + 1 < flat.length; i += 2) {
    const [field, n] = [flat[i], Number(flat[i + 1])];
    if (field === "yes" || field === "no") out[field] = n;
    else if (field.startsWith("why:")) out.reasons[field.slice(4)] = n;
  }
  return out;
}

async function readJson(req) {
  if (req.body && typeof req.body === "object") return req.body;
  if (typeof req.body === "string") return JSON.parse(req.body);
  let raw = "";
  for await (const chunk of req) raw += chunk;
  return raw ? JSON.parse(raw) : {};
}

export default async function handler(req, res) {
  const reply = (status, body, cache = "no-store") => {
    res.writeHead(status, { "content-type": "application/json", "cache-control": cache });
    res.end(JSON.stringify(body));
  };
  const db = redis();
  if (!db) return reply(200, { enabled: false });
  try {
    const url = new URL(req.url ?? "/", "http://x");
    const bearer = String(req.headers?.authorization ?? "").replace(/^Bearer\s+/i, "");
    if (req.method === "GET" && url.searchParams.has("inbox")) {
      if (!(await verifyWorkflowToken(bearer))) return reply(401, { error: "not allowed" });
      const items = (await db(["LRANGE", INBOX, "0", "99"]))[0] ?? [];
      return reply(200, { enabled: true, items: items.map((x) => { try { return JSON.parse(x); } catch { return null; } }).filter(Boolean), count: items.length });
    }
    if (req.method === "POST") {
      const body = await readJson(req);
      if (body.area === "inbox-ack") {
        if (!(await verifyWorkflowToken(bearer))) return reply(401, { error: "not allowed" });
        const n = Math.min(Math.max(Number.parseInt(body.count, 10) || 0, 0), 100);
        if (n) await db(["LTRIM", INBOX, String(n), "-1"]);
        return reply(200, { ok: true, dropped: n });
      }
      if (body.area === "chat") {
        if (!FEEDBACK_KINDS.includes(body.kind)) return reply(400, { error: "unknown kind" });
        const checked = checkFeedback(body.text);
        if (!checked.ok) return reply(checked.reason === "personal" ? 422 : 400, { error: checked.reason, found: checked.found });
        const date = day(Date.now());
        const ip = String(req.headers?.["x-forwarded-for"] ?? "").split(",")[0].trim() || "unknown";
        const who = createHash("sha256").update(`fb:${date}:${ip}`).digest("hex").slice(0, 16);
        const [n] = await db(["INCR", `fbrate:${date}:${who}`], ["EXPIRE", `fbrate:${date}:${who}`, "86400"]);
        if (Number(n) > PER_DAY) return reply(429, { error: "daily limit" });
        const at = new Date(Math.floor(Date.now() / 3600000) * 3600000).toISOString().slice(0, 13) + ":00Z";
        const note = { id: createHash("sha256").update(`${at}:${checked.text}:${Math.random()}`).digest("hex").slice(0, 8), at, kind: body.kind, page: cleanPage(body.page), text: checked.text };
        await db(["RPUSH", INBOX, JSON.stringify(note)], ["LTRIM", INBOX, String(-INBOX_MAX), "-1"], ["EXPIRE", INBOX, String(INBOX_KEEP_S)]);
        return reply(200, { ok: true });
      }
      if (body.area === "life") {
        if (!LIFE_DOMAINS.includes(body.domain) || !LIFE_REASONS.includes(body.reason)) return reply(400, { error: "unknown domain or reason" });
        const rule = /^[a-z]+@\d+$/.test(body.rule ?? "") ? body.rule : body.domain;
        const key = `feedback:life:${day(Date.now())}`;
        await db(["HINCRBY", key, `${rule}:${body.reason}`, "1"], ["EXPIRE", key, String(KEEP_S)]);
        return reply(200, { ok: true });
      }
      if (body.area === "family") {
        if (!/^[a-z]+@\d+$/.test(body.rule ?? "") || !FAMILY_REASONS.includes(body.reason)) return reply(400, { error: "unknown rule or reason" });
        const key = `feedback:family:${day(Date.now())}`;
        await db(["HINCRBY", key, `${body.rule}:${body.reason}`, "1"], ["EXPIRE", key, String(KEEP_S)]);
        return reply(200, { ok: true });
      }
      if (typeof body.useful !== "boolean") return reply(400, { error: "useful must be true or false" });
      const key = `feedback:${day(Date.now())}`;
      // A reason sent after the "Not really" tap has already been counted only adds the reason.
      const cmds = body.reasonOnly ? [] : [["HINCRBY", key, body.useful ? "yes" : "no", "1"]];
      if (REASONS.includes(body.reason)) cmds.push(["HINCRBY", key, `why:${body.reason}`, "1"]);
      cmds.push(["EXPIRE", key, String(KEEP_S)]);
      await db(...cmds);
      return reply(200, { ok: true });
    }
    const dates = Array.from({ length: 14 }, (_, i) => day(Date.now() - i * 86400000));
    const rows = await db(...dates.map((d) => ["HGETALL", `feedback:${d}`]), ...dates.map((d) => ["HGETALL", `feedback:life:${d}`]));
    const life = (flat = []) => Object.fromEntries(Array.from({ length: Math.floor(flat.length / 2) }, (_, i) => [flat[2 * i], Number(flat[2 * i + 1])]));
    return reply(200, { enabled: true, days: dates.map((date, i) => ({ date, ...tally(rows[i]), life: life(rows[i + dates.length]) })) }, "public, max-age=0, s-maxage=60");
  } catch {
    return reply(503, { enabled: false });
  }
}
