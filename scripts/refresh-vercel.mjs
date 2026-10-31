import { pathToFileURL } from 'node:url';

const SITE = 'https://justvisualnews.vercel.app';

export function freshDataset(data, baseline, started, now) {
  const updated = typeof data?.updated === 'string' ? Date.parse(data.updated) : NaN;
  return Number.isFinite(updated) && updated > baseline && updated >= started &&
    updated <= now + 60_000 && Array.isArray(data.stories) && data.stories.length > 0;
}

// Poll the public production alias, not a preview deployment or the hook's PENDING response.
// Dependencies are injectable so tests never trigger a real deployment or sleep.
export async function refresh({
  hook = process.env.VERCEL_DEPLOY_HOOK,
  fetchImpl = fetch,
  now = Date.now,
  sleep = ms => new Promise(resolve => setTimeout(resolve, ms)),
  log = console.log,
  timeoutMs = 15 * 60_000,
  intervalMs = 30_000,
} = {}) {
  if (!hook) throw new Error('VERCEL_DEPLOY_HOOK is missing. Set the repository Actions secret; refresh did not run.');
  let url;
  try { url = new URL(hook); } catch { throw new Error('Invalid Vercel deploy hook configuration.'); }
  if (url.protocol !== 'https:' || url.hostname !== 'api.vercel.com' || !url.pathname.startsWith('/v1/integrations/deploy/')) {
    throw new Error('Expected an HTTPS Vercel deploy hook. Check the repository secret.');
  }
  const read = async () => {
    const response = await fetchImpl(`${SITE}/data/news.json?refresh_check=${now()}`, {
      cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(20_000),
      headers: { 'Cache-Control': 'no-cache' },
    });
    if (!response.ok) throw new Error('Production data unavailable.');
    return response.json();
  };
  let baseline = -Infinity;
  try {
    const previous = await read();
    const stamp = Date.parse(previous.updated);
    if (Number.isFinite(stamp)) baseline = stamp;
  } catch { log('Could not read baseline; the new dataset must still be generated after this run starts.'); }
  const started = now();
  let response;
  try {
    response = await fetchImpl(hook, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(20_000) });
  } catch {
    // Never print fetch errors: they may contain the secret deploy-hook URL.
    throw new Error('Could not trigger Vercel. Check hook configuration and Vercel availability.');
  }
  if (!response.ok) throw new Error(`Vercel rejected the deploy hook (HTTP ${response.status}). Check deployment settings and limits.`);
  log('Deployment requested. Waiting for fresh production news (up to 15 minutes).');
  const deadline = now() + timeoutMs;
  while (now() < deadline) {
    try {
      const data = await read();
      if (freshDataset(data, baseline, started, now())) {
        log(`Verified production news: ${data.updated}; ${data.stories.length} stories.`);
        return data;
      }
    } catch { /* A transient read failure must not mark a deployment successful. */ }
    await sleep(Math.min(intervalMs, Math.max(0, deadline - now())));
  }
  throw new Error('Production news did not refresh within 15 minutes. Check Vercel deployment/build logs, production branch/alias, quotas, and source fetches. A successful hook request alone is not a successful refresh.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  refresh().catch(error => {
    console.error(`::error::${error.message}`);
    process.exitCode = 1;
  });
}
