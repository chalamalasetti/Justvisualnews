// Hearts on photos and the "Photo of the day" row. Talks to /api/vote; if the
// vote database isn't connected (or this is the local app) everything stays hidden.

const heart = document.getElementById("heart");
const potd = document.getElementById("potd");
const potdRow = document.getElementById("potdRow");

let enabled = false;
let counts = new Map();
let current = null;
let mine = new Set();
try {
  mine = new Set(JSON.parse(localStorage.getItem("hearts") || "[]"));
} catch {}

function paint() {
  if (!enabled || !current) return;
  const n = counts.get(current.id) ?? 0;
  heart.hidden = false;
  heart.textContent = `${mine.has(current.id) ? "♥" : "♡"} ${n || ""}`.trim();
  heart.setAttribute("aria-pressed", String(mine.has(current.id)));
}

// Called by the viewer each time it shows a story.
export function showVotes(story) {
  current = story;
  paint();
}

heart.onclick = async () => {
  if (!current || mine.has(current.id)) return;
  const id = current.id;
  mine.add(id);
  counts.set(id, (counts.get(id) ?? 0) + 1);
  paint();
  heart.classList.remove("pop");
  void heart.offsetWidth;
  heart.classList.add("pop");
  try {
    localStorage.setItem("hearts", JSON.stringify([...mine].slice(-500)));
  } catch {}
  try {
    const r = await (await fetch(`api/vote?id=${id}`, { method: "POST" })).json();
    if (r.n) counts.set(id, r.n);
    paint();
  } catch {}
};

// Loads today's counts and, when people have voted, shows the three most-loved photos.
export async function loadVotes(stories, open) {
  try {
    const res = await fetch("api/vote", { cache: "no-cache" });
    const data = await res.json();
    enabled = Boolean(data.enabled);
    counts = new Map((data.top ?? []).map((t) => [t.id, t.n]));
  } catch {
    enabled = false;
  }
  paint();
  const byId = new Map(stories.map((s) => [s.id, s]));
  const top = [...counts].filter(([id, n]) => n > 0 && byId.has(id)).slice(0, 3);
  potd.hidden = !enabled || !top.length;
  potdRow.replaceChildren(
    ...top.map(([id, n], i) => {
      const s = byId.get(id);
      const img = Object.assign(document.createElement("img"), { src: s.image, alt: s.title, loading: "lazy" });
      img.referrerPolicy = "no-referrer";
      const b = Object.assign(document.createElement("button"), { type: "button", className: `potd-card${i === 0 ? " first" : ""}`, onclick: () => open(s) });
      const badge = Object.assign(document.createElement("span"), { className: "potd-n", textContent: `${["🥇", "🥈", "🥉"][i]} ♥ ${n}` });
      b.append(img, badge);
      return b;
    }),
  );
}
