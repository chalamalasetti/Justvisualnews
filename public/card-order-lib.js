// The order a reader has put the home page feature cards in, kept in
// localStorage ("cardOrder") as a list of card keys. Pure helpers, so the
// rules about new and retired cards can be tested without a browser.

export const KEY = "cardOrder";

// A card's key comes from its colour class, so "feature f-play" is "play".
const SKIP = new Set(["ico", "txt", "new"]);
export const cardKey = (classes) => {
  for (const c of classes) {
    const m = /^f-(.+)$/.exec(c);
    if (m && !SKIP.has(m[1])) return m[1];
  }
  return null;
};

// Lay out today's cards (in the page's own order) using what the reader saved.
// Cards that were retired drop out. A card the reader has never seen goes
// where the page puts it: right after the card that comes before it by
// default, or first if it leads the page, so new features still get noticed.
export function arrange(defaults, saved) {
  if (!Array.isArray(saved) || !saved.length) return [...defaults];
  const known = new Set(defaults);
  const out = saved.filter((k, i) => known.has(k) && saved.indexOf(k) === i);
  const placed = new Set(out);
  defaults.forEach((k, i) => {
    if (placed.has(k)) return;
    let at = 0;
    for (let j = i - 1; j >= 0; j--) {
      const prev = out.indexOf(defaults[j]);
      if (prev >= 0) {
        at = prev + 1;
        break;
      }
    }
    out.splice(at, 0, k);
    placed.add(k);
  });
  return out;
}

// Move one card earlier (-1) or later (+1), stopping at the ends.
export function move(order, key, delta) {
  const from = order.indexOf(key);
  const to = from + delta;
  if (from < 0 || to < 0 || to >= order.length) return order;
  const out = [...order];
  out.splice(from, 1);
  out.splice(to, 0, key);
  return out;
}

export const sameOrder = (a, b) => a.length === b.length && a.every((k, i) => k === b[i]);

export function loadOrder(storage) {
  try {
    const v = JSON.parse(storage.getItem(KEY) || "null");
    return Array.isArray(v) ? v.filter((k) => typeof k === "string") : null;
  } catch {
    return null;
  }
}

// Saving the default order clears the key, so later changes to the page's
// order reach readers who never rearranged anything.
export function saveOrder(storage, order, defaults) {
  try {
    if (!order || sameOrder(order, defaults)) storage.removeItem(KEY);
    else storage.setItem(KEY, JSON.stringify(order));
  } catch {}
}
