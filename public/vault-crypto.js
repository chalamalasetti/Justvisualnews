// Private vault, crypto layer. Pure functions over WebCrypto (browsers and
// Node 22), plus Argon2id from the audited @noble/hashes library (vendored in
// vendor/noble-hashes, v2.0.1). Nothing here touches storage or the network.
//
//   data key (DEK)   random 256-bit AES-GCM key that encrypts the household
//   PIN wrap         DEK encrypted with a key derived from the six-digit PIN (Argon2id)
//   recovery wrap    DEK encrypted with a key derived from a random 160-bit recovery key (HKDF)
//   payload          the household, AES-256-GCM, fresh random 96-bit nonce on every write,
//                    vault id, format, schema and write number bound as authenticated data
//
// A six-digit PIN has one million possible values. Argon2id makes each guess
// slow and memory-hungry, but someone holding a copy of the encrypted vault can
// still try them all offline. See docs/private-vault.md.

import { argon2idAsync } from "./vendor/noble-hashes/argon2.js";

export const FORMAT = 1;
// Argon2id, RFC 9106. 19 MiB, 2 passes, 1 lane: the OWASP minimum for Argon2id.
// Stored with every PIN wrap so it can be raised later without breaking old vaults.
export const KDF_DEFAULT = Object.freeze({ alg: "argon2id", version: 0x13, m: 19456, t: 2, p: 1, dkLen: 32 });
const KDF_LIMITS = { m: [8192, 262144], t: [1, 10], p: [1, 4] };

const subtle = () => globalThis.crypto?.subtle;
const enc = new TextEncoder();
const dec = new TextDecoder();

export const b64u = (bytes) => {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};
export const unb64u = (s) => {
  if (typeof s !== "string" || !/^[A-Za-z0-9_-]*$/.test(s)) throw new TypeError("bad base64url");
  return Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (s.length % 4)) % 4)), (c) => c.charCodeAt(0));
};
export const random = (n) => globalThis.crypto.getRandomValues(new Uint8Array(n));
export const newId = () => b64u(random(16));
const wipe = (bytes) => bytes?.fill?.(0);

// ------------------------------------------------------------ capability

// The vault needs a secure page, WebCrypto and IndexedDB. Without them there is
// no lock at all: we never pretend to protect anything.
export function cryptoAvailable(g = globalThis) {
  return !!(g.crypto?.subtle && g.crypto.getRandomValues && (g.isSecureContext ?? true));
}

// ------------------------------------------------------------ PIN rules

const SEQUENCES = "0123456789";
// The PIN is always a string, so "012345"-style leading zeros survive.
export function checkPin(pin) {
  if (typeof pin !== "string") return { ok: false, reason: "type", message: "Enter the PIN as six digits." };
  if (!/^[0-9]{6}$/.test(pin)) return { ok: false, reason: "format", message: "Use exactly six digits, 0 to 9." };
  if (/^(\d)\1{5}$/.test(pin)) return { ok: false, reason: "repeat", message: "Avoid six of the same digit. They're the first ones anyone tries." };
  const rev = [...SEQUENCES].reverse().join("");
  if (SEQUENCES.includes(pin) || rev.includes(pin)) return { ok: false, reason: "sequence", message: "Avoid a straight run like 123456 or 987654. They're among the first guesses." };
  return { ok: true };
}
export function checkPinPair(pin, confirm) {
  const c = checkPin(pin);
  if (!c.ok) return c;
  if (pin !== confirm) return { ok: false, reason: "mismatch", message: "The two PINs don't match. Type the same six digits twice." };
  return { ok: true };
}

// ------------------------------------------------------------ keys

function validKdf(k) {
  if (!k || k.alg !== "argon2id" || k.version !== 0x13 || k.dkLen !== 32) return false;
  return Object.entries(KDF_LIMITS).every(([f, [lo, hi]]) => Number.isInteger(k[f]) && k[f] >= lo && k[f] <= hi);
}

// PIN → 32-byte key-encryption key. Slow on purpose (about a second on a laptop).
export async function kekFromPin(pin, salt, kdf = KDF_DEFAULT) {
  if (typeof pin !== "string" || !/^[0-9]{6}$/.test(pin)) throw new TypeError("PIN must be six digits as a string");
  if (!validKdf(kdf)) throw new Error("unsupported KDF parameters");
  const raw = await argon2idAsync(enc.encode(pin), salt, { t: kdf.t, m: kdf.m, p: kdf.p, dkLen: kdf.dkLen, version: kdf.version, asyncTick: 25 });
  try {
    return await subtle().importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
  } finally {
    wipe(raw);
  }
}

// Recovery key: 160 random bits shown as 32 characters (Crockford base32) in eight groups.
const B32 = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
export function newRecoveryKey() {
  const bytes = random(20);
  let bits = 0;
  let acc = 0;
  let out = "";
  for (const b of bytes) {
    acc = (acc << 8) | b;
    bits += 8;
    while (bits >= 5) {
      out += B32[(acc >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  wipe(bytes);
  return out.match(/.{4}/g).join("-");
}
// Forgiving about case, spaces, dashes, and O/I/L typed for 0/1.
export function parseRecoveryKey(text) {
  const s = String(text ?? "").toUpperCase().replace(/[\s-]/g, "").replace(/O/g, "0").replace(/[IL]/g, "1");
  if (!/^[0-9A-HJKMNP-TV-Z]{32}$/.test(s)) return null;
  const out = new Uint8Array(20);
  let bits = 0;
  let acc = 0;
  let i = 0;
  for (const ch of s) {
    acc = ((acc << 5) | B32.indexOf(ch)) & 0xffff;
    bits += 5;
    if (bits >= 8) {
      out[i++] = (acc >>> (bits - 8)) & 0xff;
      bits -= 8;
    }
  }
  return out;
}
export async function kekFromRecovery(keyBytes, salt) {
  const base = await subtle().importKey("raw", keyBytes, "HKDF", false, ["deriveKey"]);
  return subtle().deriveKey({ name: "HKDF", hash: "SHA-256", salt, info: enc.encode("justvisualnews vault recovery v1") }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

const aadFor = (parts) => enc.encode(["jvn-vault", ...parts].join("|"));

async function seal(key, bytes, aad) {
  const iv = random(12);
  const ct = new Uint8Array(await subtle().encrypt({ name: "AES-GCM", iv, additionalData: aad, tagLength: 128 }, key, bytes));
  return { iv: b64u(iv), ct: b64u(ct) };
}
async function open(key, box, aad) {
  return new Uint8Array(await subtle().decrypt({ name: "AES-GCM", iv: unb64u(box.iv), additionalData: aad, tagLength: 128 }, key, unb64u(box.ct)));
}

export class AuthError extends Error {
  constructor(message = "authentication failed") {
    super(message);
    this.name = "AuthError";
  }
}

// A brand-new data key: the raw bytes (to wrap, then wipe) and a non-extractable key to use.
export async function newDataKey() {
  const raw = random(32);
  return { raw, key: await subtle().importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]) };
}
export const importDataKey = (raw) => subtle().importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);

export async function wrapWithPin(dekRaw, pin, vaultId, kdf = KDF_DEFAULT) {
  const salt = random(16);
  const kek = await kekFromPin(pin, salt, kdf);
  const box = await seal(kek, dekRaw, aadFor([vaultId, "wrap", "pin", FORMAT]));
  return { kind: "pin", kdf: { ...kdf }, salt: b64u(salt), ...box };
}
export async function wrapWithRecovery(dekRaw, keyBytes, vaultId) {
  const salt = random(16);
  const kek = await kekFromRecovery(keyBytes, salt);
  const box = await seal(kek, dekRaw, aadFor([vaultId, "wrap", "recovery", FORMAT]));
  return { kind: "recovery", kdf: { alg: "hkdf-sha256" }, salt: b64u(salt), ...box };
}
// → raw DEK bytes (caller wipes them), or AuthError for a wrong PIN / key or a tampered wrap.
export async function unwrapWithPin(wrap, pin, vaultId) {
  const kek = await kekFromPin(pin, unb64u(wrap.salt), wrap.kdf);
  try {
    return await open(kek, wrap, aadFor([vaultId, "wrap", "pin", FORMAT]));
  } catch {
    throw new AuthError("wrong PIN");
  }
}
export async function unwrapWithRecovery(wrap, keyBytes, vaultId) {
  const kek = await kekFromRecovery(keyBytes, unb64u(wrap.salt));
  try {
    return await open(kek, wrap, aadFor([vaultId, "wrap", "recovery", FORMAT]));
  } catch {
    throw new AuthError("wrong recovery key");
  }
}

// ------------------------------------------------------------ payload

const payloadAad = (vaultId, schema, seq, purpose) => aadFor([vaultId, purpose, FORMAT, schema, seq]);

export async function encryptPayload(dek, data, { vaultId, schema, seq, purpose = "payload" }) {
  const box = await seal(dek, enc.encode(JSON.stringify(data)), payloadAad(vaultId, schema, seq, purpose));
  return { seq, schema, ...box };
}
// Authenticates before parsing: a tampered byte, a swapped vault id or a
// replayed write number fails here and nothing is shown.
export async function decryptPayload(dek, rec, { vaultId, purpose = "payload" }) {
  let bytes;
  try {
    bytes = await open(dek, rec, payloadAad(vaultId, rec.schema, rec.seq, purpose));
  } catch {
    throw new AuthError("the private data failed its integrity check");
  }
  const data = JSON.parse(dec.decode(bytes));
  wipe(bytes);
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new AuthError("unexpected private data");
  return data;
}
