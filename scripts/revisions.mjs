// Corrections notes: when a publisher changes the headline of a story we already
// showed, the story carries `revised` {at, was} so readers can see what changed.
// Notes stay for a day after the change, then drop off.

const KEEP_MS = 24 * 60 * 60 * 1000;

// Ignore changes that are only punctuation, quotes, spacing or case.
const norm = (t) => (t ?? "").toLowerCase().replace(/[\s"'‘’“”.,:;!?–—-]+/g, " ").trim();

// Compares with the last published stories (same id = same link). Returns how many changed this run.
export function markRevisions(stories, previous, now = Date.now()) {
  const before = new Map((previous?.stories ?? []).map((s) => [s.id, s]));
  let changed = 0;
  for (const s of stories) {
    const old = before.get(s.id);
    if (!old?.title) continue;
    if (norm(old.title) !== norm(s.title)) {
      s.revised = { at: new Date(now).toISOString(), was: old.title };
      changed++;
    } else if (old.revised && now - Date.parse(old.revised.at) < KEEP_MS && norm(old.revised.was) !== norm(s.title)) {
      s.revised = old.revised;
    }
  }
  return changed;
}
