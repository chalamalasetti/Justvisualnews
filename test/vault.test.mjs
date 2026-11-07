// Private vault (six-digit PIN lock): spec tests V01–V25 that can run without a
// browser. The browser-only ones (DOM clearing, tab hiding, keyboard use, real
// IndexedDB and the network log) run in scripts/vault-check.mjs.

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import * as C from "../public/vault-crypto.js";
import { argon2id } from "../public/vendor/noble-hashes/argon2.js";
import { createVault, memoryBackend, delayFor, readBackup, mergeData, summarize, VaultError, SCHEMA, ATTEMPTS_KEY } from "../public/vault-core.js";
import { privateStorage, bindVault, VaultLocked, PRIVATE_KEYS, VAULT_MARKER, SCHEMA_KEY } from "../public/private-storage.js";
import * as L from "../public/life-lib.js";
import * as F from "../public/family-lib.js";
import * as S from "../public/life-share.js";

// Fast Argon2id settings for most tests; one test uses the real ones.
const FAST = { ...C.KDF_DEFAULT, m: 8192, t: 1 };

function memStorage(init = {}) {
  const m = new Map(Object.entries(init));
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => void m.set(k, String(v)),
    removeItem: (k) => void m.delete(k),
    keys: () => [...m.keys()],
    dump: () => Object.fromEntries(m),
  };
}
function hub() {
  const members = [];
  return () => {
    const ch = {
      onmessage: null,
      postMessage(data) {
        for (const o of members) if (o !== ch) o.onmessage?.({ data: structuredClone(data) });
      },
    };
    members.push(ch);
    return ch;
  };
}
const PROFILE = JSON.stringify({ version: 3, fields: { region: { value: "us-ny", provenance: "user_entered", updatedAt: "2026-10-01T00:00:00Z" }, ages: { value: ["5-12"], provenance: "user_entered", updatedAt: "2026-10-01T00:00:00Z" } } });
const WATCH = JSON.stringify({ version: 2, fields: { zip: { value: "11201", provenance: "user_entered" }, borough: { value: "BK", provenance: "derived" } } });
const BILLS = JSON.stringify([{ id: "electric-2026-09", kind: "electric", month: "2026-09", amount: 143.27 }]);
const DATES = JSON.stringify([{ id: "renewal-2027-01-15", date: "2027-01-15", kind: "lease" }]);
const SHARE = JSON.stringify({ id: "a".repeat(22), token: "b".repeat(22), key: "c".repeat(43), v: 4 });
const legacy = () => ({ household: PROFILE, familyWatch: WATCH, lifeBills: BILLS, lifeDates: DATES, lifeShare: SHARE, theme: "dark", follows: "[]" });

function setupWorld(init = legacy(), opts = {}) {
  const local = memStorage(init);
  const session = memStorage();
  const backend = memoryBackend();
  const mk = opts.hub ?? hub();
  let clock = Date.parse("2026-10-31T12:00:00Z");
  const now = () => clock;
  const make = () => createVault({ backend, local, session, channel: mk(), now, kdf: FAST, crypto: true });
  return { local, session, backend, make, advance: (ms) => (clock += ms), now, mk };
}
async function newVault(w, pin = "048213") {
  const v = w.make();
  await v.init();
  const r = await v.setup({ pin, confirm: pin });
  return { v, ...r };
}

test.afterEach(() => bindVault(null));

// ------------------------------------------------------------ crypto building blocks

test("vendored Argon2id matches the RFC 9106 test vector", () => {
  const out = argon2id(new Uint8Array(32).fill(1), new Uint8Array(16).fill(2), { t: 3, m: 32, p: 4, key: new Uint8Array(8).fill(3), personalization: new Uint8Array(12).fill(4), dkLen: 32 });
  assert.equal(Buffer.from(out).toString("hex"), "0d640df58d78766c08c037a34a8b53c9d01ef0452d75b65eb52520e96b01e659");
});

test("V01: a PIN with leading zeros is kept as six characters, and unlocks", async () => {
  assert.deepEqual(C.checkPin("004719"), { ok: true });
  assert.equal(C.checkPin(4719).ok, false, "a number is refused, so leading zeros can't be lost");
  const w = setupWorld();
  const { v } = await newVault(w, "004719");
  v.lock();
  await assert.rejects(v.unlock("4719"), (e) => e.code === "format");
  await v.unlock("004719");
  assert.equal(v.status, "unlocked");
});

test("V02: mismatched, repeated and straight-run PINs are refused with a reason", async () => {
  for (const [pin, confirm, reason] of [
    ["048213", "048214", "mismatch"],
    ["777777", "777777", "repeat"],
    ["123456", "123456", "sequence"],
    ["012345", "012345", "sequence"],
    ["987654", "987654", "sequence"],
    ["543210", "543210", "sequence"],
    ["12345", "12345", "format"],
    ["12a456", "12a456", "format"],
  ]) {
    const c = C.checkPinPair(pin, confirm);
    assert.equal(c.ok, false, pin);
    assert.equal(c.reason, reason, pin);
    assert.ok(c.message.length > 10);
  }
  const w = setupWorld();
  const v = w.make();
  await v.init();
  await assert.rejects(v.setup({ pin: "111111", confirm: "111111" }), (e) => e.code === "repeat");
  assert.equal(v.status, "none");
  assert.equal(w.local.getItem("household"), PROFILE, "nothing moved");
});

test("the default Argon2id settings are the OWASP minimum and unlock works with them", async () => {
  assert.deepEqual({ m: C.KDF_DEFAULT.m, t: C.KDF_DEFAULT.t, p: C.KDF_DEFAULT.p }, { m: 19456, t: 2, p: 1 });
  const local = memStorage(legacy());
  const v = createVault({ backend: memoryBackend(), local, session: memStorage(), crypto: true });
  await v.init();
  const t0 = performance.now();
  await v.setup({ pin: "260731", confirm: "260731" });
  v.lock();
  await v.unlock("260731");
  assert.equal(v.status, "unlocked");
  assert.ok(performance.now() - t0 < 30_000);
});

test("recovery keys are 160 random bits, typed forgivingly", () => {
  const k = C.newRecoveryKey();
  assert.match(k, /^([0-9A-HJKMNP-TV-Z]{4}-){7}[0-9A-HJKMNP-TV-Z]{4}$/);
  const bytes = C.parseRecoveryKey(k);
  assert.equal(bytes.length, 20);
  assert.deepEqual(C.parseRecoveryKey(k.toLowerCase().replace(/-/g, " ")), bytes);
  assert.equal(C.parseRecoveryKey("not a key"), null);
  assert.notEqual(C.newRecoveryKey(), k);
});

// ------------------------------------------------------------ migration and storage

test("set-up moves every household key into the vault and leaves no plain copy", async () => {
  const w = setupWorld();
  const { v, recoveryKey } = await newVault(w);
  assert.match(recoveryKey, /^[0-9A-Z]{4}-/);
  assert.equal(v.status, "unlocked");
  assert.deepEqual(v.audit(), []);
  for (const k of PRIVATE_KEYS) assert.equal(w.local.getItem(k), null, k);
  assert.equal(w.local.getItem("theme"), "dark", "appearance stays outside");
  assert.equal(w.local.getItem("follows"), "[]", "Following stays outside, as disclosed");
  assert.ok(w.local.getItem(VAULT_MARKER));
  assert.equal(v.storage.getItem("household"), PROFILE);
  assert.equal(v.storage.getItem("lifeBills"), BILLS);
  assert.equal(v.header.recoveryConfirmed, false);
});

test("V08: nothing private is readable in storage: no PIN, profile, ZIP, amounts or labels", async () => {
  const w = setupWorld();
  const pin = "048213";
  const { v } = await newVault(w, pin);
  v.storage.setItem("lifeHistory", JSON.stringify([{ at: "2026-10-31", text: "Your electricity bill is above the city average" }]));
  await v.flush();
  const everything = JSON.stringify({ local: w.local.dump(), backend: w.backend.raw() });
  for (const secret of [pin, "11201", "us-ny", "143.27", "electric", "lease", "Brooklyn", '"BK"', "above the city average", "c".repeat(43), '"5-12"']) assert.ok(!everything.includes(secret), `found ${secret}`);
  // The header holds only ids, times, wrapped keys and KDF settings.
  assert.deepEqual(Object.keys(w.backend.raw().header).sort(), ["createdAt", "format", "hseq", "installation", "recoveryConfirmed", "schema", "state", "updatedAt", "vaultId", "wraps"]);
});

test("V12: a quota failure during set-up keeps the plain data and claims nothing", async () => {
  const w = setupWorld();
  const v = w.make();
  await v.init();
  w.backend.failNext("create");
  await assert.rejects(v.setup({ pin: "048213", confirm: "048213" }), (e) => e.code === "save-failed" && /Nothing changed/.test(e.message));
  assert.equal(v.status, "none");
  assert.equal(w.local.getItem("household"), PROFILE);
  assert.equal(w.local.getItem(VAULT_MARKER), null);
  assert.equal(w.backend.raw().header, null);
});

test("V12: set-up interrupted before the switch is undone on the next load; after the switch it is finished", async () => {
  // Before the switch: staging written, no marker. The plain copy is still the real one.
  const w = setupWorld();
  const { v } = await newVault(w);
  const raw = w.backend.raw();
  const w2 = setupWorld();
  await w2.backend.create({ ...raw.header, state: "staging" }, raw.payload);
  const v2 = w2.make();
  assert.equal(await v2.init(), "none");
  assert.equal(w2.local.getItem("household"), PROFILE);
  assert.equal(w2.backend.raw().header, null);
  // After the switch (marker set) but before clean-up: finish without the PIN, then it's locked.
  const w3 = setupWorld();
  await w3.backend.create({ ...raw.header, state: "staging" }, raw.payload);
  w3.local.setItem(VAULT_MARKER, raw.header.vaultId);
  const v3 = w3.make();
  assert.equal(await v3.init(), "locked");
  for (const k of PRIVATE_KEYS) assert.equal(w3.local.getItem(k), null);
  assert.equal(w3.backend.raw().header.state, "active");
  await v3.unlock("048213");
  assert.equal(v3.storage.getItem("household"), PROFILE);
  v.lock();
});

test("V12: a failed write keeps the last good version and reports it; no plaintext fallback", async () => {
  const w = setupWorld();
  const { v } = await newVault(w);
  let failed = 0;
  v.on("save-failed", () => failed++);
  const before = w.backend.raw().payload;
  w.backend.failNext("casPayload");
  v.storage.setItem("lifeBills", "[]");
  await assert.rejects(v.flush());
  assert.equal(failed, 1);
  assert.deepEqual(w.backend.raw().payload, before);
  assert.equal(w.local.getItem("lifeBills"), null, "never written in plain");
  await v.flush();
  assert.equal(w.backend.raw().payload.seq, before.seq + 1, "retried on the next flush");
});

// ------------------------------------------------------------ lock state

test("V03: a new page load (or a new tab) starts locked; private reads throw VaultLocked", async () => {
  const w = setupWorld();
  const { v } = await newVault(w);
  await v.lock();
  bindVault(null);
  const fresh = w.make();
  assert.equal(await fresh.init(), "locked");
  assert.throws(() => fresh.storage.getItem("household"), VaultLocked);
  // Pages that read through privateStorage fail closed: no plaintext fallback.
  globalThis.localStorage = w.local;
  try {
    assert.throws(() => privateStorage.getItem("household"), VaultLocked);
    assert.deepEqual(L.loadProfile(), L.emptyProfile(), "life-lib sees nothing, not the old plain copy");
    assert.deepEqual(F.loadWatch(), F.emptyWatch());
    await fresh.unlock("048213");
    assert.equal(privateStorage.getItem("household"), PROFILE);
    assert.equal(L.loadProfile().fields.region.value, "us-ny");
    assert.equal(F.loadWatch().fields.zip.value, "11201");
  } finally {
    delete globalThis.localStorage;
  }
});

test("V04: locking drops the decrypted copy; writes after locking are refused", async () => {
  const w = setupWorld();
  const { v } = await newVault(w);
  v.storage.setItem("lifeIntroDone", "true");
  const done = v.lock();
  assert.equal(v.status, "locked");
  assert.throws(() => v.storage.getItem("household"), VaultLocked);
  assert.throws(() => v.storage.setItem("household", "{}"), VaultLocked);
  await done;
  // The change made just before locking was still saved, encrypted.
  const again = w.make();
  await again.init();
  await again.unlock("048213");
  assert.equal(again.storage.getItem("lifeIntroDone"), "true");
});

test("V06: Lock now and Delete everything reach other tabs, and messages carry no secrets", async () => {
  const mk = hub();
  const sent = [];
  const spy = () => {
    const ch = mk();
    const post = ch.postMessage.bind(ch);
    ch.postMessage = (d) => (sent.push(d), post(d));
    return ch;
  };
  const w = setupWorld(legacy(), { hub: spy });
  const { v: a } = await newVault(w);
  const b = w.make();
  await b.init();
  await b.unlock("048213");
  a.storage.setItem("lifeVoiceLang", JSON.stringify("es"));
  await a.flush();
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(b.storage.getItem("lifeVoiceLang"), JSON.stringify("es"), "B picks up A's change");
  a.lock();
  assert.equal(b.status, "locked", "Lock now in A locks B");
  await b.unlock("048213");
  const c = w.make();
  await c.init();
  assert.equal(c.status, "locked", "a tab can stay locked while another unlocks");
  await b.erase();
  assert.equal(a.status, "none");
  assert.equal(c.status, "none");
  assert.equal(w.backend.raw().header, null);
  for (const k of [VAULT_MARKER, SCHEMA_KEY, ...PRIVATE_KEYS]) assert.equal(w.local.getItem(k), null);
  const wire = JSON.stringify(sent);
  for (const s of ["048213", "11201", "us-ny", "household", "ct", "iv", "wraps"]) assert.ok(!wire.includes(s), `message carried ${s}`);
  assert.deepEqual([...new Set(sent.map((m) => m.t))].sort(), ["created", "deleted", "lock", "saved"]);
});

test("V07: wrong PINs wait 30 s after 5, 5 min after 10, capped at an hour, never wiped", async () => {
  assert.deepEqual([1, 4, 5, 9, 10, 11, 12, 14, 40].map(delayFor), [0, 0, 30_000, 30_000, 300_000, 600_000, 1_200_000, 3_600_000, 3_600_000]);
  const w = setupWorld();
  const { v } = await newVault(w);
  v.lock();
  for (let i = 1; i <= 4; i++) await assert.rejects(v.unlock("000001"), (e) => e.code === "wrong" && e.fails === i && e.ms === 0);
  await assert.rejects(v.unlock("000001"), (e) => e.code === "wrong" && e.ms === 30_000);
  await assert.rejects(v.unlock("048213"), (e) => e.code === "wait", "even the right PIN waits");
  // The wait survives a reload: it's kept outside the tab, and holds no secret.
  const reloaded = w.make();
  await reloaded.init();
  assert.ok(reloaded.waitMs() > 0);
  assert.deepEqual(Object.keys(JSON.parse(w.local.getItem(ATTEMPTS_KEY))).sort(), ["fails", "until"]);
  w.advance(30_001);
  await reloaded.unlock("048213");
  assert.equal(reloaded.status, "unlocked");
  assert.equal(w.local.getItem(ATTEMPTS_KEY), null);
  assert.ok(w.backend.raw().header, "never deleted after failures");
});

// ------------------------------------------------------------ integrity

test("V10: a changed byte, a swapped vault id or a replayed version fails authentication", async () => {
  const w = setupWorld();
  const { v } = await newVault(w);
  v.storage.setItem("lifeBills", "[]");
  await v.flush();
  const good = w.backend.raw();
  v.lock();
  const flip = (s) => (s[5] === "A" ? "B" : "A") + s.slice(1).replace(/^(.{4})./, "$1" + (s[5] === "A" ? "B" : "A"));
  const cases = [
    ({ payload }) => (payload.ct = flip(payload.ct)),
    ({ payload }) => (payload.seq = payload.seq + 1),
    ({ payload }) => (payload.schema = 0),
    ({ header }) => (header.vaultId = C.newId()),
  ];
  for (const t of cases) {
    w.backend.tamper(({ header, payload }) => (Object.assign(header, structuredClone(good.header)), Object.assign(payload, structuredClone(good.payload))));
    w.backend.tamper(t);
    const x = w.make();
    await x.init();
    await assert.rejects(x.unlock("048213"), (e) => ["damaged", "wrong"].includes(e.code));
    assert.notEqual(x.status, "unlocked");
    assert.throws(() => x.storage.getItem("household"), VaultLocked, "not shown as an empty profile");
  }
  // A tampered PIN wrap reads as a wrong PIN, not as an empty vault.
  w.backend.tamper(({ header, payload }) => (Object.assign(header, structuredClone(good.header)), Object.assign(payload, structuredClone(good.payload)), (header.wraps.pin.ct = flip(header.wraps.pin.ct))));
  const y = w.make();
  await y.init();
  await assert.rejects(y.unlock("048213"), (e) => e.code === "wrong");
});

test("V11: every write uses a fresh nonce and the next version number", async () => {
  const w = setupWorld();
  const { v } = await newVault(w);
  const ivs = new Set([w.backend.raw().payload.iv]);
  let last = w.backend.raw().payload.seq;
  for (let i = 0; i < 40; i++) {
    v.storage.setItem("lifeHidden", JSON.stringify({ [`n${i}`]: true }));
    await v.flush();
    const p = w.backend.raw().payload;
    assert.equal(p.seq, last + 1);
    last = p.seq;
    ivs.add(p.iv);
  }
  assert.equal(ivs.size, 41);
  // Wraps get their own nonces and salts too.
  const h = w.backend.raw().header;
  assert.notEqual(h.wraps.pin.iv, h.wraps.recovery.iv);
  assert.notEqual(h.wraps.pin.salt, h.wraps.recovery.salt);
});

test("two unlocked tabs writing different things both keep their change", async () => {
  const w = setupWorld();
  const { v: a } = await newVault(w);
  const b = w.make();
  await b.init();
  await b.unlock("048213");
  a.storage.setItem("lifeVoiceLang", JSON.stringify("fr"));
  b.storage.setItem("lifeIntroDone", "true");
  await Promise.all([a.flush(), b.flush()]);
  const c = w.make();
  await c.init();
  await c.unlock("048213");
  assert.equal(c.storage.getItem("lifeVoiceLang"), JSON.stringify("fr"));
  assert.equal(c.storage.getItem("lifeIntroDone"), "true");
});

test("V13: a tab from an older schema can't write after the barrier moves, and old plain writes are swept", async () => {
  const w = setupWorld();
  const { v } = await newVault(w);
  w.local.setItem(SCHEMA_KEY, String(SCHEMA + 1));
  assert.throws(() => v.storage.setItem("household", "{}"), (e) => e.code === "outdated");
  w.local.setItem(SCHEMA_KEY, String(SCHEMA));
  // A tab still running the pre-lock code writes a plain copy.
  w.local.setItem("lifeBills", JSON.stringify([{ id: "water-2026-10", kind: "water", month: "2026-10", amount: 40 }]));
  assert.equal(v.sweepStray(), 1);
  assert.equal(w.local.getItem("lifeBills"), null);
  assert.match(v.storage.getItem("lifeBills"), /water-2026-10/, "unlocked: folded into the vault");
  v.lock();
  w.local.setItem("household", "{}");
  let stray = 0;
  v.on("stray", () => stray++);
  v.sweepStray();
  assert.equal(w.local.getItem("household"), null, "locked: removed, and reported");
  assert.equal(stray, 1);
});

// ------------------------------------------------------------ PIN change and recovery

test("V14: change PIN re-wraps the key in one header write; an interruption keeps the old PIN", async () => {
  const w = setupWorld();
  const { v } = await newVault(w);
  const payload = w.backend.raw().payload;
  await assert.rejects(v.changePin("999990", "305127", "305127"), (e) => e.code === "wrong");
  w.backend.failNext("casHeader");
  await assert.rejects(v.changePin("048213", "305127", "305127"));
  v.lock();
  const x = w.make();
  await x.init();
  await x.unlock("048213");
  assert.equal(x.storage.getItem("household"), PROFILE, "old PIN still works, nothing lost");
  await x.changePin("048213", "305127", "305127");
  assert.deepEqual(w.backend.raw().payload, payload, "the household wasn't rewritten");
  x.lock();
  await assert.rejects(x.unlock("048213"), (e) => e.code === "wrong");
  await x.unlock("305127");
  assert.equal(x.storage.getItem("household"), PROFILE);
});

test("V15: Forgot PIN needs the recovery key (then a new PIN), or an explicit erase", async () => {
  const w = setupWorld();
  const { v, recoveryKey } = await newVault(w);
  v.lock();
  await assert.rejects(v.recover(C.newRecoveryKey(), "550912", "550912"), (e) => e.code === "recovery-wrong");
  await assert.rejects(v.recover("1234", "550912", "550912"), (e) => e.code === "recovery-format");
  await v.recover(recoveryKey.toLowerCase(), "550912", "550912");
  assert.equal(v.status, "unlocked");
  assert.equal(v.storage.getItem("household"), PROFILE);
  v.lock();
  await v.unlock("550912");
  // A new recovery key replaces the old one.
  const { recoveryKey: k2 } = await v.newRecovery("550912");
  v.lock();
  await assert.rejects(v.recover(recoveryKey, "660913", "660913"), (e) => e.code === "recovery-wrong");
  await v.recover(k2, "660913", "660913");
  // The code has no reset path that uses an IP address or the installation id.
  const src = ["vault-core.js", "vault-crypto.js", "vault-idb.js", "vault-ui.js", "life-gate.js"].map((f) => readFileSync(new URL(`../public/${f}`, import.meta.url), "utf8")).join("\n");
  assert.ok(!/ipAddress|x-forwarded-for|remoteAddress|req\.ip\b|\bfetch\(/i.test(src));
  assert.ok(!/installation[^\n]*(unwrap|decrypt|kek)/i.test(src));
});

// ------------------------------------------------------------ identity, loss, sharing

test("V16/V17: no network identity. Two installs never share a vault; the vault needs no network", async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = () => {
    throw new Error("the vault must not use the network");
  };
  try {
    const a = setupWorld();
    const b = setupWorld();
    const { v: va } = await newVault(a);
    const { v: vb } = await newVault(b);
    assert.notEqual(a.local.getItem(VAULT_MARKER), b.local.getItem(VAULT_MARKER));
    assert.notEqual(a.local.getItem("installId"), b.local.getItem("installId"));
    // One device's vault can't be opened with the other's data key path.
    b.backend.tamper(({ header }) => (header.wraps = structuredClone(a.backend.raw().header.wraps)));
    vb.lock();
    const x = b.make();
    await x.init();
    await assert.rejects(x.unlock("048213"));
    va.lock();
    await va.unlock("048213");
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("V18: browser data cleared → an honest 'missing' state, restorable only from a backup", async () => {
  const w = setupWorld();
  const { v, recoveryKey } = await newVault(w);
  const backup = await v.exportBackup();
  v.lock();
  await w.backend.clear(); // the site's IndexedDB was cleared, the marker survived
  const x = w.make();
  assert.equal(await x.init(), "missing");
  await assert.rejects(x.unlock("048213"));
  const r = await readBackup(backup, recoveryKey);
  assert.equal(r.summary.bills, 1);
  w.local.removeItem(VAULT_MARKER);
  const y = w.make();
  await y.init();
  await y.setup({ pin: "771204", confirm: "771204", seed: r.data });
  assert.equal(y.storage.getItem("lifeBills"), BILLS);
});

test("V20: a share link that existed before the lock stays inside the vault and is still reported", async () => {
  const w = setupWorld();
  const { v } = await newVault(w);
  assert.equal(S.loadShare(v.storage).id, "a".repeat(22), "the share is still known, so it can be revoked");
  assert.equal(w.local.getItem("lifeShare"), null, "its key is no longer in plain storage");
  const ui = readFileSync(new URL("../public/vault-ui.js", import.meta.url), "utf8");
  assert.match(ui, /doesn't stop that link/);
  assert.match(ui, /doesn't delete the shared copy/);
});

test("V21: there are no view-only links yet, so new share links are switched off once the lock is on", async () => {
  // A share link is one capability that can read and change (api/household.js
  // checks the edit token on every write: test AT15 in life-r3.test.mjs). With
  // no server-enforced view-only role, new private shares stay off for locked
  // households instead of offering a permission switch that wouldn't hold.
  assert.equal(S.newSharesAllowed(memStorage()), true, "unchanged for households without the lock");
  assert.equal(S.newSharesAllowed(memStorage({ [VAULT_MARKER]: "x" })), false);
  const r3 = readFileSync(new URL("../public/life-r3-ui.js", import.meta.url), "utf8");
  assert.match(r3, /S\.newSharesAllowed\(\)/);
});

test("V22: encrypted backup needs the recovery key, authenticates first, and restores the same records", async () => {
  const w = setupWorld();
  const { v, recoveryKey } = await newVault(w);
  const file = await v.exportBackup();
  for (const s of ["048213", "11201", "143.27", "us-ny"]) assert.ok(!file.includes(s), s);
  await assert.rejects(readBackup(file, C.newRecoveryKey()), (e) => e.code === "recovery-wrong");
  await assert.rejects(readBackup("{}", recoveryKey), (e) => e.code === "backup-format");
  await assert.rejects(readBackup("x".repeat(2_000_001), recoveryKey), (e) => e.code === "backup-size");
  const b = JSON.parse(file);
  b.payload.ct = b.payload.ct.slice(0, -2) + (b.payload.ct.endsWith("AA") ? "BB" : "AA");
  await assert.rejects(readBackup(JSON.stringify(b), recoveryKey), (e) => e.code === "backup-damaged");
  const r = await readBackup(file, recoveryKey);
  assert.deepEqual(r.summary, { answers: 2, family: 2, dates: 1, bills: 1, history: 0, steps: 0, watched: 0, shared: true });
  // Merge by stable id: no duplicates, what's here wins.
  v.storage.setItem("lifeBills", JSON.stringify([{ id: "electric-2026-09", kind: "electric", month: "2026-09", amount: 150 }, { id: "gas-2026-09", kind: "gas", month: "2026-09", amount: 60 }]));
  await v.importBackup(r.data, "merge");
  assert.deepEqual(JSON.parse(v.storage.getItem("lifeBills")).map((x) => [x.id, x.amount]), [["electric-2026-09", 150], ["gas-2026-09", 60]]);
  await v.importBackup(r.data, "replace");
  assert.equal(v.storage.getItem("lifeBills"), BILLS);
});

test("mergeData keeps answers already here and adds missing ones", () => {
  const cur = { household: JSON.stringify({ version: 2, fields: { region: { value: "us-ca" } } }) };
  const inc = { household: JSON.stringify({ version: 5, fields: { region: { value: "us-ny" }, home: { value: "rent" } } }), lifeWatch: '["fuel"]' };
  const out = mergeData(cur, inc);
  const h = JSON.parse(out.household);
  assert.equal(h.fields.region.value, "us-ca");
  assert.equal(h.fields.home.value, "rent");
  assert.equal(h.version, 6);
  assert.equal(out.lifeWatch, '["fuel"]');
  assert.equal(summarize(out).answers, 2);
});

test("V24: no WebCrypto or no IndexedDB → 'unsupported' (or 'unavailable' if a vault exists), never a pretend lock", async () => {
  const v = createVault({ backend: memoryBackend(), local: memStorage(), session: memStorage(), crypto: false });
  assert.equal(await v.init(), "unsupported");
  await assert.rejects(v.setup({ pin: "048213", confirm: "048213" }), (e) => e instanceof VaultError);
  const broken = { read: async () => { throw new Error("InvalidStateError"); } };
  const v2 = createVault({ backend: broken, local: memStorage({ [VAULT_MARKER]: "x" }), session: memStorage(), crypto: true });
  assert.equal(await v2.init(), "unavailable");
  assert.equal(C.cryptoAvailable({ crypto: globalThis.crypto, isSecureContext: false }), false, "http pages get no lock");
});

test("the household code reads and writes only through privateStorage", () => {
  for (const f of ["life.js", "family-ui.js", "life-r3-ui.js", "health-ui.js"]) {
    const src = readFileSync(new URL(`../public/${f}`, import.meta.url), "utf8");
    for (const k of PRIVATE_KEYS) assert.ok(!new RegExp(`localStorage\\.(get|set|remove)Item\\(["']${k}["']`).test(src), `${f} touches ${k} directly`);
    assert.ok(!/localStorage\.(get|set)Item\(k/.test(src), `${f} still has a localStorage store`);
  }
  for (const f of ["life-lib.js", "family-lib.js", "life-share.js"]) {
    const src = readFileSync(new URL(`../public/${f}`, import.meta.url), "utf8");
    assert.ok(!/storage = globalThis\.localStorage/.test(src), `${f} defaults to plain localStorage`);
  }
  // Nothing in public/ writes a private key to sessionStorage either.
  for (const f of readdirSync(new URL("../public/", import.meta.url)).filter((x) => x.endsWith(".js"))) {
    const src = readFileSync(new URL(`../public/${f}`, import.meta.url), "utf8");
    assert.ok(!/sessionStorage\.setItem/.test(src), f);
  }
});

test("life.html's Content-Security-Policy allows exactly its own inline scripts and loads the lock first", async () => {
  const { createHash } = await import("node:crypto");
  const html = readFileSync(new URL("../public/life.html", import.meta.url), "utf8");
  const vercel = JSON.parse(readFileSync(new URL("../vercel.json", import.meta.url), "utf8"));
  const csp = vercel.headers.find((h) => h.source === "/life.html").headers.find((h) => h.key === "Content-Security-Policy").value;
  const inline = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => `'sha256-${createHash("sha256").update(m[1]).digest("base64")}'`);
  assert.ok(inline.length >= 1);
  for (const h of inline) assert.ok(csp.includes(h), `CSP is missing ${h}: update vercel.json`);
  assert.match(csp, /object-src 'none'/);
  assert.match(csp, /connect-src 'self'/);
  assert.match(html, /<script src="life-gate\.js" type="module">/);
  assert.ok(!/<script src="life\.js"/.test(html), "life.js must load only after the lock opens");
});
