// Lets one GitHub Actions workflow of this repo prove who it is, with no shared
// secret: the workflow asks GitHub for a signed OpenID Connect token and sends
// it as a bearer token; this checks GitHub's signature and the claims.
// (Files starting with "_" are helpers, not Vercel functions.)

import { createPublicKey, verify } from "node:crypto";

export const ISSUER = "https://token.actions.githubusercontent.com";
export const AUDIENCE = "justvisualnews-feedback";
export const REPOSITORY = "chalamalasetti/justvisualnews";
export const WORKFLOW = ".github/workflows/feedback-inbox.yml";

let cachedKeys = null;

const part = (s) => JSON.parse(Buffer.from(s, "base64url").toString("utf8"));

// The token's claims when it is genuine and from the feedback workflow on main, else null.
export async function verifyWorkflowToken(token, { fetchImpl = fetch, now = Date.now(), repository = process.env.FEEDBACK_REPO || REPOSITORY } = {}) {
  try {
    const [h, p, sig] = String(token ?? "").split(".");
    if (!h || !p || !sig) return null;
    const header = part(h);
    const claims = part(p);
    if (header.alg !== "RS256" || !header.kid) return null;
    let key = cachedKeys?.find((k) => k.kid === header.kid);
    if (!key) {
      const res = await fetchImpl(`${ISSUER}/.well-known/jwks`, { signal: AbortSignal.timeout(4000) });
      if (!res.ok) return null;
      cachedKeys = (await res.json()).keys ?? [];
      key = cachedKeys.find((k) => k.kid === header.kid);
    }
    if (!key) return null;
    const ok = verify("RSA-SHA256", Buffer.from(`${h}.${p}`), createPublicKey({ key, format: "jwk" }), Buffer.from(sig, "base64url"));
    if (!ok) return null;
    const secs = now / 1000;
    const repo = String(claims.repository ?? "").toLowerCase();
    if (claims.iss !== ISSUER) return null;
    if (![].concat(claims.aud).includes(AUDIENCE)) return null;
    if (!(claims.exp > secs) || (claims.nbf && claims.nbf > secs + 60)) return null;
    if (repo !== repository.toLowerCase()) return null;
    if (claims.ref !== "refs/heads/main") return null;
    if (!String(claims.workflow_ref ?? "").toLowerCase().startsWith(`${repo}/${WORKFLOW}@`)) return null;
    return claims;
  } catch {
    return null;
  }
}

export const _resetKeys = () => (cachedKeys = null);
