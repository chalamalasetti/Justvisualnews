// For My Life, R3: share one household between devices or people with a link,
// no accounts. The household is encrypted here (AES-GCM, WebCrypto) before it
// leaves the device; the key travels only in the link's #fragment. The server
// (api/household.js) keeps ciphertext it can't read. Works in browsers and Node.

import { privateStorage, vaultMarked } from "./private-storage.js";

export const SHARE_KEY = "lifeShare";
// New share links are one capability that can both read and change the shared
// copy; there's no server-enforced view-only role yet. So once a household is
// behind the private lock, new links stay off (existing ones keep working until
// stopped). See docs/private-vault.md.
export const newSharesAllowed = (local = globalThis.localStorage) => !vaultMarked(local);
// What a shared household carries. History stays on each device.
export const SHARED_KEYS = ["household", "lifeDates", "lifeBills", "lifeActions", "lifeWatch"];

const subtle = () => globalThis.crypto.subtle;
const b64u = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64u = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (s.length % 4)) % 4)), (c) => c.charCodeAt(0));
const random = (n) => globalThis.crypto.getRandomValues(new Uint8Array(n));

// 16 random bytes → 22 url-safe characters.
export const newId = () => b64u(random(16));
export const newKey = () => b64u(random(32));

export async function encrypt(obj, keyB64) {
  const key = await subtle().importKey("raw", unb64u(keyB64), "AES-GCM", false, ["encrypt"]);
  const iv = random(12);
  const ct = new Uint8Array(await subtle().encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(JSON.stringify(obj))));
  const out = new Uint8Array(iv.length + ct.length);
  out.set(iv);
  out.set(ct, iv.length);
  return b64u(out);
}

export async function decrypt(data, keyB64) {
  const bytes = unb64u(data);
  const key = await subtle().importKey("raw", unb64u(keyB64), "AES-GCM", false, ["decrypt"]);
  const pt = await subtle().decrypt({ name: "AES-GCM", iv: bytes.slice(0, 12) }, key, bytes.slice(12));
  return JSON.parse(new TextDecoder().decode(pt));
}

// The link: life.html#join=<id>.<token>.<key>. Only the id and token reach the server.
export const linkFor = (origin, s) => `${origin}/life.html#join=${s.id}.${s.token}.${s.key}`;
export function parseJoin(hash) {
  const m = /^#join=([A-Za-z0-9_-]{22})\.([A-Za-z0-9_-]{22})\.([A-Za-z0-9_-]{43})$/.exec(hash ?? "");
  return m ? { id: m[1], token: m[2], key: m[3] } : null;
}

// Gather / apply the shared parts of localStorage.
export function collect(storage = privateStorage) {
  const out = {};
  for (const k of SHARED_KEYS) {
    try {
      const v = storage.getItem(k);
      if (v != null) out[k] = JSON.parse(v);
    } catch {}
  }
  return out;
}
export function apply(bundle, storage = privateStorage) {
  for (const k of SHARED_KEYS) {
    try {
      if (bundle && k in bundle) storage.setItem(k, JSON.stringify(bundle[k]));
      else storage.removeItem(k);
    } catch {}
  }
}

const api = (fetchFn, method, body) =>
  fetchFn("api/household", { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).then(async (r) => ({ status: r.status, body: await r.json().catch(() => ({})) }));

// Start sharing: new id, token and key; upload the encrypted household.
export async function startSharing({ storage = privateStorage, fetchFn = globalThis.fetch } = {}) {
  const s = { id: newId(), token: newId(), key: newKey(), v: 0 };
  const r = await api(fetchFn, "PUT", { id: s.id, token: s.token, v: 0, data: await encrypt(collect(storage), s.key) });
  if (r.status !== 200 || !r.body.ok) throw new Error(r.body.error ?? (r.body.enabled === false ? "sharing off" : `HTTP ${r.status}`));
  s.v = r.body.v;
  storage.setItem(SHARE_KEY, JSON.stringify(s));
  return s;
}

export function loadShare(storage = privateStorage) {
  try {
    const s = JSON.parse(storage.getItem(SHARE_KEY) ?? "null");
    return s && s.id && s.token && s.key ? s : null;
  } catch {
    return null;
  }
}

// Fetch and decrypt the shared copy. null when it's gone.
export async function fetchShared(s, { fetchFn = globalThis.fetch } = {}) {
  const r = await fetchFn(`api/household?id=${s.id}`);
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const body = await r.json();
  return { v: body.v, updated: body.updated, bundle: await decrypt(body.data, s.key) };
}

// Push local changes. If someone else changed it first, take theirs (the
// newest change wins) and report that, so nothing is silently merged.
export async function push({ storage = privateStorage, fetchFn = globalThis.fetch } = {}) {
  const s = loadShare(storage);
  if (!s) return { shared: false };
  const r = await api(fetchFn, "PUT", { id: s.id, token: s.token, v: s.v, data: await encrypt(collect(storage), s.key) });
  if (r.status === 200) {
    storage.setItem(SHARE_KEY, JSON.stringify({ ...s, v: r.body.v }));
    return { shared: true, v: r.body.v };
  }
  if (r.status === 409) {
    const remote = await fetchShared(s, { fetchFn });
    if (remote) {
      apply(remote.bundle, storage);
      storage.setItem(SHARE_KEY, JSON.stringify({ ...s, v: remote.v }));
      return { shared: true, conflict: true, v: remote.v };
    }
  }
  return { shared: true, error: r.body.error ?? `HTTP ${r.status}` };
}

// On load: if the shared copy is newer, use it. If it's gone, stop sharing here.
export async function pull({ storage = privateStorage, fetchFn = globalThis.fetch } = {}) {
  const s = loadShare(storage);
  if (!s) return { shared: false };
  const remote = await fetchShared(s, { fetchFn });
  if (!remote) {
    storage.removeItem(SHARE_KEY);
    return { shared: false, gone: true };
  }
  if (remote.v > s.v) {
    apply(remote.bundle, storage);
    storage.setItem(SHARE_KEY, JSON.stringify({ ...s, v: remote.v }));
    return { shared: true, updated: true, at: remote.updated };
  }
  return { shared: true, updated: false };
}

// Join from a link: returns a preview first; nothing changes until confirm().
export async function preview(join, { fetchFn = globalThis.fetch } = {}) {
  const remote = await fetchShared({ ...join, v: 0 }, { fetchFn });
  if (!remote) return null;
  return {
    ...remote,
    confirm(storage = privateStorage) {
      apply(remote.bundle, storage);
      storage.setItem(SHARE_KEY, JSON.stringify({ ...join, v: remote.v }));
    },
  };
}

export async function stopSharing({ storage = privateStorage, fetchFn = globalThis.fetch } = {}) {
  const s = loadShare(storage);
  if (s) await api(fetchFn, "DELETE", { id: s.id, token: s.token }).catch(() => {});
  storage.removeItem(SHARE_KEY);
}

// Leave without deleting the shared copy for others.
export const leave = (storage = privateStorage) => storage.removeItem(SHARE_KEY);
