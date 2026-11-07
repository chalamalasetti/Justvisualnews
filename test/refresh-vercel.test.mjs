import test from 'node:test';
import assert from 'node:assert/strict';
import { refresh, freshDataset } from '../scripts/refresh-vercel.mjs';

const hook = 'https://api.vercel.com/v1/integrations/deploy/test/secret';
const start = Date.parse('2026-10-31T20:00:00Z');
const dataset = time => ({ updated: new Date(time).toISOString(), stories: [{ id: 'story' }] });
function harness(reads, trigger = async () => ({ ok: true })) {
  let time = start;
  const calls = [], logs = [];
  return { calls, logs, options: {
    hook, now: () => time, timeoutMs: 90_000, intervalMs: 30_000,
    sleep: async ms => { time += ms; }, log: line => logs.push(line),
    fetchImpl: async (url, init) => {
      calls.push({ url, init });
      if (init.method === 'POST') return trigger();
      const value = reads.length > 1 ? reads.shift() : reads[0];
      if (value instanceof Error) throw value;
      return { ok: true, json: async () => value };
    },
  } };
}

test('missing or wrong-host hook fails before any network call', async () => {
  const h = harness([]);
  await assert.rejects(refresh({ ...h.options, hook: '' }), /missing/);
  await assert.rejects(refresh({ ...h.options, hook: 'https://example.com/secret' }), /Expected/);
  assert.equal(h.calls.length, 0);
});

test('PENDING acceptance is insufficient; wait for new nonempty production data', async () => {
  const old = dataset(start - 3_600_000), next = dataset(start + 30_000);
  const h = harness([old, old, next]);
  assert.deepEqual(await refresh(h.options), next);
  assert.equal(h.calls.filter(c => c.init.method === 'POST').length, 1);
  assert.ok(h.calls.filter(c => !c.init.method).every(c => c.init.cache === 'no-store'));
});

test('unchanged data times out instead of falsely succeeding', async () => {
  const h = harness([dataset(start - 3_600_000)]);
  await assert.rejects(refresh(h.options), /did not refresh/);
});

test('invalid dates, empty stories, pre-run and future timestamps fail the freshness gate', () => {
  for (const data of [{}, { updated: 'bad', stories: [{}] }, { ...dataset(start), stories: [] }, dataset(start - 1), dataset(start + 120_000)]) {
    assert.equal(freshDataset(data, start - 60_000, start, start), false);
  }
  assert.equal(freshDataset(dataset(start), start, start, start), false);
  assert.equal(freshDataset(dataset(start), start - 60_000, start, start), true);
});

test('transient baseline and polling failure recover without skipping production verification', async () => {
  const h = harness([new Error('offline'), new Error('offline'), dataset(start + 30_000)]);
  await refresh(h.options);
  assert.ok(h.logs.some(s => s.startsWith('Verified production news')));
});

test('rejected and failing hook requests fail without exposing the secret URL', async () => {
  for (const trigger of [async () => ({ ok: false, status: 429 }), async () => { throw new Error(hook); }]) {
    const h = harness([dataset(start - 1)], trigger);
    await assert.rejects(refresh(h.options), error => !error.message.includes(hook) && /Vercel/.test(error.message));
    assert.ok(h.logs.every(s => !s.includes('secret')));
  }
});
