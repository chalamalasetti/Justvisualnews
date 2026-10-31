// Private vault: the lock controller and household repository. Holds the
// decrypted household only in memory while unlocked, encrypts every change
// into the storage backend (IndexedDB in browsers, vault-idb.js), and keeps
// tabs in step with BroadcastChannel messages that never carry a PIN, a key or
// any household detail. Works in Node with the memory backend for tests.
//
// Status: unsupported · none · locked · unlocked · missing · outdated · damaged · unavailable

import * as C from "./vault-crypto.js";
import { PRIVATE_KEYS, VAULT_MARKER, SCHEMA_KEY, VaultLocked, bindVault } from "./private-storage.js";

export { VaultLocked, PRIVATE_KEYS };
export const SCHEMA = 1;
export const ATTEMPTS_KEY = "vaultAttempts"; // localStorage: failed-try count and wait, nothing personal
export const TIMEOUT_KEY = "vaultTimeout"; // localStorage: auto-lock minutes
export const INSTALL_KEY = "installId"; // localStorage: random browser-installation id (bookkeeping only)
export const TIMEOUTS = [1, 5, 15];
export const DEFAULT_TIMEOUT = 5;
export const BACKUP_KIND = "justvisualnews-private-backup";
export const MAX_BACKUP = 2_000_000;
const MAX_VALUE = 512_000;

export class VaultError extends Error {
  constructor(code, message = code, extra = {}) {
    super(message);
    this.name = "VaultError";
    this.code = code;
    Object.assign(this, extra);
  }
}

// After 5 wrong PINs wait 30 s, after 10 wait 5 min, then doubling up to an hour.
// This slows casual guessing in this browser only. It is no defence against
// someone with a copy of the encrypted data, and the vault is never wiped.
export function delayFor(fails) {
  if (fails < 5) return 0;
  if (fails < 10) return 30_000;
  return Math.min(3_600_000, 300_000 * 2 ** (fails - 10));
}

export const timeoutMinutes = (local = globalThis.localStorage) => {
  const n = Number(safeGet(local, TIMEOUT_KEY));
  return TIMEOUTS.includes(n) ? n : DEFAULT_TIMEOUT;
};

function safeGet(store, k) {
  try {
    return store?.getItem(k) ?? null;
  } catch {
    return null;
  }
}
function safeRemove(store, k) {
  try {
    store?.removeItem(k);
  } catch {}
}

// ------------------------------------------------------------ merging (backups)

const parse = (s) => {
  try {
    return JSON.parse(s);
  } catch {
    return undefined;
  }
};
// Merge a restored backup into what's here. Records are matched by their
// stable id (dates, bills); answers and saved steps already here win.
export function mergeData(cur, inc) {
  const out = { ...cur };
  for (const k of PRIVATE_KEYS) {
    if (inc[k] == null) continue;
    if (cur[k] == null) {
      out[k] = inc[k];
      continue;
    }
    const a = parse(cur[k]);
    const b = parse(inc[k]);
    if (Array.isArray(a) && Array.isArray(b)) {
      const idOf = (x) => (x && typeof x === "object" && "id" in x ? `id:${x.id}` : `json:${JSON.stringify(x)}`);
      const seen = new Set(a.map(idOf));
      out[k] = JSON.stringify([...a, ...b.filter((x) => !seen.has(idOf(x)))]);
    } else if (a && b && typeof a === "object" && typeof b === "object" && !Array.isArray(a) && !Array.isArray(b)) {
      if (a.fields && b.fields) out[k] = JSON.stringify({ ...a, version: Math.max(a.version ?? 0, b.version ?? 0) + 1, fields: { ...b.fields, ...a.fields } });
      else out[k] = JSON.stringify({ ...b, ...a });
    }
  }
  return out;
}

// What a backup holds, for the preview after it has been decrypted.
export function summarize(data) {
  const j = (k) => parse(data[k] ?? "null");
  const len = (v) => (Array.isArray(v) ? v.length : v && typeof v === "object" ? Object.keys(v).length : 0);
  return {
    answers: len(j("household")?.fields),
    family: len(j("familyWatch")?.fields),
    dates: len(j("lifeDates")),
    bills: len(j("lifeBills")),
    history: len(j("lifeHistory")),
    steps: len(j("lifeActions")),
    watched: len(j("lifeWatch")),
    shared: !!j("lifeShare"),
  };
}

function cleanData(obj) {
  const out = {};
  for (const k of PRIVATE_KEYS) if (typeof obj?.[k] === "string" && obj[k].length <= MAX_VALUE) out[k] = obj[k];
  return out;
}

// Decrypt a backup file with its recovery key. Nothing in it is parsed as
// household data until it has passed authentication.
export async function readBackup(text, code) {
  if (typeof text !== "string" || text.length > MAX_BACKUP) throw new VaultError("backup-size", "That file is too big to be a backup from here.");
  const b = parse(text);
  const ok =
    b && b.kind === BACKUP_KIND && b.format === C.FORMAT && typeof b.vaultId === "string" && /^[A-Za-z0-9_-]{22}$/.test(b.vaultId) &&
    b.recovery?.kind === "recovery" && typeof b.recovery.salt === "string" && typeof b.recovery.iv === "string" && typeof b.recovery.ct === "string" &&
    b.payload && Number.isInteger(b.payload.seq) && Number.isInteger(b.payload.schema) && typeof b.payload.iv === "string" && typeof b.payload.ct === "string";
  if (!ok) throw new VaultError("backup-format", "That isn't a Just Visual News private backup file.");
  if (b.payload.schema > SCHEMA) throw new VaultError("outdated", "This backup is from a newer version of the site. Reload the page and try again.");
  const bytes = C.parseRecoveryKey(code);
  if (!bytes) throw new VaultError("recovery-format", "A recovery key has 32 letters and digits, in eight groups of four.");
  let raw;
  try {
    raw = await C.unwrapWithRecovery(b.recovery, bytes, b.vaultId);
  } catch (e) {
    throw e instanceof C.AuthError ? new VaultError("recovery-wrong", "That recovery key doesn't open this backup.") : e;
  } finally {
    bytes.fill(0);
  }
  const dek = await C.importDataKey(raw);
  raw.fill(0);
  let data;
  try {
    data = await C.decryptPayload(dek, b.payload, { vaultId: b.vaultId, purpose: "backup" });
  } catch {
    throw new VaultError("backup-damaged", "This backup was changed or damaged, so it can't be trusted. Nothing was restored.");
  }
  const clean = cleanData(data);
  return { data: clean, created: typeof b.created === "string" ? b.created : null, summary: summarize(clean) };
}

// ------------------------------------------------------------ the vault

export function createVault({ backend, local = globalThis.localStorage, session = globalThis.sessionStorage, channel = null, now = () => Date.now(), kdf = C.KDF_DEFAULT, crypto = C.cryptoAvailable() } = {}) {
  let status = "unsupported";
  let header = null;
  let dek = null; // CryptoKey, non-extractable, memory only
  let map = null; // decrypted household, memory only
  let seq = 0;
  let dirty = new Set();
  const inflight = new Set(); // keys being written right now
  let timer = null;
  let writing = Promise.resolve();
  const listeners = new Map();
  const emit = (type, detail = {}) => (listeners.get(type) ?? []).forEach((fn) => fn(detail));
  const post = (msg) => {
    try {
      channel?.postMessage(msg);
    } catch {}
  };

  // ---------------------------------------------------------- attempts
  const attempts = () => {
    const a = parse(safeGet(local, ATTEMPTS_KEY) ?? "null");
    return { fails: Number.isInteger(a?.fails) ? a.fails : 0, until: Number(a?.until) || 0 };
  };
  const waitMs = () => Math.max(0, attempts().until - now());
  const recordFail = () => {
    const fails = attempts().fails + 1;
    const a = { fails, until: now() + delayFor(fails) };
    try {
      local.setItem(ATTEMPTS_KEY, JSON.stringify(a));
    } catch {}
    return a;
  };
  const resetFails = () => safeRemove(local, ATTEMPTS_KEY);

  // ---------------------------------------------------------- plaintext left behind
  const legacy = () => {
    const out = {};
    for (const k of PRIVATE_KEYS) {
      const v = safeGet(local, k);
      if (v != null) out[k] = v;
    }
    return out;
  };
  // Every private key still in plain browser storage. Must be empty before we say "protected".
  const audit = () => PRIVATE_KEYS.filter((k) => safeGet(local, k) != null || safeGet(session, k) != null);
  const removeLegacy = () => PRIVATE_KEYS.forEach((k) => (safeRemove(local, k), safeRemove(session, k)));

  // An older open tab (from before the lock existed) may still write plain
  // copies. Unlocked: fold them in and remove them. Locked: remove them and say so.
  function sweepStray() {
    if (!safeGet(local, VAULT_MARKER)) return 0;
    const found = legacy();
    const keys = Object.keys(found);
    if (!keys.length) return 0;
    if (status === "unlocked") {
      for (const k of keys) {
        if (map.get(k) !== found[k]) {
          map.set(k, found[k]);
          dirty.add(k);
        }
      }
      schedule();
    } else emit("stray", { count: keys.length });
    removeLegacy();
    return keys.length;
  }

  // ---------------------------------------------------------- lifecycle
  async function init() {
    if (!crypto || !backend) {
      status = safeGet(local, VAULT_MARKER) ? "unavailable" : "unsupported";
      return status;
    }
    let rec;
    try {
      rec = await backend.read();
    } catch {
      status = safeGet(local, VAULT_MARKER) ? "unavailable" : "unsupported";
      return status;
    }
    header = rec.header;
    const marked = safeGet(local, VAULT_MARKER);
    if (!header) {
      status = marked ? "missing" : "none";
      return status;
    }
    if (header.format > C.FORMAT || header.schema > SCHEMA) {
      status = "outdated";
      return status;
    }
    if (header.state === "staging") {
      if (!marked) {
        // Set-up stopped before the switch: the plain copy is still the real one.
        await backend.clear().catch(() => {});
        header = null;
        status = "none";
        return status;
      }
      // Stopped after the encrypted copy was verified and switched on: finish the clean-up.
      removeLegacy();
      if (!audit().length) await finishStaging();
    }
    if (!marked) {
      try {
        local.setItem(VAULT_MARKER, header.vaultId);
      } catch {}
    }
    status = header.state === "active" ? "locked" : "unfinished";
    sweepStray();
    return status;
  }

  async function finishStaging() {
    const next = { ...header, state: "active", hseq: header.hseq + 1, updatedAt: new Date(now()).toISOString() };
    if (await backend.casHeader(header.hseq, next)) header = next;
  }

  function need() {
    if (status !== "unlocked") throw new VaultLocked();
  }
  function barrier() {
    const s = Number(safeGet(local, SCHEMA_KEY) ?? SCHEMA);
    if (s > SCHEMA) {
      emit("outdated");
      throw new VaultError("outdated", "This tab is out of date. Reload it to keep making changes.");
    }
  }

  const storage = {
    getItem(k) {
      need();
      return map.has(k) ? map.get(k) : null;
    },
    setItem(k, v) {
      need();
      barrier();
      map.set(k, String(v));
      dirty.add(k);
      schedule();
    },
    removeItem(k) {
      need();
      barrier();
      if (!map.has(k)) return;
      map.delete(k);
      dirty.add(k);
      schedule();
    },
  };

  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(() => flush().catch(() => {}), 250);
  }

  // Encrypt and store the whole household as the next numbered version. If
  // another tab wrote first, take its changes for keys we didn't touch.
  function flush() {
    clearTimeout(timer);
    if (status !== "unlocked" || !dirty.size) return writing.then(() => {}, () => {});
    const key = dek;
    const m = map;
    const vaultId = header.vaultId;
    const mine = new Set(dirty);
    dirty = new Set();
    for (const k of mine) inflight.add(k);
    const job = async () => {
      for (let tries = 0; tries < 6; tries++) {
        const rec = await backend.read();
        if (!rec.header || rec.header.vaultId !== vaultId) throw new VaultError("gone", "The locked household was deleted in another tab.");
        if (rec.payload.seq !== seq) {
          const remote = await C.decryptPayload(key, rec.payload, { vaultId });
          for (const k of new Set([...m.keys(), ...Object.keys(remote)])) {
            if (mine.has(k) || dirty.has(k)) continue;
            if (k in remote) m.set(k, remote[k]);
            else m.delete(k);
          }
          seq = rec.payload.seq;
          emit("changed", { remote: true });
        }
        const next = await C.encryptPayload(key, Object.fromEntries(m), { vaultId, schema: SCHEMA, seq: seq + 1 });
        next.at = new Date(now()).toISOString();
        if (await backend.casPayload(seq, next)) {
          seq = next.seq;
          post({ t: "saved", seq });
          emit("saved", { seq });
          return;
        }
      }
      throw new VaultError("conflict", "Another tab kept changing your household at the same moment.");
    };
    const done = () => mine.forEach((k) => inflight.delete(k));
    writing = writing.then(job, job).then(done, (error) => {
      done();
      // The last good encrypted version stays as it was. Try again on the next change.
      if (status === "unlocked") for (const k of mine) dirty.add(k);
      emit("save-failed", { error });
      throw error;
    });
    return writing;
  }

  async function openWith(raw, hdr) {
    const key = await C.importDataKey(raw);
    raw.fill(0);
    const rec = await backend.read();
    let data;
    try {
      data = await C.decryptPayload(key, rec.payload, { vaultId: hdr.vaultId });
    } catch {
      status = "damaged";
      emit("damaged");
      throw new VaultError("damaged", "Your locked household failed its integrity check, so it isn't shown. It may have been changed or damaged.");
    }
    dek = key;
    header = rec.header;
    map = new Map(Object.entries(cleanData(data)));
    seq = rec.payload.seq;
    dirty = new Set();
    status = "unlocked";
    bindVault(storage);
    sweepStray();
    emit("unlocked");
  }

  async function freshHeader() {
    const rec = await backend.read();
    if (!rec.header) {
      status = "missing";
      throw new VaultError("missing", "The locked household isn't in this browser any more.");
    }
    header = rec.header;
    return rec.header;
  }

  function guard() {
    const ms = waitMs();
    if (ms > 0) throw new VaultError("wait", "Too many wrong PINs. Wait a moment.", { ms });
  }

  async function unlock(pin) {
    if (status !== "locked" && status !== "unfinished") throw new VaultError("state", "Nothing to unlock.");
    if (typeof pin !== "string" || !/^[0-9]{6}$/.test(pin)) throw new VaultError("format", "Enter your six-digit PIN.");
    guard();
    const hdr = await freshHeader();
    let raw;
    try {
      raw = await C.unwrapWithPin(hdr.wraps.pin, pin, hdr.vaultId);
    } catch (e) {
      if (!(e instanceof C.AuthError)) throw e;
      const a = recordFail();
      throw new VaultError("wrong", "That PIN isn't right.", { fails: a.fails, ms: Math.max(0, a.until - now()) });
    }
    resetFails();
    await openWith(raw, hdr);
  }

  // Forgot PIN: the recovery key opens the vault and a new PIN replaces the old one.
  async function recover(code, pin, confirm) {
    const c = C.checkPinPair(pin, confirm);
    if (!c.ok) throw new VaultError(c.reason, c.message);
    const bytes = C.parseRecoveryKey(code);
    if (!bytes) throw new VaultError("recovery-format", "A recovery key has 32 letters and digits, in eight groups of four.");
    const hdr = await freshHeader();
    let raw;
    try {
      raw = await C.unwrapWithRecovery(hdr.wraps.recovery, bytes, hdr.vaultId);
    } catch (e) {
      throw e instanceof C.AuthError ? new VaultError("recovery-wrong", "That recovery key doesn't open the household in this browser.") : e;
    } finally {
      bytes.fill(0);
    }
    const pinWrap = await C.wrapWithPin(raw, pin, hdr.vaultId, kdf);
    const next = { ...hdr, wraps: { ...hdr.wraps, pin: pinWrap }, hseq: hdr.hseq + 1, updatedAt: new Date(now()).toISOString() };
    if (!(await backend.casHeader(hdr.hseq, next))) {
      raw.fill(0);
      throw new VaultError("conflict", "Another tab changed the lock at the same moment. Try again.");
    }
    resetFails();
    post({ t: "header" });
    await openWith(raw, next);
  }

  // ---------------------------------------------------------- set up / migrate
  async function setup({ pin, confirm, seed = null } = {}) {
    if (status !== "none") throw new VaultError("state", status === "unsupported" ? "Private lock isn't available in this browser." : "A private lock is already set up here.");
    const c = C.checkPinPair(pin, confirm);
    if (!c.ok) throw new VaultError(c.reason, c.message);
    const source = { ...legacy(), ...(seed ? cleanData(seed) : {}) };
    const vaultId = C.newId();
    let install = safeGet(local, INSTALL_KEY);
    if (!install) {
      install = C.newId();
      try {
        local.setItem(INSTALL_KEY, install);
      } catch {}
    }
    const { raw, key } = await C.newDataKey();
    const recoveryKey = C.newRecoveryKey();
    let wraps;
    try {
      const rb = C.parseRecoveryKey(recoveryKey);
      wraps = { pin: await C.wrapWithPin(raw, pin, vaultId, kdf), recovery: await C.wrapWithRecovery(raw, rb, vaultId) };
      rb.fill(0);
    } finally {
      raw.fill(0);
    }
    const at = new Date(now()).toISOString();
    let hdr = { format: C.FORMAT, schema: SCHEMA, vaultId, installation: install, createdAt: at, updatedAt: at, state: "staging", hseq: 1, recoveryConfirmed: false, wraps };
    const payload = await C.encryptPayload(key, source, { vaultId, schema: SCHEMA, seq: 1 });
    payload.at = at;
    const undo = async (code, message) => {
      await backend.clear().catch(() => {});
      throw new VaultError(code, message);
    };
    try {
      if (!(await backend.create(hdr, payload))) throw new VaultError("exists", "A private lock is already set up here.");
    } catch (e) {
      if (e instanceof VaultError) throw e;
      return undo("save-failed", "This browser wouldn't save the locked copy (it may be out of space or in private mode). Nothing changed: your details are still unlocked on this device.");
    }
    // Decrypt what was written and check every record before switching over.
    try {
      const back = await C.decryptPayload(key, (await backend.read()).payload, { vaultId });
      const same = Object.keys(source).length === Object.keys(back).length && Object.entries(source).every(([k, v]) => back[k] === v);
      if (!same) return undo("verify", "The locked copy didn't match. Nothing changed: your details are still unlocked on this device.");
    } catch (e) {
      if (e instanceof VaultError) throw e;
      return undo("verify", "The locked copy couldn't be checked. Nothing changed: your details are still unlocked on this device.");
    }
    try {
      local.setItem(SCHEMA_KEY, String(SCHEMA));
      local.setItem(VAULT_MARKER, vaultId);
    } catch {
      safeRemove(local, VAULT_MARKER);
      return undo("save-failed", "This browser wouldn't switch to the locked copy. Nothing changed: your details are still unlocked on this device.");
    }
    removeLegacy();
    const left = audit();
    header = hdr;
    dek = key;
    map = new Map(Object.entries(source));
    seq = 1;
    dirty = new Set();
    status = "unlocked";
    bindVault(storage);
    if (left.length) {
      emit("unfinished", { left: left.length });
      throw new VaultError("unfinished", "Your details are locked, but this browser kept a plain copy we couldn't remove. Reload the page to finish.");
    }
    await finishStaging();
    hdr = header;
    post({ t: "created" });
    emit("unlocked");
    return { recoveryKey };
  }

  // ---------------------------------------------------------- while unlocked
  function lock(reason = "user") {
    if (status !== "unlocked") return Promise.resolve();
    const pending = dirty.size ? flush() : writing;
    clearTimeout(timer);
    status = "locked";
    dek = null;
    map = null;
    dirty = new Set();
    const saved = pending.catch(() => {});
    if (reason !== "remote") post({ t: "lock" });
    emit("locked", { reason, saved });
    return saved;
  }

  async function verifyPin(pin) {
    guard();
    const hdr = await freshHeader();
    try {
      return { hdr, raw: await C.unwrapWithPin(hdr.wraps.pin, pin, hdr.vaultId) };
    } catch (e) {
      if (!(e instanceof C.AuthError)) throw e;
      const a = recordFail();
      throw new VaultError("wrong", "Your current PIN isn't right.", { fails: a.fails, ms: Math.max(0, a.until - now()) });
    }
  }

  // Re-wrap the data key under the new PIN in one atomic header write. The
  // household itself isn't rewritten, so an interruption leaves the old PIN or
  // the new one working, never neither.
  async function changePin(current, pin, confirm) {
    need();
    const c = C.checkPinPair(pin, confirm);
    if (!c.ok) throw new VaultError(c.reason, c.message);
    if (current === pin) throw new VaultError("same", "Pick a PIN that's different from the current one.");
    const { hdr, raw } = await verifyPin(current);
    let pinWrap;
    try {
      pinWrap = await C.wrapWithPin(raw, pin, hdr.vaultId, kdf);
    } finally {
      raw.fill(0);
    }
    const next = { ...hdr, wraps: { ...hdr.wraps, pin: pinWrap }, hseq: hdr.hseq + 1, updatedAt: new Date(now()).toISOString() };
    if (!(await backend.casHeader(hdr.hseq, next))) throw new VaultError("conflict", "Another tab changed the lock at the same moment. Try again.");
    header = next;
    resetFails();
    post({ t: "header" });
  }

  async function newRecovery(current) {
    need();
    const { hdr, raw } = await verifyPin(current);
    const recoveryKey = C.newRecoveryKey();
    let wrap;
    try {
      const rb = C.parseRecoveryKey(recoveryKey);
      wrap = await C.wrapWithRecovery(raw, rb, hdr.vaultId);
      rb.fill(0);
    } finally {
      raw.fill(0);
    }
    const next = { ...hdr, wraps: { ...hdr.wraps, recovery: wrap }, recoveryConfirmed: false, hseq: hdr.hseq + 1, updatedAt: new Date(now()).toISOString() };
    if (!(await backend.casHeader(hdr.hseq, next))) throw new VaultError("conflict", "Another tab changed the lock at the same moment. Try again.");
    header = next;
    resetFails();
    post({ t: "header" });
    return { recoveryKey };
  }

  async function confirmRecovery() {
    const hdr = await freshHeader();
    const next = { ...hdr, recoveryConfirmed: true, hseq: hdr.hseq + 1 };
    if (await backend.casHeader(hdr.hseq, next)) header = next;
  }

  // An encrypted backup that opens with the recovery key, never the PIN alone.
  async function exportBackup() {
    need();
    await flush();
    need();
    const payload = await C.encryptPayload(dek, Object.fromEntries(map), { vaultId: header.vaultId, schema: SCHEMA, seq: 0, purpose: "backup" });
    return JSON.stringify({ kind: BACKUP_KIND, format: C.FORMAT, vaultId: header.vaultId, created: new Date(now()).toISOString(), recovery: header.wraps.recovery, payload });
  }

  async function importBackup(data, mode = "merge") {
    need();
    const inc = cleanData(data);
    const cur = Object.fromEntries(map);
    const next = mode === "replace" ? inc : mergeData(cur, inc);
    for (const k of PRIVATE_KEYS) {
      if (next[k] != null && next[k] !== cur[k]) storage.setItem(k, next[k]);
      else if (next[k] == null && cur[k] != null) storage.removeItem(k);
    }
    await flush();
    emit("changed", { remote: false });
  }

  // Delete Everything: the encrypted vault, its keys and any plain leftovers,
  // in every open tab. It doesn't touch a shared copy on the server.
  async function erase() {
    clearTimeout(timer);
    status = "none";
    dek = null;
    map = null;
    dirty = new Set();
    header = null;
    bindVault(null);
    let error = null;
    try {
      await backend?.clear();
    } catch (e) {
      error = e;
    }
    removeLegacy();
    for (const k of [VAULT_MARKER, SCHEMA_KEY, ATTEMPTS_KEY]) safeRemove(local, k);
    post({ t: "deleted" });
    emit("deleted");
    if (error) throw new VaultError("erase-failed", "Some of the locked data couldn't be removed. Clear this site's data in your browser settings to finish.");
  }

  // Another tab after a change, a lock or a delete.
  async function refresh() {
    if (status !== "unlocked") return;
    const key = dek;
    const m = map;
    const rec = await backend.read();
    if (!rec.payload || rec.payload.seq <= seq || status !== "unlocked") return;
    const remote = await C.decryptPayload(key, rec.payload, { vaultId: header.vaultId });
    for (const k of new Set([...m.keys(), ...Object.keys(remote)])) {
      if (dirty.has(k) || inflight.has(k)) continue;
      if (k in remote) m.set(k, remote[k]);
      else m.delete(k);
    }
    seq = rec.payload.seq;
    emit("changed", { remote: true });
  }
  function onMessage(msg) {
    if (!msg || typeof msg !== "object") return;
    if (msg.t === "lock") lock("remote");
    else if (msg.t === "deleted") {
      const was = status;
      status = "none";
      dek = null;
      map = null;
      header = null;
      bindVault(null);
      emit("deleted", { remote: true, was });
    } else if (msg.t === "saved") refresh().catch(() => {});
    else if (msg.t === "created") emit("created");
  }
  if (channel) channel.onmessage = (e) => onMessage(e.data);

  return {
    init,
    setup,
    unlock,
    recover,
    lock,
    flush,
    changePin,
    newRecovery,
    confirmRecovery,
    exportBackup,
    importBackup,
    erase,
    sweepStray,
    audit,
    storage,
    waitMs,
    attempts,
    on(type, fn) {
      listeners.set(type, [...(listeners.get(type) ?? []), fn]);
      return () => listeners.set(type, (listeners.get(type) ?? []).filter((f) => f !== fn));
    },
    get status() {
      return status;
    },
    get header() {
      return header && { vaultId: header.vaultId, createdAt: header.createdAt, recoveryConfirmed: header.recoveryConfirmed, kdf: header.wraps.pin.kdf };
    },
    _message: onMessage,
  };
}

// ------------------------------------------------------------ memory backend (tests, and a model of the IDB one)

export function memoryBackend() {
  let header = null;
  let payload = null;
  const fail = {};
  const clone = (x) => (x == null ? null : structuredClone(x));
  const check = (op) => {
    if (fail[op]) {
      const e = fail[op];
      delete fail[op];
      throw e;
    }
  };
  return {
    async read() {
      check("read");
      return { header: clone(header), payload: clone(payload) };
    },
    async create(h, p) {
      check("create");
      if (header) return false;
      header = clone(h);
      payload = clone(p);
      return true;
    },
    async casPayload(expected, p) {
      check("casPayload");
      if ((payload?.seq ?? 0) !== expected) return false;
      payload = clone(p);
      return true;
    },
    async casHeader(expected, h) {
      check("casHeader");
      if (!header || header.hseq !== expected) return false;
      header = clone(h);
      return true;
    },
    async clear() {
      check("clear");
      header = null;
      payload = null;
    },
    failNext(op, error = Object.assign(new Error("QuotaExceededError"), { name: "QuotaExceededError" })) {
      fail[op] = error;
    },
    raw: () => ({ header: clone(header), payload: clone(payload) }),
    tamper(fn) {
      fn({ header, payload });
    },
  };
}
