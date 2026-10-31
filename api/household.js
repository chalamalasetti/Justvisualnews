// For My Life, R3: a shared household without accounts or personal details.
// The browser encrypts the household (profile, dates, bills, saved steps) with
// a random key before sending it; the key lives only in the share link's #
// fragment, which browsers never send to a server. This stores only the
// ciphertext, under a random id, so we can't read it. Anyone with the link can
// read and update it; "Stop sharing" deletes it at once.
//   GET    /api/household?id=…                      { v, data, updated } or 404
//   PUT    /api/household  { id, token, v, data }   create (v = 0) or update (v = current); 409 on a stale v
//   DELETE /api/household  { id, token }            delete now
// Copies expire 90 days after the last change.

import { createHash } from "node:crypto";
import { redis } from "./vote.js";

export const ID_RE = /^[A-Za-z0-9_-]{22}$/;
export const MAX_DATA = 48_000;
const KEEP_S = 90 * 24 * 60 * 60;
const key = (id) => `hh:${id}`;
const hash = (token) => createHash("sha256").update(String(token)).digest("hex");

async function readJson(req) {
  if (req.body && typeof req.body === "object") return req.body;
  if (typeof req.body === "string") return JSON.parse(req.body);
  let raw = "";
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > MAX_DATA * 2) throw new Error("too large");
  }
  return raw ? JSON.parse(raw) : {};
}

export default async function handler(req, res) {
  const reply = (status, body) => {
    res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store", "x-robots-tag": "noindex" });
    res.end(JSON.stringify(body));
  };
  const db = redis();
  if (!db) return reply(200, { enabled: false });
  try {
    if (req.method === "GET") {
      const id = new URL(req.url, "http://x").searchParams.get("id") ?? "";
      if (!ID_RE.test(id)) return reply(400, { error: "bad id" });
      const [raw] = await db(["GET", key(id)]);
      if (!raw) return reply(404, { error: "not found" });
      const { v, data, updated } = JSON.parse(raw);
      return reply(200, { enabled: true, v, data, updated });
    }
    const body = await readJson(req);
    if (!ID_RE.test(body.id ?? "") || !ID_RE.test(body.token ?? "")) return reply(400, { error: "bad id or token" });
    const [raw] = await db(["GET", key(body.id)]);
    const cur = raw ? JSON.parse(raw) : null;
    if (cur && cur.t !== hash(body.token)) return reply(403, { error: "not allowed" });
    if (req.method === "DELETE") {
      if (cur) await db(["DEL", key(body.id)]);
      return reply(200, { ok: true });
    }
    if (req.method === "PUT") {
      if (typeof body.data !== "string" || !body.data || body.data.length > MAX_DATA || !/^[A-Za-z0-9_-]+$/.test(body.data)) return reply(400, { error: "bad data" });
      const v = Number(body.v);
      if ((cur?.v ?? 0) !== v) return reply(409, { error: "changed", v: cur?.v ?? 0 });
      const next = { t: cur?.t ?? hash(body.token), v: v + 1, data: body.data, updated: new Date().toISOString() };
      // A brand-new id must not already exist (NX); an update replaces it.
      const [ok] = await db(cur ? ["SET", key(body.id), JSON.stringify(next), "EX", String(KEEP_S)] : ["SET", key(body.id), JSON.stringify(next), "NX", "EX", String(KEEP_S)]);
      if (ok !== "OK") return reply(409, { error: "changed", v: 1 });
      return reply(200, { ok: true, v: next.v, updated: next.updated });
    }
    reply(405, { error: "method" });
  } catch {
    reply(503, { enabled: false });
  }
}
