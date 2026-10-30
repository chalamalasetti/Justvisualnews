// Serves /e/<id>: a shareable visual explainer for one briefing event. The page
// itself is the card (photo, short sourced context, why it matters, date, every
// source) and its preview shows the photo when pasted into WhatsApp, X or
// LinkedIn. Events that have left the briefing fall back to the photo share page.

import { panelsOf, panelHtml, VISUAL_CSS } from "../public/visual-lib.js";

const SITE = "Just Visual News";

const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const day = (iso) =>
  iso ? new Date(iso).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }) : "";

export function findEvent(briefing, id) {
  const all = [...(briefing?.items ?? []), ...(briefing?.extra ?? [])];
  return all.find((it) => it.id === id || it.storyIds?.includes(id)) ?? null;
}

// Every "Explain visually" panel, one after another, for a page that can't use tabs.
function visualSection(item, world) {
  const panels = panelsOf(item.visual)
    .map(([key, label]) => [label, panelHtml(key, item, { world, timeZone: "UTC" })])
    .filter(([, html]) => html);
  if (!panels.length) return "";
  return `<section class="vx">${panels.map(([label, html]) => `<h2>${esc(label)}</h2>${html}`).join("")}</section>`;
}

// One sourced fact and one open question, for talking about the story with friends.
export function starterSection(item) {
  const s = item.starter;
  if (!s?.question) return "";
  const fact = s.fact ? `<p>${esc(s.fact.text)} <a class="muted" href="${esc(s.fact.link)}" rel="noopener">(${esc(s.fact.source)})</a></p>` : "";
  return `<section class="starter"><h2>💬 Conversation starter</h2>${fact}<p>${esc(s.question)}</p></section>`;
}

export function explainerPage(origin, item, { world = null } = {}) {
  const url = `${origin}/e/${item.id}`;
  const back = `${origin}/#b-${item.id}`;
  const lead = item.sources?.[0];
  const image = item.image?.startsWith("https://") ? item.image : `${origin}/og-image.jpg`;
  const description = [item.summary, item.why && `Why it matters: ${item.why}`].filter(Boolean).join(" ").slice(0, 290);
  const sources = (item.sources ?? [])
    .map((s) => `<li><a href="${esc(s.link)}" rel="noopener">${esc(s.source)}: ${esc(s.title)}</a></li>`)
    .join("");
  const kicker = [item.category, item.place, day(item.latest ?? item.first)].filter(Boolean).map(esc).join(" · ");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(item.title)} · ${SITE}</title>
<meta name="description" content="${esc(description)}">
<link rel="canonical" href="${esc(url)}">
<meta property="og:type" content="article">
<meta property="og:site_name" content="${SITE}">
<meta property="og:title" content="${esc(item.title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${esc(url)}">
<meta property="og:image" content="${esc(image)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(item.title)}">
<meta name="twitter:description" content="${esc(description)}">
<meta name="twitter:image" content="${esc(image)}">
<style>
  :root { --bg: #0b0b0c; --fg: #f4f4f5; --muted: #a1a1aa; --card: #18181b; --accent: #ff4d4d; color-scheme: dark; }
  @media (prefers-color-scheme: light) { :root { --bg: #f6f5f2; --fg: #18181b; --muted: #57575f; --card: #fff; --accent: #d42c2c; color-scheme: light; } }
  body { margin: 0; background: var(--bg); color: var(--fg); font: 16px/1.5 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
  main { max-width: 680px; margin: 0 auto; padding: 16px; }
  article { background: var(--card); border-radius: 16px; overflow: hidden; box-shadow: 0 10px 30px rgba(0,0,0,.25); }
  img { display: block; width: 100%; aspect-ratio: 16 / 9; object-fit: cover; background: #333; }
  .body { padding: 18px 20px 20px; }
  .kicker { margin: 0; color: var(--muted); font-size: 13px; text-transform: capitalize; }
  h1 { margin: 6px 0 10px; font-size: clamp(22px, 5vw, 30px); line-height: 1.2; letter-spacing: -0.01em; }
  .why { border-left: 3px solid var(--accent); padding: 8px 12px; background: rgba(127,127,127,.1); border-radius: 0 8px 8px 0; }
  .why b, h2 { color: var(--accent); font-size: 12px; text-transform: uppercase; letter-spacing: .05em; }
  h2 { margin: 18px 0 6px; color: var(--muted); }
  ul { margin: 0; padding-left: 18px; font-size: 14px; }
  a { color: inherit; }
  .muted { color: var(--muted); font-size: 13px; }
  .vx h2 { margin-top: 22px; }
  .starter { margin: 18px 0 0; padding: 12px 14px; border-radius: 12px; background: rgba(127,127,127,.12); }
  .starter h2 { margin: 0 0 6px; }
  .starter p { margin: 0 0 6px; font-size: 15px; }
  .starter p:last-child { margin: 0; font-weight: 700; }
  ${VISUAL_CSS}
  .cta { display: flex; flex-wrap: wrap; gap: 10px; margin: 18px 0 4px; }
  .cta a { padding: 9px 16px; border-radius: 999px; background: var(--fg); color: var(--bg); text-decoration: none; font-weight: 700; font-size: 14px; }
  .cta a + a { background: rgba(127,127,127,.2); color: var(--fg); }
</style>
</head>
<body>
<main>
<article>
  <img src="${esc(image)}" alt="" referrerpolicy="no-referrer">
  <div class="body">
    <p class="kicker">${kicker}</p>
    <h1>${esc(item.title)}</h1>
    ${item.summary ? `<p>${esc(item.summary)} <a class="muted" href="${esc(item.summarySource?.link)}" rel="noopener">(${esc(item.summarySource?.source)})</a></p>` : ""}
    ${item.why ? `<p class="why"><b>Why it matters</b> ${esc(item.why)}</p>` : ""}
    ${item.background ? `<h2>Background</h2><p>${esc(item.background.text)} <a class="muted" href="${esc(item.background.link)}" rel="noopener">Wikipedia ↗</a></p>` : ""}
    ${starterSection(item)}
    ${visualSection(item, world)}
    <h2>Reported by ${item.sourceCount ?? item.sources?.length ?? 1} ${(item.sourceCount ?? 1) === 1 ? "outlet" : "outlets"}</h2>
    <ul>${sources}</ul>
    <div class="cta">
      ${lead ? `<a href="${esc(lead.link)}" rel="noopener">Read on ${esc(lead.source)} ↗</a>` : ""}
      <a href="${esc(back)}">Today's 3-minute briefing →</a>
    </div>
    <p class="muted">Short summaries from each outlet's own feed, with links to the full stories. ${SITE} doesn't republish articles.</p>
  </div>
</article>
</main>
</body>
</html>
`;
}

export default async function handler(req, res) {
  const host = req.headers["x-forwarded-host"] || req.headers.host;
  const origin = `https://${host}`;
  const id = String(new URL(req.url, origin).searchParams.get("id") ?? "");
  if (!/^[0-9a-f]{10}$/.test(id)) {
    res.writeHead(302, { location: "/" }).end();
    return;
  }
  let item = null;
  try {
    item = findEvent(await (await fetch(`${origin}/data/briefing.json`)).json(), id);
  } catch {}
  if (!item) {
    // No longer in the briefing: the photo share page still works for three days.
    res.writeHead(302, { location: `/s/${id}` }).end();
    return;
  }
  res.writeHead(200, {
    "content-type": "text/html; charset=utf-8",
    "cache-control": "public, max-age=0, s-maxage=3600",
  });
  let world = null;
  if (item.visual?.map) {
    try {
      world = await (await fetch(`${origin}/map/world.json`)).json();
    } catch {}
  }
  res.end(explainerPage(origin, item, { world }));
}
