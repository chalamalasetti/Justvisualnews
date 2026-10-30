// "Explain visually": draws a briefing event's timeline, annotated map, numbers
// and who's-involved diagram (item.visual, made by scripts/visual.mjs) as HTML
// and SVG strings, plus the before-and-after satellite slider. The briefing and the /e/<id> explainer page both use it, so a
// shared explainer looks the same as the card it came from. Every mark is
// credited to the outlet or Wikipedia article it came from.

export const PANELS = [
  ["compare", "Before & after"],
  ["timeline", "Timeline"],
  ["map", "Map"],
  ["numbers", "Numbers"],
  ["actors", "Who's involved"],
];

export const panelsOf = (visual) => PANELS.filter(([key]) => visual?.[key]);

const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const credit = (source, link) =>
  link ? `<a class="vx-src" href="${esc(link)}" target="_blank" rel="noopener">${esc(source)}</a>` : `<span class="vx-src">${esc(source)}</span>`;

const foot = (text) => `<p class="vx-foot">${esc(text)}</p>`;

// ---------- Timeline ----------

const KIND = { background: "Background", earlier: "Earlier coverage", first: "First report", latest: "Latest", revised: "Headline changed" };

export function whenLabel(when, { timeZone } = {}) {
  if (/^\d{4}$/.test(when)) return when;
  const utc = { timeZone: "UTC" };
  if (/^\d{4}-\d{2}$/.test(when)) return new Date(`${when}-01T00:00:00Z`).toLocaleDateString("en-GB", { month: "short", year: "numeric", ...utc });
  if (/^\d{4}-\d{2}-\d{2}$/.test(when)) return new Date(`${when}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", ...utc });
  const d = new Date(when);
  const opts = { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false, ...(timeZone && { timeZone }) };
  return `${d.toLocaleString("en-GB", opts)}${timeZone === "UTC" ? " UTC" : ""}`;
}

// "3 years later", "5 months later", "6 days later" between two entries, when the gap is worth showing.
export function gapLabel(a, b) {
  const years = Number(b.slice(0, 4)) - Number(a.slice(0, 4));
  if (years >= 2) return `${years} years later`;
  if (a.length < 7 || b.length < 7) return years === 1 ? "The next year" : "";
  const days = Math.round((Date.parse(b.length === 7 ? `${b}-01` : b) - Date.parse(a.length === 7 ? `${a}-01` : a)) / 86_400_000);
  if (days >= 60) return `${Math.round(days / 30.4)} months later`;
  if (days >= 2 && a.length >= 10 && b.length >= 10) return `${days} days later`;
  return "";
}

export function timelineHtml(entries, opts = {}) {
  const rows = [];
  entries.forEach((e, i) => {
    const gap = i ? gapLabel(entries[i - 1].when, e.when) : "";
    if (gap) rows.push(`<li class="vx-gap">${esc(gap)}</li>`);
    rows.push(
      `<li class="vx-ev vx-k-${esc(e.kind)}"><p class="vx-when"><time>${esc(whenLabel(e.when, opts))}</time> <span class="vx-kind">${esc(KIND[e.kind] ?? "")}</span></p>` +
        `<p>${esc(e.text)} ${credit(e.source, e.link)}</p></li>`,
    );
  });
  return `<ol class="vx-tl">${rows.join("")}</ol>${foot("Background dates come from the Wikipedia article linked on each line; today's entries are when each outlet published.")}`;
}

// ---------- Map ----------

const SHORT = { "United States of America": "US", "United Kingdom": "UK", "United Arab Emirates": "UAE", "Dem. Rep. Congo": "DR Congo", "Central African Rep.": "CAR", "Bosnia and Herz.": "Bosnia", "Dominican Rep.": "Dominican Rep." };
const shortName = (n) => SHORT[n] ?? n;

const boxes = new WeakMap();
function boxOf(country) {
  if (boxes.has(country)) return boxes.get(country);
  const nums = (country.d.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);
  const box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  for (let i = 0; i + 1 < nums.length; i += 2) {
    box.x0 = Math.min(box.x0, nums[i]);
    box.x1 = Math.max(box.x1, nums[i]);
    box.y0 = Math.min(box.y0, nums[i + 1]);
    box.y1 = Math.max(box.y1, nums[i + 1]);
  }
  boxes.set(country, box);
  return box;
}

// A box around a country's centre: its own size, but never so big that France's
// overseas islands or Alaska drag the view across an ocean.
function focusBox(c) {
  const b = boxOf(c);
  const hw = Math.min(Math.max((b.x1 - b.x0) / 2, 10), 45);
  const hh = Math.min(Math.max((b.y1 - b.y0) / 2, 8), 30);
  return { x0: c.x - hw, x1: c.x + hw, y0: c.y - hh, y1: c.y + hh };
}

// The part of the world that holds the pinned countries, a little padded, at a map-like shape.
export function viewFor(countries, world) {
  const v = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  for (const c of countries) {
    const box = focusBox(c);
    v.x0 = Math.min(v.x0, box.x0);
    v.y0 = Math.min(v.y0, box.y0);
    v.x1 = Math.max(v.x1, box.x1);
    v.y1 = Math.max(v.y1, box.y1);
  }
  let w = Math.max(v.x1 - v.x0, 60) * 1.25;
  let h = Math.max(v.y1 - v.y0, 40) * 1.25;
  const aspect = 1.6;
  if (w / h < aspect) w = h * aspect;
  else h = w / aspect;
  w = Math.min(w, world.width);
  h = Math.min(h, world.height);
  const cx = (v.x0 + v.x1) / 2;
  const cy = (v.y0 + v.y1) / 2;
  const x = Math.min(Math.max(cx - w / 2, 0), world.width - w);
  const y = Math.min(Math.max(cy - h / 2, 0), world.height - h);
  return { x, y, w, h };
}

const r1 = (n) => Math.round(n * 10) / 10;
// Pins this far from where it happened are shown as arrows at the map's edge, so a
// distant mention ("the US has sent aid") doesn't zoom the map out to half the world.
const NEAR = 170;

export function mapHtml(pins, world) {
  const byName = new Map(world.countries.map((c) => [c.name, c]));
  const placed = pins.filter((p) => byName.has(p.country));
  const legend = `<ol class="vx-legend">${pins
    .map((p) => `<li><b>${esc(shortName(p.country))}</b>${p.main ? ' <span class="vx-kind">Where it happened</span>' : ""} “${esc(p.note)}” ${credit(p.source, p.link)}</li>`)
    .join("")}</ol>`;
  if (!placed.length) return legend;
  const main = byName.get(placed.find((p) => p.main)?.country);
  const near = main ? placed.filter((p) => Math.hypot(byName.get(p.country).x - main.x, byName.get(p.country).y - main.y) <= NEAR) : placed;
  const view = viewFor(near.map((p) => byName.get(p.country)), world);
  const k = view.w / 360;
  const inView = (b) => b.x1 >= view.x && b.x0 <= view.x + view.w && b.y1 >= view.y && b.y0 <= view.y + view.h;
  const hi = new Map(placed.map((p) => [p.country, p]));
  const land = world.countries
    .filter((c) => inView(boxOf(c)))
    .map((c) => `<path d="${c.d}" class="${hi.has(c.name) ? (hi.get(c.name).main ? "vx-main" : "vx-hi") : "vx-land"}"/>`)
    .join("");
  // Labels go right of the pin, else left, above or below, wherever they don't cover another.
  const taken = near.map((p) => {
    const c = byName.get(p.country);
    return { x0: c.x - 7 * k, x1: c.x + 7 * k, y0: c.y - 7 * k, y1: c.y + 7 * k };
  });
  const fs = 10 * k;
  const marks = near
    .map((p) => {
      const c = byName.get(p.country);
      const n = pins.indexOf(p) + 1;
      const name = shortName(p.country);
      const lw = name.length * fs * 0.6;
      const spots = [
        [c.x + 10 * k, c.y + fs * 0.35, "start"],
        [c.x - 10 * k, c.y + fs * 0.35, "end"],
        [c.x, c.y - 10 * k, "middle"],
        [c.x, c.y + 10 * k + fs * 0.7, "middle"],
      ].map(([x, y, anchor]) => {
        const x0 = anchor === "start" ? x : anchor === "end" ? x - lw : x - lw / 2;
        return { x, y, anchor, box: { x0, x1: x0 + lw, y0: y - fs * 0.8, y1: y + fs * 0.2 } };
      });
      const overlaps = (b) => taken.some((t) => b.x0 < t.x1 && t.x0 < b.x1 && b.y0 < t.y1 && t.y0 < b.y1);
      const spot = spots.find((s) => !overlaps(s.box)) ?? spots[0];
      taken.push(spot.box);
      return (
        `<g class="vx-pin${p.main ? " vx-pin-main" : ""}">${p.main ? `<circle class="vx-ring" cx="${r1(c.x)}" cy="${r1(c.y)}" r="${r1(12 * k)}"/>` : ""}<circle cx="${r1(c.x)}" cy="${r1(c.y)}" r="${r1(7 * k)}"/>` +
        `<text x="${r1(c.x)}" y="${r1(c.y + 3 * k)}" font-size="${r1(9 * k)}" text-anchor="middle">${n}</text>` +
        `<text class="vx-label" x="${r1(spot.x)}" y="${r1(spot.y)}" font-size="${r1(fs)}" text-anchor="${spot.anchor}">${esc(name)}</text></g>`
      );
    })
    .join("");
  // Arrows at the edge towards the far-off countries.
  const cx = view.x + view.w / 2;
  const cy = view.y + view.h / 2;
  const arrows = placed
    .filter((p) => !near.includes(p))
    .map((p) => {
      const c = byName.get(p.country);
      const dx = c.x - cx;
      const dy = c.y - cy;
      const t = Math.min((view.w / 2 - 16 * k) / Math.abs(dx || 1e-9), (view.h / 2 - 12 * k) / Math.abs(dy || 1e-9));
      const x = cx + dx * t;
      const y = cy + dy * t;
      const deg = (Math.atan2(dy, dx) * 180) / Math.PI;
      const n = pins.indexOf(p) + 1;
      const right = dx > 0;
      return (
        `<g class="vx-far"><path d="M${r1(-6 * k)},${r1(-5 * k)} L${r1(6 * k)},0 L${r1(-6 * k)},${r1(5 * k)} Z" transform="translate(${r1(x)} ${r1(y)}) rotate(${r1(deg)})"/>` +
        `<text class="vx-label" x="${r1(x + (right ? -9 : 9) * k)}" y="${r1(y + fs * 0.35)}" font-size="${r1(fs)}" text-anchor="${right ? "end" : "start"}">${n}. ${esc(shortName(p.country))}</text></g>`
      );
    })
    .join("");
  const label = `Map of ${placed.map((p) => shortName(p.country)).join(", ")}`;
  const svg =
    `<svg class="vx-map" viewBox="${r1(view.x)} ${r1(view.y)} ${r1(view.w)} ${r1(view.h)}" role="img" aria-label="${esc(label)}" style="--k:${r1(k)}">` +
    `<rect x="${r1(view.x)}" y="${r1(view.y)}" width="${r1(view.w)}" height="${r1(view.h)}" class="vx-sea"/>${land}${marks}${arrows}</svg>`;
  return svg + legend + foot("Pins mark every country the outlets name; arrows point to ones further away. Each note is that outlet's own words.");
}

// ---------- Numbers ----------

const OUTCOME = { dead: "dead", injured: "injured", missing: "missing", displaced: "displaced", arrested: "arrested" };
// The thing counted in the outlet's own word ("homes", "aid"), plus what happened to them.
const what = (f) => (f.label === "%" ? "" : `${f.word ?? f.label}${f.outcome ? ` ${OUTCOME[f.outcome]}` : ""}`);

export function numbersHtml({ bars = [], stats = [] }) {
  const out = [];
  for (const g of bars) {
    const max = Math.max(...g.facts.map((f) => f.value));
    out.push(
      `<div class="vx-bars"><h5>Outlets give different counts: ${esc(what(g.facts[0]))}</h5>` +
        g.facts
          .map(
            (f) =>
              `<div class="vx-bar"><span class="vx-bar-v">${esc(f.display)}</span><span class="vx-track"><span style="width:${Math.max(2, Math.round((f.value / max) * 100))}%"></span></span>${credit(f.source, f.link)}</div>` +
              `<p class="vx-note">“${esc(f.note)}”</p>`,
          )
          .join("") +
        `<p class="vx-foot">Counts often change as reports come in, and outlets published at different times.</p></div>`,
    );
  }
  if (stats.length) {
    out.push(
      `<div class="vx-stats">${stats
        .map((f) => `<div class="vx-stat"><b>${esc(f.display)}</b><span>${esc(what(f))}</span><p class="vx-note">“${esc(f.note)}” ${credit(f.source, f.link)}</p></div>`)
        .join("")}</div>`,
    );
  }
  return out.join("") + foot("Figures exactly as each outlet reported them.");
}

// ---------- Who's involved ----------

export function actorsHtml({ people, links = [] }, hubLabel = "The story") {
  const W = 360;
  const H = people.length > 4 ? 250 : people.length > 2 ? 170 : 120;
  const cx = W / 2;
  const cy = H / 2;
  const fs = 11;
  const at = people.map((p, i) => {
    const angle = -Math.PI / 2 + (i * 2 * Math.PI) / people.length;
    const w = Math.min(150, p.name.length * fs * 0.58 + 26);
    return { p, x: r1(cx + Math.cos(angle) * (W / 2 - w / 2 - 6)), y: r1(cy + Math.sin(angle) * (H / 2 - 18)), w: r1(w) };
  });
  const pos = new Map(at.map((a) => [a.p.name, a]));
  const spokes = at.map((a) => `<line x1="${cx}" y1="${cy}" x2="${a.x}" y2="${a.y}" class="vx-spoke"/>`).join("");
  const ties = links
    .filter((l) => pos.has(l.a) && pos.has(l.b))
    .map((l) => {
      const a = pos.get(l.a);
      const b = pos.get(l.b);
      // Bow the line away from the centre so it doesn't sit on the spokes.
      const mx = (a.x + b.x) / 2;
      const my = (a.y + b.y) / 2;
      const qx = r1(mx + (mx - cx) * 0.35);
      const qy = r1(my + (my - cy) * 0.35);
      return `<path d="M${a.x},${a.y} Q${qx},${qy} ${b.x},${b.y}" class="vx-tie"><title>${esc(`${l.a} and ${l.b}: “${l.note}” (${l.source})`)}</title></path>`;
    })
    .join("");
  const hubW = Math.min(120, hubLabel.length * fs * 0.6 + 22);
  const hub = `<g class="vx-hub"><rect x="${r1(cx - hubW / 2)}" y="${cy - 13}" width="${r1(hubW)}" height="26" rx="13"/><text x="${cx}" y="${cy + 4}" text-anchor="middle" font-size="${fs}">${esc(hubLabel)}</text></g>`;
  const nodes = at
    .map(
      (a, i) =>
        `<g class="vx-node"><rect x="${r1(a.x - a.w / 2)}" y="${r1(a.y - 13)}" width="${a.w}" height="26" rx="13"/>` +
        `<text x="${a.x}" y="${r1(a.y + 4)}" text-anchor="middle" font-size="${fs}">${i + 1}. ${esc(a.p.name.length > 22 ? a.p.name.slice(0, 21) + "…" : a.p.name)}</text></g>`,
    )
    .join("");
  const svg = `<svg class="vx-actors" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(`Who's involved: ${people.map((p) => p.name).join(", ")}`)}">${spokes}${ties}${hub}${nodes}</svg>`;
  const legend = `<ol class="vx-legend">${people
    .map((p) => `<li><b>${esc(p.name)}</b>${p.outlets > 1 ? ` <span class="vx-kind">named by ${p.outlets} outlets</span>` : ""} “${esc(p.note)}” ${credit(p.source, p.link)}</li>`)
    .join("")}</ol>`;
  // A tie's sentence is only worth repeating when the list above doesn't already quote it.
  const quoted = new Set(people.map((p) => p.note));
  const shownTies = links.filter((l) => pos.has(l.a) && pos.has(l.b) && !quoted.has(l.note));
  const tieNotes = shownTies.length
    ? `<ul class="vx-ties">${shownTies
        .map((l) => `<li><b>${esc(l.a)} ↔ ${esc(l.b)}</b> “${esc(l.note)}” ${credit(l.source, l.link)}</li>`)
        .join("")}</ul>`
    : "";
  return svg + legend + tieNotes + foot("Names as the outlets used them. A curved line joins two people or groups named in the same sentence.");
}

// ---------- Before and after ----------

const dayLabel = (d) => whenLabel(d);
const daysWord = (n) => `${n} ${n === 1 ? "day" : "days"}`;
const between = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

// How each date relates to the event, in words: "12 days before the first report".
export function relation(date, c, known = false) {
  const n = between(c.firstReport.day, date);
  const what = known ? "the event" : "the first report";
  if (n < 0) return `${daysWord(-n)} before ${what}`;
  if (n === 0) return `the day of ${what}`;
  return `${daysWord(n)} after ${what}`;
}

export const placeLabel = (p) => [p.name, p.region, p.country].filter((x, i, a) => x && a.indexOf(x) === i).join(", ");

// Two satellite views of the same box, the before one clipped by a slider. Dates are
// the satellite's own pass dates; the caption says where, when and who to credit.
export function compareHtml(c, { known = false, heading = "" } = {}) {
  const where = placeLabel(c.place);
  const b = c.before;
  const a = c.after;
  const alt = (v, word) => `Satellite view of ${where} on ${dayLabel(v.date)}, ${word}`;
  const report = known
    ? ""
    : `<p class="vx-ba-ctx"><span class="vx-kind">First report we saw</span> ${esc(dayLabel(c.firstReport.day))}: “${esc(c.firstReport.title)}” ${credit(c.firstReport.source, c.firstReport.link)}</p>`;
  return (
    heading +
    `<figure class="vx-ba" style="--pos:50%">` +
    `<div class="vx-ba-frame">` +
    `<img class="vx-ba-after" src="${esc(a.url)}" alt="${esc(alt(a, "after"))}" loading="lazy" decoding="async" width="800" height="600">` +
    `<img class="vx-ba-before" src="${esc(b.url)}" alt="${esc(alt(b, "before"))}" loading="lazy" decoding="async" width="800" height="600">` +
    `<span class="vx-ba-line" aria-hidden="true"><span>⟷</span></span>` +
    `<span class="vx-ba-tag vx-ba-tb">Before · ${esc(dayLabel(b.date))}</span>` +
    `<span class="vx-ba-tag vx-ba-ta">After · ${esc(dayLabel(a.date))}</span>` +
    `<input class="vx-ba-range" type="range" min="0" max="100" value="50" aria-label="Slide to compare before (${esc(dayLabel(b.date))}) and after (${esc(dayLabel(a.date))})" oninput="this.closest('.vx-ba').style.setProperty('--pos',this.value+'%')">` +
    `</div>` +
    `<figcaption>` +
    `<p class="vx-ba-where"><b>${esc(where)}</b>, about ${esc(c.km)} km from top to bottom. ` +
    `Location from <a href="${esc(c.place.link)}" target="_blank" rel="noopener">${esc(c.place.from === "Wikipedia" ? `Wikipedia: ${c.place.name}` : "GeoNames")}</a>.</p>` +
    `<ul class="vx-ba-dates">` +
    `<li><b>Before</b> ${esc(dayLabel(b.date))} · ${esc(relation(b.date, c, known))} · ${esc(b.sat)}, ${esc(b.res)} m</li>` +
    `<li><b>After</b> ${esc(dayLabel(a.date))} · ${esc(relation(a.date, c, known))} · ${esc(a.sat)}, ${esc(a.res)} m</li>` +
    `</ul>` +
    report +
    `<p class="vx-note">${esc(c.look)}</p>` +
    `</figcaption></figure>` +
    `<p class="vx-foot">Imagery: ${c.credits.map(esc).join("; ")}, via NASA GIBS. Dates are when the satellite passed: we pick the clearest day in the weeks before and the clearest since, from the same satellite family and the same patch of ground. ` +
    `<a href="${esc(c.worldview)}" target="_blank" rel="noopener">Open in NASA Worldview ↗</a></p>`
  );
}

// ---------- One panel, by key ----------

export function panelHtml(key, item, { world, timeZone } = {}) {
  const v = item.visual ?? {};
  if (key === "compare" && v.compare) return compareHtml(v.compare);
  if (key === "timeline" && v.timeline) return timelineHtml(v.timeline, { timeZone });
  if (key === "map" && v.map) return world ? mapHtml(v.map, world) : "";
  if (key === "numbers" && v.numbers) return numbersHtml(v.numbers);
  if (key === "actors" && v.actors) return actorsHtml(v.actors, item.place ? shortName(item.place) : "The story");
  return "";
}

export const VISUAL_CSS = `
.vx { --vx-line: var(--line, rgba(127,127,127,.28)); --vx-muted: var(--muted, #8a8a93); --vx-accent: var(--accent, #ff4d4d); --vx-fg: var(--fg, #f4f4f5); --vx-bg: var(--bg, #0b0b0c); font-size: 14px; line-height: 1.45; }
.vx a { color: inherit; }
.vx-tabs { display: flex; flex-wrap: wrap; gap: 6px; margin: 10px 0 12px; }
.vx-tabs button { font: inherit; font-size: 13px; font-weight: 600; padding: 6px 12px; border-radius: 999px; border: 1px solid var(--vx-line); background: transparent; color: var(--vx-fg); cursor: pointer; }
.vx-tabs button[aria-selected="true"] { background: var(--vx-fg); color: var(--vx-bg); border-color: var(--vx-fg); }
.vx-src { color: var(--vx-muted) !important; font-size: 12px; white-space: nowrap; }
.vx-src::before { content: "— "; }
.vx-foot { margin: 10px 0 0; color: var(--vx-muted); font-size: 12px; }
.vx-kind { display: inline-block; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: .04em; color: var(--vx-muted); }
.vx-tl { list-style: none; margin: 0; padding: 0 0 0 18px; position: relative; }
.vx-tl::before { content: ""; position: absolute; left: 5px; top: 6px; bottom: 6px; width: 2px; background: var(--vx-line); }
.vx-ev { position: relative; padding: 0 0 12px; }
.vx-ev::before { content: ""; position: absolute; left: -18px; top: 5px; width: 12px; height: 12px; border-radius: 50%; background: var(--vx-bg); border: 2px solid var(--vx-muted); box-sizing: border-box; }
.vx-k-first::before, .vx-k-latest::before, .vx-k-revised::before { border-color: var(--vx-accent); background: var(--vx-accent); }
.vx-ev p { margin: 0; }
.vx-when time { font-weight: 700; margin-right: 6px; }
.vx-gap { color: var(--vx-muted); font-size: 12px; font-style: italic; padding: 0 0 12px; }
.vx-map { display: block; width: 100%; height: auto; border-radius: 12px; }
.vx-sea { fill: rgba(80,140,200,.14); }
.vx-land { fill: rgba(127,127,127,.28); stroke: var(--vx-bg); stroke-width: calc(var(--k) * .6px); }
.vx-hi { fill: rgba(255,170,60,.55); stroke: var(--vx-bg); stroke-width: calc(var(--k) * .6px); }
.vx-main { fill: var(--vx-accent); fill-opacity: .75; stroke: var(--vx-bg); stroke-width: calc(var(--k) * .6px); }
.vx-pin circle { fill: var(--vx-fg); stroke: var(--vx-bg); stroke-width: calc(var(--k) * 1.2px); }
.vx-pin text { fill: var(--vx-bg); font-weight: 800; font-family: system-ui, sans-serif; }
.vx-pin-main circle { fill: var(--vx-accent); }
.vx-pin-main text { fill: #fff; }
.vx-pin-main .vx-ring { fill: none; stroke: var(--vx-accent); stroke-width: calc(var(--k) * 1.5px); opacity: .6; }
.vx-far path { fill: var(--vx-fg); }
.vx-label { fill: var(--vx-fg) !important; font-weight: 700; font-family: system-ui, sans-serif; paint-order: stroke; stroke: var(--vx-bg); stroke-width: calc(var(--k) * 2.5px); stroke-linejoin: round; }
.vx-pin .vx-label { fill: var(--vx-fg); font-weight: 700; paint-order: stroke; stroke: var(--vx-bg); stroke-width: calc(var(--k) * 2.5px); stroke-linejoin: round; }
.vx-legend { margin: 10px 0 0; padding-left: 22px; }
.vx-legend li + li, .vx-ties li + li { margin-top: 6px; }
.vx-ties { margin: 10px 0 0; padding-left: 18px; }
.vx-bars h5 { margin: 0 0 8px; font-size: 13px; }
.vx-bar { display: grid; grid-template-columns: minmax(48px, auto) 1fr auto; align-items: center; gap: 8px; }
.vx-bar-v { font-weight: 800; font-variant-numeric: tabular-nums; }
.vx-track { height: 12px; border-radius: 6px; background: rgba(127,127,127,.18); overflow: hidden; }
.vx-track span { display: block; height: 100%; background: var(--vx-accent); border-radius: 6px; }
.vx-note { margin: 2px 0 10px; color: var(--vx-muted); font-size: 12.5px; }
.vx-stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 8px; margin-top: 10px; }
.vx-stat { border: 1px solid var(--vx-line); border-radius: 12px; padding: 10px 12px; }
.vx-stat b { display: block; font-size: 24px; line-height: 1.1; letter-spacing: -.01em; }
.vx-stat > span { font-weight: 600; }
.vx-stat .vx-note { margin: 6px 0 0; }
.vx-actors { display: block; width: 100%; height: auto; max-width: 560px; margin: 0 auto; }
.vx-actors text { fill: var(--vx-fg); font-family: system-ui, sans-serif; font-weight: 600; }
.vx-spoke { stroke: var(--vx-line); stroke-width: 1.5; }
.vx-tie { fill: none; stroke: var(--vx-accent); stroke-width: 1.6; stroke-dasharray: 4 3; }
.vx-node rect { fill: var(--vx-bg); stroke: var(--vx-muted); stroke-width: 1.2; }
.vx-hub rect { fill: var(--vx-accent); }
.vx-hub text { fill: #fff; font-weight: 800; }
.vx-ba { margin: 0; --pos: 50%; }
.vx-ba-frame { position: relative; aspect-ratio: 4 / 3; border-radius: 12px; overflow: hidden; background: #1c1c20; user-select: none; -webkit-user-select: none; }
.vx-ba-frame img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; display: block; }
.vx-ba-before { clip-path: inset(0 calc(100% - var(--pos)) 0 0); }
.vx-ba-line { position: absolute; top: 0; bottom: 0; left: var(--pos); width: 2px; margin-left: -1px; background: #fff; box-shadow: 0 0 6px rgba(0,0,0,.6); pointer-events: none; }
.vx-ba-line span { position: absolute; top: 50%; left: 50%; transform: translate(-50%, -50%); width: 36px; height: 36px; border-radius: 50%; background: #fff; color: #111; display: grid; place-items: center; font-size: 18px; font-weight: 800; box-shadow: 0 2px 8px rgba(0,0,0,.45); }
.vx-ba-tag { position: absolute; top: 8px; padding: 3px 9px; border-radius: 999px; background: rgba(0,0,0,.66); color: #fff; font-size: 12px; font-weight: 700; pointer-events: none; }
.vx-ba-tb { left: 8px; }
.vx-ba-ta { right: 8px; }
.vx-ba-range { position: absolute; inset: 0; width: 100%; height: 100%; margin: 0; opacity: 0; cursor: ew-resize; touch-action: pan-y; -webkit-appearance: none; appearance: none; background: transparent; }
.vx-ba-range::-webkit-slider-thumb { -webkit-appearance: none; width: 56px; height: 600px; }
.vx-ba-range::-moz-range-thumb { width: 56px; height: 600px; border: 0; }
.vx-ba-range:focus-visible { opacity: 1; outline: 3px solid var(--vx-accent); outline-offset: -3px; }
.vx-ba figcaption { margin-top: 8px; }
.vx-ba-where { margin: 0; }
.vx-ba-dates { list-style: none; margin: 6px 0; padding: 0; font-variant-numeric: tabular-nums; }
.vx-ba-dates li + li { margin-top: 2px; }
.vx-ba-ctx { margin: 6px 0; }
.vx-ba .vx-note { margin: 6px 0 0; }
`;
