// A careful fetch for the family-updates ingestion (scripts/family.mjs).
//
// Every source document is untrusted. This only fetches:
//   - https URLs whose host is on the allowlist the source registry builds,
//   - after checking that the host does not resolve to a private, loopback,
//     link-local or cloud-metadata address (no SSRF into internal services),
//   - following redirects by hand, re-checking each hop the same way,
//   - with a timeout and a size cap, and only the content types the adapter expects.
// Transient failures (network errors, 429 and 5xx) are retried a bounded number of
// times with exponential backoff and jitter, honouring Retry-After. Access denials
// (401, 403, 451) are never retried: the source goes to review instead.

import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

export const UA = "JustVisualNews/1.0 (+https://justvisualnews.vercel.app/about.html)";

export class FetchError extends Error {
  constructor(message, { kind, status = null, retryable = false } = {}) {
    super(message);
    this.kind = kind; // "blocked" | "denied" | "not_found" | "http" | "network" | "too_large" | "bad_type"
    this.status = status;
    this.retryable = retryable;
  }
}

// IPv4 and IPv6 ranges that must never be fetched from a build server.
export function privateAddress(ip) {
  if (isIP(ip) === 4) {
    const [a, b] = ip.split(".").map(Number);
    return (
      a === 0 || a === 10 || a === 127 ||
      (a === 100 && b >= 64 && b <= 127) || // carrier-grade NAT
      (a === 169 && b === 254) || // link-local, cloud metadata (169.254.169.254)
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 192 && b === 0) ||
      (a === 198 && (b === 18 || b === 19)) ||
      a >= 224
    );
  }
  if (isIP(ip) === 6) {
    const v = ip.toLowerCase();
    if (v === "::" || v === "::1") return true;
    if (v.startsWith("::ffff:")) return privateAddress(v.slice(7));
    return /^(fc|fd|fe8|fe9|fea|feb|ff)/.test(v);
  }
  return true;
}

// Throws unless the URL is https, on the allowlist, and resolves only to public addresses.
export async function checkDestination(url, allowHosts, { resolve = lookup } = {}) {
  let u;
  try {
    u = new URL(url);
  } catch {
    throw new FetchError(`not a URL: ${String(url).slice(0, 80)}`, { kind: "blocked" });
  }
  if (u.protocol !== "https:") throw new FetchError(`blocked ${u.protocol} (https only)`, { kind: "blocked" });
  if (u.username || u.password || (u.port && u.port !== "443")) throw new FetchError(`blocked ${u.host}`, { kind: "blocked" });
  const host = u.hostname.toLowerCase();
  if (isIP(host.replace(/^\[|\]$/g, ""))) throw new FetchError(`blocked address ${host}`, { kind: "blocked" });
  if (!allowHosts.has(host)) throw new FetchError(`blocked host ${host} (not in the source registry)`, { kind: "blocked" });
  let addrs;
  try {
    addrs = await resolve(host, { all: true });
  } catch (e) {
    throw new FetchError(`DNS failed for ${host}: ${e.code ?? e.message}`, { kind: "network", retryable: true });
  }
  for (const a of [addrs].flat()) {
    if (privateAddress(a.address ?? a)) throw new FetchError(`blocked ${host}: resolves to a private address`, { kind: "blocked" });
  }
  return u;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function retryDelay(attempt, retryAfter, { base = 1000, cap = 20000, random = Math.random } = {}) {
  if (retryAfter != null) {
    const s = Number(retryAfter);
    const ms = Number.isFinite(s) ? s * 1000 : Date.parse(retryAfter) - Date.now();
    if (Number.isFinite(ms) && ms >= 0) return Math.min(ms, cap);
  }
  return Math.min(cap, base * 2 ** attempt) * (0.5 + random() / 2);
}

// Returns { status, url, headers, text } for 200, or { status: 304 } when the
// source says nothing changed since the etag / last-modified we sent.
export async function safeFetch(url, {
  allowHosts,
  types = /json|xml|rss|atom|csv|text\/plain|calendar/,
  maxBytes = 3_000_000,
  timeoutMs = 20000,
  attempts = 3,
  maxRedirects = 3,
  etag = null,
  lastModified = null,
  accept = "*/*",
  fetchImpl = fetch,
  resolve = lookup,
  wait = sleep,
} = {}) {
  let lastErr;
  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      let target = url;
      for (let hop = 0; ; hop++) {
        const u = await checkDestination(target, allowHosts, { resolve });
        const headers = { "user-agent": UA, accept };
        if (etag) headers["if-none-match"] = etag;
        if (lastModified) headers["if-modified-since"] = lastModified;
        let res;
        try {
          res = await fetchImpl(u.href, { headers, redirect: "manual", signal: AbortSignal.timeout(timeoutMs) });
        } catch (e) {
          throw new FetchError(`network: ${e.message}`, { kind: "network", retryable: true });
        }
        if (res.status >= 300 && res.status < 400 && res.status !== 304) {
          const loc = res.headers.get("location");
          if (!loc || hop >= maxRedirects) throw new FetchError(`too many redirects from ${u.host}`, { kind: "blocked" });
          target = new URL(loc, u).href; // re-checked at the top of the loop
          continue;
        }
        if (res.status === 304) return { status: 304, url: u.href, headers: res.headers };
        if ([401, 403, 407, 451].includes(res.status)) throw new FetchError(`HTTP ${res.status}: access denied by ${u.host}`, { kind: "denied", status: res.status });
        if (res.status === 404 || res.status === 410) throw new FetchError(`HTTP ${res.status} from ${u.host}`, { kind: "not_found", status: res.status });
        if (res.status === 429 || res.status >= 500) {
          const err = new FetchError(`HTTP ${res.status} from ${u.host}`, { kind: "http", status: res.status, retryable: true });
          err.retryAfter = res.headers.get("retry-after");
          throw err;
        }
        if (!res.ok) throw new FetchError(`HTTP ${res.status} from ${u.host}`, { kind: "http", status: res.status });
        const type = res.headers.get("content-type") ?? "";
        if (!types.test(type)) throw new FetchError(`unexpected content type ${type.slice(0, 60)}`, { kind: "bad_type" });
        const len = Number(res.headers.get("content-length") ?? 0);
        if (len > maxBytes) throw new FetchError(`too large (${len} bytes)`, { kind: "too_large" });
        const text = await res.text();
        if (text.length > maxBytes) throw new FetchError(`too large (${text.length} bytes)`, { kind: "too_large" });
        return { status: 200, url: u.href, headers: res.headers, text };
      }
    } catch (e) {
      lastErr = e instanceof FetchError ? e : new FetchError(e.message, { kind: "network", retryable: true });
      if (!lastErr.retryable || attempt === attempts - 1) break;
      await wait(retryDelay(attempt, lastErr.retryAfter));
    }
  }
  throw lastErr;
}
