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

test("For My Life feedback counts rule and reason only, and rejects anything else", async () => {
  const calls = [];
  process.env.KV_REST_API_URL = "https://redis.test";
  process.env.KV_REST_API_TOKEN = "t";
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts) => {
    calls.push(JSON.parse(opts.body));
    return { ok: true, json: async () => JSON.parse(opts.body).map(() => ({ result: 1 })) };
  };
  const statuses = [];
  try {
    const res = { writeHead: (s) => (statuses.push(s), res), end: () => {} };
    await handler({ method: "POST", url: "/api/feedback", headers: {}, body: { area: "life", domain: "fuel", rule: "fuel@1", reason: "not-apply", gallons: "40-60" } }, res);
    await handler({ method: "POST", url: "/api/feedback", headers: {}, body: { area: "life", domain: "fuel", reason: "my car is red" } }, res);
    // Family Intelligence Feed: rule and reason only; anything else is dropped or refused.
    await handler({ method: "POST", url: "/api/feedback", headers: {}, body: { area: "family", rule: "streets@1", reason: "wrong-location", cd: "BK06" } }, res);
    await handler({ method: "POST", url: "/api/feedback", headers: {}, body: { area: "family", rule: "streets@1", reason: "I live at 12 Main St" } }, res);
    assert.deepEqual(statuses, [200, 400, 200, 400]);
    assert.equal(calls.length, 2);
    assert.match(calls[1][0][1], /^feedback:family:\d{4}-\d{2}-\d{2}$/);
    assert.equal(calls[1][0][2], "streets@1:wrong-location");
    assert.doesNotMatch(JSON.stringify(calls), /BK06|Main St/);
    assert.match(calls[0][0][1], /^feedback:life:\d{4}-\d{2}-\d{2}$/);
    assert.equal(calls[0][0][2], "fuel@1:not-apply");
    assert.doesNotMatch(JSON.stringify(calls), /40-60/);
  } finally {
    globalThis.fetch = realFetch;
    delete process.env.KV_REST_API_URL;
    delete process.env.KV_REST_API_TOKEN;
  }
});
