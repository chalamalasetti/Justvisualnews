// Earth Pulse: a spinning 3D globe of where today's news photos come from.
// Countries glow by how many photos they have and pulse, faster for fresher
// news. On its own the globe tours the newest stories, turning to each
// country and showing its photo; drag to spin it yourself, tap a country to
// see what's happening there.

const d3 = window.d3;
const $ = (id) => document.getElementById(id);
const canvas = $("globe");
const ctx = canvas.getContext("2d");
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;

const TOUR_MS = 6000;
const IDLE_MS = 12000;
const DAY_MS = 24 * 60 * 60 * 1000;

let world = null;
let byPlace = new Map();
let maxCount = 1;
let rotation = [-20, -20, 0];
let target = null;
let lastTouch = -Infinity;
let tour = [];
let tourAt = -1;
let selected = null;
let width = 0;
let height = 0;
let radius = 0;

const projection = d3.geoOrthographic().clipAngle(90);
const path = d3.geoPath(projection, ctx);
const graticule = d3.geoGraticule10();
const label = (name) => (name === "United States of America" ? "United States" : name);

function ago(iso) {
  const mins = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (mins < 60) return `${Math.max(mins, 1)} min ago`;
  if (mins < 1440) return `${Math.round(mins / 60)}h ago`;
  return `${Math.round(mins / 1440)}d ago`;
}

function resize() {
  const dpr = Math.min(devicePixelRatio || 1, 2);
  width = innerWidth;
  height = innerHeight;
  canvas.width = width * dpr;
  canvas.height = height * dpr;
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const narrow = width < 700;
  radius = Math.min(width * (narrow ? 0.46 : 0.36), height * (narrow ? 0.34 : 0.4));
  projection.scale(radius).translate([width / 2, height * (narrow ? 0.42 : 0.5)]);
}

// Is a [lon, lat] on the side of the globe facing us?
const facing = (at) => d3.geoDistance(at, [-rotation[0], -rotation[1]]) < Math.PI / 2 - 0.05;

function draw(now) {
  projection.rotate(rotation);
  const [cx, cy] = projection.translate();
  ctx.clearRect(0, 0, width, height);

  // Atmosphere glow, then the ocean.
  const glow = ctx.createRadialGradient(cx, cy, radius * 0.9, cx, cy, radius * 1.25);
  glow.addColorStop(0, "rgba(90, 140, 255, 0.35)");
  glow.addColorStop(1, "rgba(90, 140, 255, 0)");
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(cx, cy, radius * 1.25, 0, 2 * Math.PI);
  ctx.fill();

  const ocean = ctx.createRadialGradient(cx - radius * 0.35, cy - radius * 0.35, radius * 0.1, cx, cy, radius);
  ocean.addColorStop(0, "#3a8ad6");
  ocean.addColorStop(0.55, "#0f4c96");
  ocean.addColorStop(1, "#062452");
  ctx.fillStyle = ocean;
  ctx.beginPath();
  path({ type: "Sphere" });
  ctx.fill();

  ctx.strokeStyle = "rgba(200, 230, 255, 0.10)";
  ctx.lineWidth = 0.6;
  ctx.beginPath();
  path(graticule);
  ctx.stroke();

  for (const f of world.features) {
    const n = byPlace.get(f.properties.name)?.length ?? 0;
    ctx.beginPath();
    path(f);
    if (n) {
      const heat = 0.35 + 0.65 * Math.sqrt(n / maxCount);
      // More news, warmer: fresh green through to sunlit gold.
      ctx.fillStyle = `rgb(${Math.round(111 + 144 * heat)}, ${Math.round(191 + 18 * heat)}, ${Math.round(90 + 12 * heat)})`;
    } else {
      ctx.fillStyle = "#3f7a48";
    }
    if (f.properties.name === selected) ctx.fillStyle = "#5ee7ff";
    ctx.fill();
    ctx.strokeStyle = "rgba(18, 48, 28, 0.7)";
    ctx.lineWidth = 0.5;
    ctx.stroke();
  }

  // Pulses: rings out of each country with news; fresher news pulses faster and brighter.
  for (const [name, stories] of byPlace) {
    const at = world.where[name];
    if (!at || !facing(at)) continue;
    const [x, y] = projection(at);
    const fresh = Math.max(0, 1 - (Date.now() - Date.parse(stories[0].published ?? 0)) / DAY_MS);
    const size = 0.5 + Math.sqrt(stories.length / maxCount);
    const period = 3200 - 1800 * fresh;
    for (let k = 0; k < 2; k++) {
      const t = reduceMotion ? 0.35 : ((now + k * period * 0.5 + name.length * 97) % period) / period;
      ctx.beginPath();
      ctx.arc(x, y, 2 + t * radius * 0.09 * size, 0, 2 * Math.PI);
      ctx.strokeStyle = `rgba(${fresh > 0.9 ? 255 : 140}, ${fresh > 0.9 ? 255 : 235}, 255, ${(1 - t) * (0.45 + 0.55 * fresh)})`;
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(x, y, 2 + 2 * size, 0, 2 * Math.PI);
    ctx.fillStyle = "#fff";
    ctx.fill();
  }

  // Rim light so the globe reads as a ball.
  const rim = ctx.createRadialGradient(cx, cy, radius * 0.75, cx, cy, radius);
  rim.addColorStop(0, "rgba(0, 0, 0, 0)");
  rim.addColorStop(1, "rgba(0, 0, 20, 0.45)");
  ctx.fillStyle = rim;
  ctx.beginPath();
  path({ type: "Sphere" });
  ctx.fill();
}

// Ease the rotation towards a country, taking the short way round.
function turnTo(at) {
  target = [-at[0], -at[1] * 0.7, 0];
}

function step(now, dt) {
  if (target) {
    let dl = target[0] - rotation[0];
    dl = ((dl + 540) % 360) - 180;
    const dp = target[1] - rotation[1];
    const k = reduceMotion ? 1 : Math.min(1, dt * 0.004);
    rotation = [rotation[0] + dl * k, rotation[1] + dp * k, 0];
    if (Math.abs(dl) < 0.1 && Math.abs(dp) < 0.1) target = null;
  } else if (!dragging && !reduceMotion && now - lastTouch > IDLE_MS / 3) {
    rotation = [rotation[0] + dt * 0.006, rotation[1], 0];
  }
}

let last = performance.now();
function frame(now) {
  step(now, Math.min(now - last, 64));
  last = now;
  draw(now);
  requestAnimationFrame(frame);
}

function showCard(name, story, { pinned = false } = {}) {
  const stories = byPlace.get(name) ?? [];
  $("card").hidden = false;
  $("cardImg").src = story.image;
  $("cardImg").alt = story.title;
  $("cardImg").referrerPolicy = "no-referrer";
  $("cardLink").href = `./?s=${story.id}`;
  $("cardPlace").textContent = label(name);
  $("cardMeta").textContent = `${story.source} · ${story.published ? ago(story.published) : ""}`;
  $("cardMore").replaceChildren();
  if (stories.length > 1) {
    const a = Object.assign(document.createElement("a"), { href: `map.html?p=${encodeURIComponent(name)}`, textContent: `See all ${stories.length} photos from ${label(name)} →` });
    $("cardMore").append(a);
  }
  $("cardClose").hidden = !pinned;
}

// The tour: newest photos first, one country at a time.
function nextStop() {
  if (performance.now() - lastTouch < IDLE_MS || !tour.length) return;
  tourAt = (tourAt + 1) % tour.length;
  const s = tour[tourAt];
  selected = null;
  turnTo(world.where[s.place]);
  showCard(s.place, s);
}

// Dragging spins the globe; a tap (little movement) picks the country under the finger.
let dragging = false;
let start = null;
canvas.addEventListener("pointerdown", (e) => {
  dragging = true;
  target = null;
  lastTouch = performance.now();
  start = { x: e.clientX, y: e.clientY, rot: rotation.slice(), moved: false };
  canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener("pointermove", (e) => {
  if (!dragging) return;
  const dx = e.clientX - start.x;
  const dy = e.clientY - start.y;
  if (Math.abs(dx) + Math.abs(dy) > 4) start.moved = true;
  const k = 90 / radius;
  rotation = [start.rot[0] + dx * k, Math.max(-80, Math.min(80, start.rot[1] - dy * k)), 0];
  lastTouch = performance.now();
});
canvas.addEventListener("pointerup", (e) => {
  dragging = false;
  lastTouch = performance.now();
  if (start?.moved) return;
  const at = projection.invert([e.clientX, e.clientY]);
  if (!at || d3.geoDistance(at, [-rotation[0], -rotation[1]]) > Math.PI / 2) return;
  const hit = world.features.find((f) => d3.geoContains(f, at));
  const name = hit?.properties.name;
  if (name && byPlace.has(name)) {
    selected = name;
    turnTo(world.where[name]);
    showCard(name, byPlace.get(name)[0], { pinned: true });
    $("hint").hidden = true;
  } else {
    selected = null;
    $("card").hidden = true;
  }
});
$("cardClose").onclick = () => {
  selected = null;
  $("card").hidden = true;
  lastTouch = -Infinity;
};

async function load() {
  const [geo, news] = await Promise.all([
    fetch("map/globe.json").then((r) => r.json()),
    fetch("data/news.json", { cache: "no-cache" }).then((r) => r.json()),
  ]);
  world = geo;
  world.where = Object.fromEntries(geo.features.map((f) => [f.properties.name, f.properties.at]));
  byPlace = new Map();
  const placed = (news.stories ?? [])
    .filter((s) => s.place && s.image && world.where[s.place])
    .sort((a, b) => (b.published ?? "").localeCompare(a.published ?? ""));
  for (const s of placed) {
    if (!byPlace.has(s.place)) byPlace.set(s.place, []);
    byPlace.get(s.place).push(s);
  }
  maxCount = Math.max(1, ...[...byPlace.values()].map((v) => v.length));
  // One stop per country, newest first.
  tour = [...byPlace.values()].map((v) => v[0]).sort((a, b) => (b.published ?? "").localeCompare(a.published ?? "")).slice(0, 24);
  $("stats").textContent = `${placed.length} photos · ${byPlace.size} countries · live`;
}

resize();
addEventListener("resize", resize);
load()
  .then(() => {
    requestAnimationFrame(frame);
    nextStop();
    setInterval(nextStop, TOUR_MS);
    setInterval(() => load().catch(() => {}), 5 * 60 * 1000);
  })
  .catch((e) => {
    console.error("Could not draw the globe", e);
    $("empty").hidden = false;
  });
