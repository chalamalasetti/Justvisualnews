// For My Life R3: calendar, history, bills, read-aloud, shared household.
// Synthetic data only. No personal details anywhere: only amounts, months,
// dates and fixed choices.
import { test } from "node:test";
import assert from "node:assert/strict";
import { upcoming, toICS, firstFriday, cleanDates, recordHistory, changesFor, compareBills, cleanBills, daysUntil, FED_DECISIONS } from "../public/life-plan.js";
import { spokenSummary, trendOf, VOICE_LANGS, PHRASE_KEYS, voiceFor } from "../public/life-voice.js";
import { encrypt, decrypt, newId, newKey, parseJoin, linkFor, startSharing, push, pull, preview, stopSharing, collect } from "../public/life-share.js";
import handler, { ID_RE } from "../api/household.js";

const NOW = Date.parse("2026-10-31T12:00:00Z");

class Store {
  constructor(init = {}) {
    this.m = new Map(Object.entries(init).map(([k, v]) => [k, JSON.stringify(v)]));
  }
  getItem(k) {
    return this.m.has(k) ? this.m.get(k) : null;
  }
  setItem(k, v) {
    this.m.set(k, String(v));
  }
  removeItem(k) {
    this.m.delete(k);
  }
}

// ---------------------------------------------------------------- calendar

test("calendar: own dates and scheduled official dates, soonest first, within the window", () => {
  const dates = [
    { kind: "lease", date: "2026-12-01" },
    { kind: "insurance", date: "2027-06-01" }, // too far
    { kind: "mortgage", date: "2026-10-01" }, // past
    { kind: "lease", date: "not a date" },
  ];
  const list = upcoming(dates, { now: NOW, days: 60 });
  assert.deepEqual(list.map((e) => e.id), ["jobs-2026-11-06", "lease-2026-12-01", "jobs-2026-12-04", "fed-2026-12-09"].filter((id) => list.some((e) => e.id === id)));
  const lease = list.find((e) => e.kind === "lease");
  assert.equal(lease.domain, "housing");
  assert.match(lease.tip, /Asking rents/);
  assert.equal(firstFriday(2026, 10), "2026-11-06");
  assert.equal(daysUntil("2026-12-01", NOW), 31);
  assert.ok(FED_DECISIONS.every((d) => d.startsWith("2026-")));
});

test("calendar keeps only a date and a kind: no free text that could hold personal details", () => {
  const [d] = cleanDates([{ kind: "lease", date: "2026-12-01", note: "Jane Doe, 12 Main St, acct 12345" }]);
  assert.deepEqual(Object.keys(d).sort(), ["date", "id", "kind"]);
  assert.doesNotMatch(JSON.stringify(upcoming([d], { now: NOW })), /Jane|Main St|12345/);
});

test("calendar exports a valid all-day .ics", () => {
  const ics = toICS(upcoming([{ kind: "lease", date: "2026-12-01" }], { now: NOW, days: 40, topics: [] }), NOW);
  assert.match(ics, /^BEGIN:VCALENDAR\r\n/);
  assert.match(ics, /DTSTART;VALUE=DATE:20261201\r\nDTEND;VALUE=DATE:20261202/);
  assert.match(ics, /SUMMARY:🏠 Lease renewal/);
  assert.match(ics, /END:VCALENDAR\r\n$/);
});

// ---------------------------------------------------------------- history

test("history: one line per topic per day, only changes listed, 180 days kept", () => {
  const data = { series: { gas: { latest: { date: "2026-10-26", value: 3.4 } } } };
  const ins = (headline) => ({ insights: [{ domain: "fuel", headline, applicability: "applies", series: ["gas"] }] });
  let h = recordHistory([{ day: "2026-01-01", domain: "fuel", headline: "old" }], ins("Pump prices rose"), data, NOW);
  assert.equal(h.length, 1, "entries older than 180 days drop out");
  h = recordHistory(h, ins("Pump prices fell"), data, NOW); // same day: replaced
  assert.equal(h.length, 1);
  h = recordHistory(h, ins("Pump prices fell"), data, NOW + 86400000);
  h = recordHistory(h, ins("Pump prices rose"), data, NOW + 2 * 86400000);
  assert.equal(h.length, 3);
  assert.deepEqual(changesFor(h, "fuel").map((x) => x.headline), ["Pump prices rose", "Pump prices fell"]);
});

// ---------------------------------------------------------------- bills

const official = {
  sources: [{ id: "electricity", label: "Electricity, US city average price" }],
  series: {
    electricity: {
      history: [
        { date: "2026-08-01", value: 0.19 },
        { date: "2026-09-01", value: 0.196 },
      ],
    },
  },
};

test("bills: amounts only, compared with the earlier bill and the official change, exactly", () => {
  const rows = compareBills(
    [
      { kind: "electricity", month: "2026-08", amount: "120.00", usage: "800" },
      { kind: "electricity", month: "2026-09", amount: "138", usage: "850" },
    ],
    official,
  );
  const [r] = rows;
  assert.equal(r.change, "15.0");
  assert.equal(r.official, "3.2");
  assert.match(r.lines[0], /from \$120\.00 in Aug 2026 to \$138\.00 in Sep 2026, up \$18\.00 \(15\.0%\)\./);
  assert.match(r.lines[1], /\$0\.150 then \$0\.162/);
  assert.match(r.lines[2], /changed \+3\.2%/);
  assert.match(r.lines[3], /doesn't judge/);
  assert.equal(rows.total, undefined);
});

test("bills: a single bill asks for an earlier one; no official month means no comparison", () => {
  assert.match(compareBills([{ kind: "water", month: "2026-09", amount: "40" }], official)[0].lines[0], /Add an earlier bill/);
  const r = compareBills([{ kind: "electricity", month: "2026-05", amount: "90" }, { kind: "electricity", month: "2026-06", amount: "80" }], official)[0];
  assert.match(r.lines[0], /down \$10\.00 \(−11\.1%\)/);
  assert.match(r.lines.at(-1), /no official figure for both of these months/);
});

test("bills drop anything but kind, month, amount and usage", () => {
  const [b] = cleanBills([{ kind: "electricity", month: "2026-09", amount: "99.5", usage: "700", account: "123-456", provider: "ACME", name: "Pat" }]);
  assert.deepEqual(Object.keys(b).sort(), ["amount", "id", "kind", "month", "usage"]);
  assert.equal(cleanBills([{ kind: "electricity", month: "2026-09", amount: "ninety" }]).length, 0);
});

// ---------------------------------------------------------------- voice

const result = {
  insights: [
    { domain: "fuel", headline: "Pump prices rose", applicability: "applies", next: { text: "Check stations." } },
    { domain: "groceries", headline: "Grocery prices are rising more slowly", applicability: "applies", next: { text: "No action needed." } },
    { domain: "rates", headline: "The Fed cut its rate", applicability: "may_apply", next: { text: "No action needed." } },
  ],
};

test("read-aloud: every language has every phrase, and summaries carry no numbers", () => {
  for (const lang of Object.keys(VOICE_LANGS)) {
    const lines = spokenSummary(result, lang);
    assert.equal(lines.length, 5, lang);
    assert.ok(lines.every((l) => l && !/undefined/.test(l)), lang);
    assert.doesNotMatch(lines.join(" "), /\d/, lang);
  }
  assert.equal(PHRASE_KEYS.length, 20);
  const te = spokenSummary(result, "te");
  assert.match(te[1], /^ఇంధన ధరలు పెరిగాయి\. ఇది మీకు వర్తిస్తుంది\. పేజీలో సూచించిన తదుపరి అడుగు ఉంది\.$/);
  assert.deepEqual(result.insights.map(trendOf), ["up", "slower", "down"]);
  assert.deepEqual(spokenSummary(result, "en", { englishStory: "Full story." }), ["Full story."]);
});

test("read-aloud picks a matching device voice, or none", () => {
  const voices = [{ lang: "en-US" }, { lang: "hi_IN" }];
  assert.equal(voiceFor(voices, "hi-IN").lang, "hi_IN");
  assert.equal(voiceFor(voices, "te-IN"), null);
});

// ---------------------------------------------------------------- sharing

function fakeRedis() {
  const m = new Map();
  return {
    m,
    fetch: async (url, init) => {
      const cmds = JSON.parse(init.body);
      const out = cmds.map(([op, k, v, ...rest]) => {
        if (op === "GET") return { result: m.get(k) ?? null };
        if (op === "SET") {
          if (rest.includes("NX") && m.has(k)) return { result: null };
          m.set(k, v);
          return { result: "OK" };
        }
        if (op === "DEL") return { result: m.delete(k) ? 1 : 0 };
        return { result: null };
      });
      return new Response(JSON.stringify(out));
    },
  };
}

// Route the client's relative "api/household" calls to the handler.
function clientFetch() {
  return async (url, init = {}) => {
    let status;
    let body;
    const res = { writeHead: (s) => ((status = s), res), end: (b) => (body = b) };
    await handler({ method: init.method ?? "GET", url: `/${url}`, headers: {}, body: init.body ? JSON.parse(init.body) : undefined }, res);
    return new Response(body, { status });
  };
}

async function withRedis(fn) {
  const r = fakeRedis();
  const realFetch = globalThis.fetch;
  process.env.KV_REST_API_URL = "https://redis.test";
  process.env.KV_REST_API_TOKEN = "t";
  globalThis.fetch = r.fetch;
  try {
    await fn(r, clientFetch());
  } finally {
    globalThis.fetch = realFetch;
    delete process.env.KV_REST_API_URL;
    delete process.env.KV_REST_API_TOKEN;
  }
}

test("encryption round-trips, and the link keeps the key out of what the server sees", async () => {
  const key = newKey();
  const data = await encrypt({ household: { fields: { home: { value: "rent" } } } }, key);
  assert.doesNotMatch(data, /rent/);
  assert.deepEqual(await decrypt(data, key), { household: { fields: { home: { value: "rent" } } } });
  await assert.rejects(decrypt(data, newKey()));
  const s = { id: newId(), token: newId(), key };
  assert.match(s.id, ID_RE);
  assert.deepEqual(parseJoin(new URL(linkFor("https://x", s)).hash), s);
  assert.equal(parseJoin("#join=bad"), null);
});

test("shared household: create, join with preview, update, conflict takes the newer copy, stop deletes", async () => {
  await withRedis(async (redis, fetchFn) => {
    const a = new Store({ household: { version: 1, fields: { home: { value: "rent" } } }, lifeBills: [{ kind: "rent", month: "2026-09", amount: "1500" }], lifeHistory: [{ day: "x" }] });
    const s = await startSharing({ storage: a, fetchFn });
    const stored = [...redis.m.values()][0];
    assert.doesNotMatch(stored, /rent|1500/, "the server only ever holds ciphertext");
    assert.doesNotMatch(stored, new RegExp(s.token), "and only a hash of the token");

    const b = new Store();
    const p = await preview(parseJoin(new URL(linkFor("https://x", s)).hash), { fetchFn });
    assert.equal(p.bundle.household.fields.home.value, "rent");
    assert.equal(b.getItem("household"), null, "nothing changes before confirming");
    p.confirm(b);
    assert.deepEqual(collect(b), collect(a));
    assert.equal(b.getItem("lifeHistory"), null, "history stays on each device");

    // B changes something; A pulls it.
    b.setItem("household", JSON.stringify({ version: 2, fields: { home: { value: "mortgage" } } }));
    assert.equal((await push({ storage: b, fetchFn })).v, 2);
    assert.equal((await pull({ storage: a, fetchFn })).updated, true);
    assert.equal(JSON.parse(a.getItem("household")).fields.home.value, "mortgage");

    // Both edit from v2: the second push gets the newer copy instead of overwriting it.
    a.setItem("lifeWatch", JSON.stringify(["fuel"]));
    b.setItem("lifeWatch", JSON.stringify(["rates"]));
    await push({ storage: a, fetchFn });
    const r = await push({ storage: b, fetchFn });
    assert.equal(r.conflict, true);
    assert.deepEqual(JSON.parse(b.getItem("lifeWatch")), ["fuel"]);

    await stopSharing({ storage: a, fetchFn });
    assert.equal(redis.m.size, 0, "deleted at once");
    assert.equal((await pull({ storage: b, fetchFn })).gone, true);
  });
});

test("AT15: a wrong token can't change or delete a household, and bad ids reveal nothing", async () => {
  await withRedis(async (redis, fetchFn) => {
    const s = await startSharing({ storage: new Store({ household: { fields: {} } }), fetchFn });
    const call = (method, body) => fetchFn("api/household", { method, body: JSON.stringify(body) });
    assert.equal((await call("PUT", { id: s.id, token: newId(), v: 1, data: "abc" })).status, 403);
    assert.equal((await call("DELETE", { id: s.id, token: newId() })).status, 403);
    assert.equal(redis.m.size, 1);
    assert.equal((await fetchFn(`api/household?id=${newId()}`)).status, 404);
    assert.equal((await fetchFn("api/household?id=../../etc")).status, 400);
    assert.equal((await call("PUT", { id: newId(), token: newId(), v: 0, data: "x".repeat(60_000) })).status, 400);
  });
});

test("Delete everything also removes dates, bills, history and the share link", async () => {
  const { deleteProfile } = await import("../public/life-lib.js");
  const m = new Map(["household", "lifeDates", "lifeBills", "lifeHistory", "lifeShare", "lifeVoiceLang", "theme"].map((k) => [k, "1"]));
  deleteProfile({ removeItem: (k) => m.delete(k) });
  assert.deepEqual([...m.keys()], ["theme"]);
});
