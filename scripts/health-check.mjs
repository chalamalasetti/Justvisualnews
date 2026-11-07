// Checks that every link the Health tab shows by hand (the MedlinePlus topic
// pages and the "what to watch for" sources in public/health-lib.js) still
// opens. Run in CI: node scripts/health-check.mjs. Informational only.

import { CONDITIONS, SEASONS } from "../public/health-lib.js";

const UA = "JustVisualNews/1.0 (+https://justvisualnews.vercel.app/about.html)";
const links = new Set([...Object.values(SEASONS).map((s) => s.src)]);
for (const c of Object.values(CONDITIONS)) {
  links.add(c.medline);
  for (const w of c.watch) links.add(w.src);
}

const bad = [];
const list = [...links].sort();
let next = 0;
await Promise.all(Array.from({ length: 4 }, async () => {
  while (next < list.length) {
    const url = list[next++];
    let status = 0;
    let final = url;
    try {
      const res = await fetch(url, { headers: { "user-agent": UA }, redirect: "follow", signal: AbortSignal.timeout(20000) });
      status = res.status;
      final = res.url;
      await res.body?.cancel();
    } catch (e) {
      status = e.name;
    }
    const moved = final !== url ? ` -> ${final}` : "";
    console.log(`${status} ${url}${moved}`);
    if (status !== 200) bad.push(`${status} ${url}`);
  }
}));
console.log(`\n${list.length} links, ${bad.length} not OK${bad.length ? `:\n${bad.join("\n")}` : ""}`);
process.exitCode = bad.length ? 1 : 0;
