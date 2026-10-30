// Before & after: every satellite comparison from the last 60 days of news
// (data/compare.json, written by scripts/compare.mjs), then a few landmark events
// whose dates are on record (landmarks.json). Each one is the same slider the
// briefing's "Explain visually" panel uses.

import { compareHtml, placeLabel, whenLabel, VISUAL_CSS } from "./visual-lib.js";

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

document.head.append(Object.assign(document.createElement("style"), { textContent: VISUAL_CSS }));

const getJson = (url) => fetch(url).then((r) => (r.ok ? r.json() : null)).catch(() => null);

function card({ title, link, sub, note, compare, known }) {
  const head = `<h3 class="ba-title">${link ? `<a href="${esc(link)}" target="_blank" rel="noopener">${esc(title)}</a>` : esc(title)}</h3><p class="ba-muted">${esc(sub)}</p>${note ? `<p class="ba-note">${esc(note)}</p>` : ""}`;
  return `<article class="ba-card vx">${head}${compareHtml(compare, { known })}</article>`;
}

const [archive, landmarks] = await Promise.all([getJson("data/compare.json"), getJson("landmarks.json")]);

const news = archive?.entries ?? [];
$("news").innerHTML = news.length
  ? news
      .map((e) =>
        card({
          title: e.title,
          link: e.id ? `/e/${e.id}` : e.sources?.[0]?.link,
          sub: [placeLabel(e.compare.place), e.sources?.map((s) => s.source).join(", ")].filter(Boolean).join(" · "),
          compare: e.compare,
        }),
      )
      .join("")
  : `<p class="ba-muted">No flood, fire, quake or storm in the news has a clear satellite view yet. New ones appear here as soon as the skies clear.</p>`;

$("landmarks").innerHTML = (landmarks?.landmarks ?? [])
  .map((l) => card({ title: l.title, link: l.link, sub: `${placeLabel(l.compare.place)} · ${whenLabel(l.compare.firstReport.day)}`, note: l.note, compare: l.compare, known: true }))
  .join("");
