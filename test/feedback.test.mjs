import { test } from "node:test";
import assert from "node:assert/strict";
import handler, { tally } from "../api/feedback.js";

test("tally folds Redis hash replies into yes, no and reasons", () => {
  assert.deepEqual(tally(["yes", "4", "no", "2", "why:too-long", "1"]), { yes: 4, no: 2, reasons: { "too-long": 1 } });
  assert.deepEqual(tally(), { yes: 0, no: 0, reasons: {} });
});

test("feedback API counts answers, and a follow-up reason only adds the reason", async () => {
  const calls = [];
  process.env.KV_REST_API_URL = "https://redis.test";
  process.env.KV_REST_API_TOKEN = "t";
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts) => {
    calls.push(JSON.parse(opts.body));
    return { ok: true, json: async () => JSON.parse(opts.body).map(() => ({ result: 1 })) };
  };
  try {
    const res = { writeHead: () => res, end: () => {} };
    await handler({ method: "POST", url: "/api/feedback", headers: {}, body: { useful: false } }, res);
    await handler({ method: "POST", url: "/api/feedback", headers: {}, body: { useful: false, reason: "too-long", reasonOnly: true } }, res);
    assert.equal(calls[0][0][2], "no");
    assert.deepEqual(calls[1].map((c) => c[0]), ["HINCRBY", "EXPIRE"]);
    assert.equal(calls[1][0][2], "why:too-long");
  } finally {
    globalThis.fetch = realFetch;
    delete process.env.KV_REST_API_URL;
    delete process.env.KV_REST_API_TOKEN;
  }
});
