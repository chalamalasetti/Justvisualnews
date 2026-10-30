// Gives each story its picture's main colour and shape, read from a small copy of
// the image at build time. The colour fills the tile while the photo loads and
// makes up the "mood of the world" strip; the shape stops the wall jumping as
// photos arrive.
//
// Colours carry over between builds (from the live site's news.json), so each
// build only downloads pictures it hasn't seen before.

import { readFile } from "node:fs/promises";
import sharp from "sharp";
import { siteOrigin } from "./seo.mjs";

const NEW_PER_BUILD = 160;
const CONCURRENCY = 10;
const IMAGE_TIMEOUT_MS = 8000;
const BUDGET_MS = 45000;
const MAX_BYTES = 6_000_000;
const UA = "JustVisualNews/0.1 (+https://github.com/chalamalasetti/Justvisualnews)";

const hex = ({ r, g, b }) => "#" + [r, g, b].map((n) => n.toString(16).padStart(2, "0")).join("");

// Main colour and height/width ratio of an image, from its bytes.
export async function describeImage(buf) {
  const img = sharp(buf, { failOn: "none" });
  const { width, height } = await img.metadata();
  const { dominant } = await img.resize(64, 64, { fit: "inside" }).stats();
  return { color: hex(dominant), ratio: width && height ? Math.round((height / width) * 1000) / 1000 : null };
}

// The last published news.json: from the live site, or locally the last file written.
export async function previousNews(outPath, offline) {
  const site = siteOrigin();
  let data = null;
  if (site && !offline) {
    try {
      const res = await fetch(`${site}/data/news.json`, { signal: AbortSignal.timeout(10000) });
      if (res.ok) data = await res.json();
    } catch {}
  }
  if (!data) {
    try {
      data = JSON.parse(await readFile(outPath, "utf8"));
    } catch {}
  }
  return data;
}

function previousLooks(data) {
  const looks = new Map();
  for (const s of data?.stories ?? []) if (s.color) looks.set(s.image, { color: s.color, ratio: s.ratio ?? null });
  return looks;
}

async function fetchImage(url) {
  const res = await fetch(url, { headers: { "user-agent": UA, accept: "image/*" }, signal: AbortSignal.timeout(IMAGE_TIMEOUT_MS) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  if (Number(res.headers.get("content-length")) > MAX_BYTES) throw new Error("too big");
  return Buffer.from(await res.arrayBuffer());
}

// Adds `color` (and `ratio` when known) to stories in place. Never throws.
export async function addLooks(stories, { outPath, offline = false, previous } = {}) {
  const known = previousLooks(previous === undefined ? await previousNews(outPath, offline) : previous);
  let reused = 0;
  for (const s of stories) {
    const look = known.get(s.image);
    if (look) {
      Object.assign(s, look.ratio ? look : { color: look.color });
      reused++;
    }
  }
  if (offline) return;

  const todo = stories.filter((s) => !s.color).slice(0, NEW_PER_BUILD);
  const deadline = Date.now() + BUDGET_MS;
  let added = 0;
  let next = 0;
  const failed = {};
  await Promise.all(
    Array.from({ length: CONCURRENCY }, async () => {
      while (next < todo.length && Date.now() < deadline) {
        const s = todo[next++];
        try {
          const look = await describeImage(await fetchImage(s.image));
          s.color = look.color;
          if (look.ratio) s.ratio = look.ratio;
          added++;
        } catch (e) {
          // No colour for this one; the tile just uses the plain placeholder.
          failed[s.source] = [...(failed[s.source] ?? []), e.message];
        }
      }
    }),
  );
  console.log(`colours: ${reused} reused, ${added} new, ${stories.filter((s) => !s.color).length} without`);
  // Pictures that won't download here usually won't load for readers either.
  for (const [source, errors] of Object.entries(failed)) {
    console.log(`colours: ${source} failed ${errors.length}× (${[...new Set(errors)].slice(0, 3).join(", ")})`);
  }
}
