import { test } from "node:test";
import assert from "node:assert/strict";
import handler, { pairs } from "../api/vote.js";

test("vote leaderboard pairs flat Redis replies", () => {
  assert.deepEqual(pairs(["abc", "3", "def", "1"]), [{ id: "abc", n: 3 }, { id: "def", n: 1 }]);
  assert.deepEqual(pairs(), []);
});

test("vote API says disabled when no database is connected", async () => {
  delete process.env.KV_REST_API_URL;
  delete process.env.UPSTASH_REDIS_REST_URL;
  let status, body;
  const res = { writeHead: (s) => ((status = s), res), end: (b) => (body = JSON.parse(b)) };
  await handler({ method: "GET", url: "/api/vote", headers: {} }, res);
  assert.equal(status, 200);
  assert.deepEqual(body, { enabled: false });
});
