// The brains of the "Ask the news" chat bubble. No AI and no server: it reads the
// same briefing.json and news.json the page shows, matches what the reader typed
// against today's stories, and answers in a friendly voice with every claim
// linked to the outlet that reported it. Pure functions, so they can be tested.

import { keywords } from "./follow.js";

const CATEGORY_WORDS = {
  world: ["world", "global", "international", "politics", "politic"],
  business: ["business", "money", "economy", "economic", "market", "finance", "stock", "stonks"],
  tech: ["tech", "technology", "gadget", "apps", "app", "phone", "internet"],
  science: ["science", "space", "research", "scientist"],
  sport: ["sport", "sports", "football", "soccer", "cricket", "tennis", "basketball", "nba", "nfl", "f1"],
  culture: ["culture", "entertainment", "movie", "film", "music", "celeb", "celebrity", "art", "tv", "showbiz"],
  nature: ["nature", "environment", "animal", "animals", "wildlife", "climate"],
  travel: ["travel", "trip", "holiday", "vacation"],
  food: ["food", "eat", "eating", "recipe", "cooking"],
};
const ICONS = { world: "🌍", business: "📈", tech: "💻", science: "🔭", sport: "⚽", nature: "🌿", culture: "🎭", travel: "✈️", food: "🍜", good: "🌱" };

// Chat filler that says nothing about the topic ("can you tell me about…").
const FILLER = new Set(
  "tell show give explain know anything something stuff thing things happening happened going today todays tonight rn right whats what's latest any some info information pls please plz can could you me about more lol bro fam bestie hey yo okay ok yeah yes nah like literally actually really very much want need find search look looking abt wanna gonna got dunno idk tho though rly doing done happen deal mean means rundown".split(" "),
);

const label = (cat) => `${ICONS[cat] ?? ""} ${cat ? cat[0].toUpperCase() + cat.slice(1) : ""}`.trim();
const pick = (list, random) => list[Math.floor(random() * list.length) % list.length];
const ago = (iso, now) => {
  if (!iso) return "";
  const mins = Math.round((now - Date.parse(iso)) / 60000);
  if (mins < 60) return `${Math.max(mins, 1)} min ago`;
  if (mins < 1440) return `${Math.round(mins / 60)} h ago`;
  return `${Math.round(mins / 1440)} d ago`;
};

export function buildIndex(briefing, news) {
  const items = briefing?.items ?? [];
  const events = [...items, ...(briefing?.extra ?? [])].map((e, i) => ({ ...e, n: i < items.length ? i + 1 : null }));
  const inEvents = new Set(events.flatMap((e) => e.storyIds ?? []));
  const stories = (news?.stories ?? []).filter((s) => s.title && s.link);
  return {
    events,
    stories,
    // Stories already folded into a briefing event aren't shown twice.
    loose: stories.filter((s) => !inEvents.has(s.id)),
    categories: news?.categories ?? [...new Set(stories.map((s) => s.category))],
    updated: briefing?.updated ?? news?.updated ?? null,
  };
}

// A card the chat UI draws: photo, headline linked to the outlet, then labelled lines.
export function eventCard(e, { detail = false } = {}) {
  const lead = e.sources?.[0];
  const lines = [];
  if (e.summary) lines.push({ text: e.summary, link: e.summarySource?.link, linkText: e.summarySource?.source });
  if (e.why) lines.push({ label: "Why it matters", text: e.why });
  if (detail && e.background) lines.push({ label: "Background", text: e.background.text, link: e.background.link, linkText: "Wikipedia" });
  if (detail && e.uncertain?.length) lines.push({ label: "Still unclear", text: e.uncertain[0].text, link: e.uncertain[0].link, linkText: e.uncertain[0].source });
  if (detail && e.starter?.question) {
    if (e.starter.fact) lines.push({ label: "Fun fact", text: e.starter.fact.text, link: e.starter.fact.link, linkText: e.starter.fact.source });
    lines.push({ label: "Talk about it", text: e.starter.question });
  }
  return {
    id: e.id,
    title: e.title,
    image: e.image,
    link: lead?.link ?? "#",
    meta: [e.n ? `#${e.n} today` : null, label(e.category), e.place, e.sourceCount > 1 ? `${e.sourceCount} outlets` : lead?.source].filter(Boolean).join(" · "),
    lines: detail ? lines : lines.slice(0, 1),
    sources: (e.sources ?? []).slice(0, detail ? 6 : 3).map((s) => ({ source: s.source, link: s.link })),
    explainer: `/e/${e.id}`,
  };
}

export const storyCard = (s) => ({
  id: s.id,
  title: s.title,
  image: s.image,
  link: s.link,
  meta: [label(s.category), s.place, s.source].filter(Boolean).join(" · "),
  lines: [],
  sources: [{ source: s.source, link: s.link }],
});

// keywords() skips words under three letters, but "AI", "UK" and "EU" are whole topics.
const SHORT = [[/\b(ai|a\.i\.)(?=\W|$)/gi, "ai"], [/\b(uk|u\.k\.|britain|united kingdom)(?=\W|$)/gi, "uk"], [/\beu\b/gi, "eu"], [/\bf1\b/gi, "f1"]];
export function terms(text) {
  const t = String(text ?? "");
  const short = SHORT.filter(([re]) => t.match(re)).map(([, to]) => to);
  return [...new Set([...keywords(t), ...short])];
}

// How many query words a text has: exact words count fully, and "ukrain" still
// finds "ukraine" (word starts, four letters or more).
const has = (words, q) => words.has(q) || (q.length >= 4 && [...words].some((w) => w.length >= 4 && (w.startsWith(q) || q.startsWith(w))));
const wordsOf = (...texts) => new Set(texts.flatMap((t) => terms(t)));

// Score each query word once: in the headline, place or topic counts 3, only in
// the summary or another outlet's headline counts 1.
function scoreOf(q, strong, weak) {
  let score = 0;
  let matched = 0;
  let headline = 0;
  for (const w of q) {
    if (has(strong, w)) (score += 3), matched++, headline++;
    else if (has(weak, w)) (score += 1), matched++;
  }
  return { score, matched, headline };
}

// Only the best-matching tier survives, so "ukraine talks" doesn't also list
// every story that merely says "talks".
function bestTier(list) {
  const top = Math.max(0, ...list.map((x) => x.matched));
  return list.filter((x) => x.matched === top && x.matched > 0);
}

export function search(index, query, { limit = 3 } = {}) {
  const q = terms(query).filter((w) => !FILLER.has(w));
  if (!q.length) return { words: [], events: [], stories: [] };
  const scoredEvents = index.events
    .map((e) => ({
      e,
      ...scoreOf(q, wordsOf(e.title, e.place, (e.keywords ?? []).join(" "), e.background?.topic), wordsOf(e.summary, ...(e.sources ?? []).flatMap((s) => [s.title, s.source]))),
    }))
    .filter((x) => x.headline > 0);
  const scoredStories = index.stories.map((s) => ({ s, ...scoreOf(q, wordsOf(s.title, s.place), wordsOf(s.source, s.category)) })).filter((x) => x.headline > 0);
  const best = Math.max(0, ...[...scoredEvents, ...scoredStories].map((x) => x.matched));
  const events = bestTier(scoredEvents)
    .filter((x) => x.matched === best)
    .sort((a, b) => b.score - a.score || (a.e.n ?? 99) - (b.e.n ?? 99) || (b.e.sourceCount ?? 1) - (a.e.sourceCount ?? 1))
    .slice(0, limit)
    .map((x) => x.e);
  const shown = new Set(events.flatMap((e) => e.storyIds ?? []));
  const stories = bestTier(scoredStories.filter((x) => !shown.has(x.s.id)))
    .filter((x) => x.matched === best)
    .sort((a, b) => b.score - a.score)
    .slice(0, events.length ? 2 : limit + 1)
    .map((x) => x.s);
  return { words: q, events, stories };
}

function categoryOf(query) {
  const words = String(query).toLowerCase().split(/[^\p{L}\p{N}]+/u);
  for (const [cat, list] of Object.entries(CATEGORY_WORDS)) if (words.some((w) => list.includes(w))) return cat;
  return null;
}

// Reader feedback: the chat asks what kind, then takes one short anonymous note.
export const FEEDBACK_CHIPS = { "💡 An idea": "idea", "🐞 Something's broken": "broken", "🧩 A missing story or source": "missing", "🎨 Looks or layout": "design", "💭 Something else": "other" };
export const FEEDBACK_START = "💌 Give feedback on the app";
const FEEDBACK_RE = /\b(feedback|feature request|report a (problem|bug|issue))\b|\b(bug|broken|not working|doesn'?t work|crash\w*|glitch\w*|slow|improve|idea|wish|suggest\w*|hate|love|annoying|confusing)\b.*\b(this|the|your|ur) (\w+ )?(site|app|website|chat|page)\b|\b(this|the|your|ur) (\w+ )?(site|app|website|chat|page)\b.*\b(is|keeps|should|could|needs?)\b.*\b(bug|broken|not working|crash\w*|glitch\w*|slow|better|add|show|have|fix\w*)\b/;

const SUGGEST = ["🔥 What's the biggest story?", "🌱 Good news only", "🎲 Surprise me", "💬 Give me a conversation starter"];

// Turn one message into an answer: { text, cards, chips }.
export function reply(message, index, { random = Math.random, now = Date.now() } = {}) {
  const raw = String(message ?? "").trim();
  const text = raw.toLowerCase().replace(/[’']/g, "'");
  const top = index.events.filter((e) => e.n);
  const answer = (t, cards = [], chips = SUGGEST) => ({ text: t, cards, chips });

  if (raw === FEEDBACK_START || FEEDBACK_RE.test(text)) {
    // A full sentence ("the map is slow on my phone") is kept as the note itself.
    const note = raw !== FEEDBACK_START && raw.split(/\s+/).length >= 5 ? raw : null;
    return { ...answer(note ? "ooh thanks 🙌 quick one, what kind of feedback is it?" : "ooh yes please 🙌 what's it about? I read every note, and the app gets better from them.", [], Object.keys(FEEDBACK_CHIPS)), feedback: true, note };
  }

  if (!index.events.length && !index.stories.length) {
    return answer("The news is still loading on my side 😅 give it a sec and try again.", [], []);
  }
  if (!raw || /^(help|\?|what can you do|how does this work|what are you)\b/.test(text)) {
    return answer(
      "I'm your news buddy for today ✨ Ask me about a place, a person or a topic (\"Ukraine\", \"AI\", \"football\"), say \"explain #2\" for the full story, or tap a chip below. Everything I say comes from today's stories on this site, with links to the outlets.",
    );
  }
  if (/^(hi+|hey+|hello|yo+|sup|hiya|wassup|what'?s up|heyy+|gm|good (morning|evening|afternoon))\b/.test(text) && text.split(/\s+/).length <= 3) {
    return answer(pick(["hey hey 👋 what do you wanna know about today?", "yo! 👋 ask me anything about today's news.", "hiii 👋 want the big stories, or something specific?"], random));
  }
  if (/^(thanks|thank you|ty|thx|tysm|ok thanks|cool|nice|love (it|this))\b/.test(text)) {
    return answer(pick(["anytime 🫶", "ofc! stay curious ✨", "glad that helped 🙌"], random));
  }

  if (/#?4 to #?6/.test(text)) return answer("next up 👇", top.slice(3, 6).map((e) => eventCard(e)), ["➡️ Explain #4", "📰 Show me #7 to #10"]);
  if (/#?7 to #?10/.test(text)) return answer("and the rest of the top 10 👇", top.slice(6, 10).map((e) => eventCard(e)), ["➡️ Explain #7", "💬 Give me a conversation starter"]);

  // "explain #3", "tell me more about 3", "number 2"
  const num = text.match(/(?:#|\bno\.?\s*|\bnumber\s+|\bstory\s+|^explain\s+|^more on\s+|about\s+#?)(\d{1,2})\b/);
  if (num) {
    const e = top[Number(num[1]) - 1];
    if (!e) return answer(`There are only ${top.length} stories in today's briefing, so pick 1 to ${top.length} 🙏`);
    return answer(`ok here's #${e.n}, explained 🧠`, [eventCard(e, { detail: true })], [`➡️ Explain #${e.n === top.length ? 1 : e.n + 1}`, "💬 Give me a conversation starter", "🔥 What's the biggest story?"]);
  }

  if (/\b(how many|stats|sources|outlets|where.*(news|stories) from|how (do|does) (this|it|you) work)\b/.test(text)) {
    const outlets = new Set(index.stories.map((s) => s.source));
    return answer(
      `Right now there are ${index.stories.length} photo stories from ${outlets.size} outlets (${[...outlets].slice(0, 6).join(", ")}${outlets.size > 6 ? "…" : ""}), grouped into ${top.length} big events for the briefing. Updated ${ago(index.updated, now)}, refreshed about every 30 min 🔁`,
      [],
      ["🔥 What's the biggest story?", "🧭 How do you pick stories?"],
    );
  }
  if (/how do you pick/.test(text)) {
    return answer("Stories that more outlets lead with rank higher, and each section gets its share so it isn't all one topic. The full method is on the About page 🧭", [{ title: "How we pick stories", link: "about.html", meta: "Sources, ranking, corrections", lines: [], sources: [] }]);
  }

  const searched = search(index, raw);
  const topical = searched.events.length + searched.stories.length > 0;

  if (/\b(conversation|starter|talk about|discuss|debate|discussion|icebreaker|ice breaker)\b/.test(text)) {
    const pool = (searched.events.length ? searched.events : top).filter((e) => e.starter?.question);
    const e = pool.length ? (searched.events.length ? pool[0] : pick(pool, random)) : null;
    if (!e) return answer("No conversation starters yet today, check back after the next refresh 🙏");
    const card = eventCard(e);
    card.lines = [
      e.starter.fact && { label: "Fact", text: e.starter.fact.text, link: e.starter.fact.link, linkText: e.starter.fact.source },
      { label: "Ask", text: e.starter.question },
    ].filter(Boolean);
    return answer(pick(["here's one to bring to the group chat 💬", "try this one at dinner 🍽️", "drop this in the group chat 👀"], random), [card], ["💬 Another starter", "🔥 What's the biggest story?"]);
  }

  if (/\b(good news|wholesome|happy|positive|uplifting|cheer me up|something nice|feel good)\b/.test(text)) {
    const good = index.stories.filter((s) => s.good);
    if (!good.length) return answer("No good-news stories in today's mix yet 🥲 but here's what everyone's covering:", top.slice(0, 2).map((e) => eventCard(e)));
    const chosen = [...good].sort(() => random() - 0.5).slice(0, 3);
    return answer(pick(["a little serotonin for you 🌱", "wholesome news incoming 🌼", "ok here's some good stuff ☀️"], random), chosen.map(storyCard), ["🌱 More good news", "🎲 Surprise me"]);
  }

  if (/\b(surprise|random|bored|anything|whatever|dealer'?s choice)\b/.test(text) && !topical) {
    const s = pick(index.stories.filter((s) => s.image), random);
    return answer(pick(["🎲 the dice have spoken:", "random pick, no skips 🎲", "here's one you might've scrolled past 👀"], random), [storyCard(s)], ["🎲 Surprise me again", "🌱 Good news only"]);
  }

  const cat = categoryOf(text);
  const leftover = searched.words.filter((w) => !Object.values(CATEGORY_WORDS).flat().includes(w));
  if (cat && !leftover.length) {
    const events = index.events.filter((e) => e.category === cat).slice(0, 3);
    const stories = index.loose.filter((s) => s.category === cat).slice(0, events.length ? 2 : 4);
    if (!events.length && !stories.length) return answer(`Nothing in ${cat} today, which is rare 🤔 try another section?`, [], index.categories.slice(0, 4).map((c) => `${ICONS[c] ?? ""} ${c}`.trim()));
    return answer(`${ICONS[cat] ?? ""} the latest in ${cat}:`.trim(), [...events.map((e) => eventCard(e)), ...stories.map(storyCard)]);
  }

  const wantsTop = /\b(top|biggest|main|headlines?|catch me up|tl;?dr|tldr|briefing|summary|summarise|summarize|what'?s (happening|going on|new|up)|the news)\b/.test(text);
  if (wantsTop && !topical) {
    return answer(
      pick(["ok so here's the tea ☕ the 3 biggest stories rn:", "the big 3 right now 👇", "speedrun of today 🏃 top 3:"], random),
      top.slice(0, 3).map((e) => eventCard(e)),
      ["➡️ Explain #1", "📰 Show me #4 to #6", "🌱 Good news only"],
    );
  }

  if (topical) {
    const n = searched.events.length + searched.stories.length;
    const why = /\bwhy\b/.test(text);
    const cards = [...searched.events.map((e, i) => eventCard(e, { detail: why && i === 0 })), ...searched.stories.map(storyCard)];
    const lead = searched.events[0];
    const opener = lead && lead.sourceCount > 2
      ? `found it 👀 ${lead.sourceCount} outlets are covering this one:`
      : pick([`found ${n} ${n === 1 ? "story" : "stories"} on that 👀`, `here's what today's news says 🔎`, `got you, ${n === 1 ? "one story" : `${n} stories`} 👇`], random);
    const chips = lead?.n ? [`➡️ Explain #${lead.n}`, "💬 Give me a conversation starter"] : ["🔥 What's the biggest story?", "🎲 Surprise me"];
    return answer(opener, cards, chips);
  }

  return answer(
    `hmm, nothing on "${raw.slice(0, 40)}" in today's stories 🫠 I only know what's on the site right now. Try a place, a name or a topic?`,
    [],
    ["🔥 What's the biggest story?", ...index.categories.slice(0, 3).map((c) => `${ICONS[c] ?? ""} ${c}`.trim())],
  );
}

// "Ask the chat" from a briefing card: the full story behind one event.
export function replyAbout(id, index) {
  const e = index.events.find((x) => x.id === id || x.storyIds?.includes(id));
  if (!e) return { text: "That one's left today's briefing already 🙈 ask me about it by name?", cards: [], chips: SUGGEST };
  return { text: "here's the full picture 🧠", cards: [eventCard(e, { detail: true })], chips: ["💬 Give me a conversation starter", "🔥 What's the biggest story?"] };
}
