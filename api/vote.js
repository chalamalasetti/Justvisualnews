// "Photo of the day" votes, kept in a free Upstash Redis database.
//   GET  /api/vote          today's most-loved photos: { enabled, date, top: [{ id, n }] }
//   POST /api/vote?id=<id>  one heart for a photo, at most one per visitor per photo per day
// Turned on by connecting Upstash Redis to the Vercel project (Storage tab), which sets
// KV_REST_API_URL / KV_REST_API_TOKEN (or UPSTASH_REDIS_REST_URL / _TOKEN). Without them
// it answers { enabled: false } and the site hides the hearts.

import { createHash } from "node:crypto";

const DAY_S = 24 * 60 * 60;

export function redis(env = process.env) {
  const url = env.KV_REST_API_URL || env.UPSTASH_REDIS_REST_URL;
  const token = env.KV_REST_API_TOKEN || env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) return null;
  return async (...commands) => {
    const res = await fetch(`${url.replace(/\/$/, "")}/pipeline`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify(commands),
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) throw new Error(`redis ${res.status}`);
    return (await res.json()).map((r) => r.result);
  };
}

// ZREVRANGE ... WITHSCORES comes back flat: [id, score, id, score, ...].
export function pairs(flat = []) {
  const out = [];
  for (let i = 0; i + 1 < flat.length; i += 2) out.push({ id: flat[i], n: Number(flat[i + 1]) });
  return out;
}

export default async function handler(req, res) {
  const send = (status, body, cache = "no-store") => {
    res.writeHead(status, { "content-type": "application/json", "cache-control": cache });
    res.end(JSON.stringify(body));
  };
  const db = redis();
  const date = new Date().toISOString().slice(0, 10);
  if (!db) return send(200, { enabled: false }, "public, max-age=0, s-maxage=300");
  const board = `votes:${date}`;

  try {
    if (req.method === "POST") {
      const id = String(new URL(req.url, "http://x").searchParams.get("id") ?? "");
      if (!/^[0-9a-f]{10}$/.test(id)) return send(400, { error: "bad id" });
      // Who voted is kept only as a salted hash of the address, and only for two days.
      const ip = String(req.headers["x-forwarded-for"] ?? "").split(",")[0].trim() || "unknown";
      const who = createHash("sha256").update(`${date}:${ip}`).digest("hex").slice(0, 16);
      const [fresh] = await db(["SET", `voted:${date}:${who}:${id}`, "1", "NX", "EX", String(2 * DAY_S)]);
      if (fresh !== "OK") {
        const [n] = await db(["ZSCORE", board, id]);
        return send(200, { id, n: Number(n ?? 0), counted: false });
      }
      const [n] = await db(["ZINCRBY", board, "1", id], ["EXPIRE", board, String(14 * DAY_S)]);
      return send(200, { id, n: Number(n), counted: true });
    }
    const [flat] = await db(["ZREVRANGE", board, "0", "49", "WITHSCORES"]);
    return send(200, { enabled: true, date, top: pairs(flat) }, "public, max-age=0, s-maxage=20");
  } catch {
    return send(503, { enabled: false });
  }
}
