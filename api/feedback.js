// "Was this useful?" on the three-minute briefing: one tap, counted per day in
// the same Upstash Redis as the votes. No names or addresses are kept.
//   POST /api/feedback  { useful: true | false, reason?, reasonOnly? }  counts one answer
//   POST /api/feedback  { area: "life", domain, rule, reason }  For My Life feedback on one
//        insight: only the rule and the reason are counted, never the household profile
//   POST /api/feedback  { area: "family", rule, reason }  Family Intelligence Feed: the rule
//        and the reason only, never the watch list or the event
//   GET  /api/feedback  the last 14 days: [{ date, yes, no, reasons: { … }, life: { … } }]

import { redis } from "./vote.js";

export const REASONS = ["too-long", "missed-story", "not-my-topics", "hard-to-follow", "too-gloomy", "more-pictures"];
// For My Life: which rule, and what the reader said about it.
export const LIFE_DOMAINS = ["fuel", "energy", "groceries", "rates"];
export const LIFE_REASONS = ["useful", "not-apply", "incorrect", "unclear"];
// Family Intelligence Feed: the rule and the reason only (spec reasons).
export const FAMILY_REASONS = ["wrong-location", "wrong-service", "outdated", "duplicate", "not-relevant", "unsupported", "other"];
const KEEP_S = 120 * 24 * 60 * 60;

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
    if (req.method === "POST") {
      const body = await readJson(req);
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
