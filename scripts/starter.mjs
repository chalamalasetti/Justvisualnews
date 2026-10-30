// "Conversation starter" for each briefing event: one useful, sourced fact and one
// open question to talk about. Built without paid AI: the fact is a sentence an
// outlet (or Wikipedia) actually wrote, and the question comes from topic rules.

import { cleanSummary } from "./briefing.mjs";

const FACT_MIN = 45;
const FACT_MAX = 240;
// Hedged sentences go under "What remains uncertain"; a starter fact should be settled.
// "may" only in lower case, so the month of May doesn't count.
const HEDGE = /\b(unclear|not (?:yet )?(?:known|clear|confirmed)|unconfirmed|alleged(?:ly)?|reportedly|suspected|could|might|likely|claims?)\b/i;
const hedged = (s) => HEDGE.test(s) || /\bmay\b/.test(s);
const NUMBER = /\d/;
const sentencesOf = (text) =>
  String(text ?? "")
    .split(/(?<=[.!?]["'’”)]*)\s+(?=["“‘(]?\p{Lu})/u)
    .map((s) => s.replace(/\s*(Continue reading|Read more)\b.*$/i, "").trim())
    .filter(Boolean);
const norm = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

// Every sentence we could quote, with where it came from.
function candidates(item) {
  const out = [];
  const add = (text, source, link, from) => {
    for (const raw of sentencesOf(text)) {
      const sentence = raw.replace(/\.?$/, ".");
      if (sentence.length < FACT_MIN || sentence.length > FACT_MAX || hedged(sentence) || /\?$/.test(raw)) continue;
      if (out.some((c) => norm(c.text) === norm(sentence))) continue;
      out.push({ text: sentence, source, link, from });
    }
  };
  const members = item.members ?? [];
  for (const m of members) add(cleanSummary(m.summary, m.title), m.source, m.link, "outlet");
  for (const r of item.reports ?? []) if (r.text) add(r.text, r.source, r.link, "outlet");
  if (item.summary && item.summarySource) add(item.summary, item.summarySource.source, item.summarySource.link, "outlet");
  if (item.background?.text) add(item.background.text, `Wikipedia: ${item.background.topic}`, item.background.link, "background");
  return out;
}

// A fact worth repeating: a number from the reporting beats context from
// Wikipedia, which beats a plain line the card already shows as its summary.
export function pickFact(item) {
  const shown = new Set(sentencesOf(item.summary).map((s) => norm(s.replace(/\.?$/, "."))));
  const score = (c) =>
    (NUMBER.test(c.text) && c.from === "outlet" ? 4 : 0) +
    (c.from === "background" ? 3 : 0) +
    (shown.has(norm(c.text)) ? -2 : 1) +
    (c.text.length >= 70 && c.text.length <= 200 ? 1 : 0);
  const ranked = candidates(item)
    .map((c, i) => ({ c, s: score(c), i }))
    .sort((a, b) => b.s - a.s || a.i - b.i);
  const best = ranked[0]?.c;
  return best ? { text: best.text, source: best.source, link: best.link } : null;
}

// Open questions by topic, worded so they stay fair for any story they match.
// {p} becomes " in <place>" when the event has one.
const QUESTIONS = [
  [/\b(ceasefire|truce|peace talks?|peace deal|hostages?)\b/i, ["What would it take for a ceasefire{p} to actually hold?", "Who has the most to lose if these talks fail, and who has the most to gain?"]],
  [/\b(war|missiles?|drones?|airstrikes?|troops|invasion|shelling|bombing|offensive|military)\b/i, ["Which country outside the fighting has the most power to change how it ends?", "How should ordinary people far away decide what they owe the civilians caught up{p}?"]],
  [/\b(election|elections|vote|voters|polls?|ballot|referendum|runoff|candidate)\b/i, ["If this vote were happening where you live, which issue would decide it for you?", "What makes people trust, or doubt, an election result?"]],
  [/\b(earthquake|flood(?:s|ing)?|hurricane|typhoon|cyclone|storm|wildfires?|tsunami|landslide|drought|heatwave|eruption)\b/i, ["If this happened where you live, how ready would your town be?", "Who should pay to rebuild after a disaster like this: governments, insurers or the people living there?"]],
  [/\b(interest rates?|central bank|federal reserve|fed|inflation|recession|gdp)\b/i, ["Who wins and who loses when borrowing gets cheaper or dearer?", "Where in your own spending do you feel prices change first?"]],
  [/\b(tariffs?|trade war|trade deal|sanctions?|exports?|imports?)\b/i, ["Would you pay more for things made in your own country? How much more?", "Do trade penalties change a government's mind, or mostly hurt ordinary people?"]],
  [/\b(oil|gas|opec|energy prices?|fuel)\b/i, ["How high would energy prices have to go before you changed how you travel or heat your home?"]],
  [/\b(stocks?|shares|markets?|wall street|dow|nasdaq|ftse|investors?)\b/i, ["Should everyday savers pay attention to market swings like this, or tune them out?"]],
  [/\b(layoffs?|job cuts?|jobs|unemployment|strike|strikes|workers|union)\b/i, ["When workers strike, whose side do you instinctively take, and why?", "What makes a job feel secure these days?"]],
  [/\b(ai|artificial intelligence|chatbots?|openai|chatgpt|gemini|anthropic)\b/i, ["What's one task you'd happily hand to AI, and one you never would?", "Who should write the rules for AI: companies, governments or users?"]],
  [/\b(hack|hackers|cyber ?attack|data breach|ransomware)\b/i, ["What would you change about how you protect your own data after reading this?"]],
  [/\b(climate|emissions|cop\d*|net zero|carbon|global warming)\b/i, ["What trade-off would you accept to cut emissions faster?", "Whose job is it to act first on climate: governments, companies or each of us?"]],
  [/\b(outbreak|virus|pandemic|vaccines?|disease|cancer|hospital|nhs|health)\b/i, ["Who should decide how scarce health care is shared out?", "What would make you trust health advice more?"]],
  [/\b(court|judge|ruling|trial|supreme court|lawsuit|verdict|convicted|sentenced)\b/i, ["Should a question like this be settled by judges or by voters?", "Does this outcome feel fair to you? What would change your mind?"]],
  [/\b(protests?|protesters|demonstrat\w+|riots?|unrest)\b/i, ["When do protests change minds, and when do they harden them?"]],
  [/\b(migrants?|refugees?|asylum|border|deportation)\b/i, ["What should a fair migration system weigh most?"]],
  [/\b(nasa|rocket|spacecraft|mars|moon|asteroid|telescope|satellite|orbit)\b/i, ["Is money spent on space worth it next to problems here on Earth?", "What would you most want a mission like this to find?"]],
  [/\b(species|wildlife|extinct\w*|forest|ocean|biodiversity|pollution)\b/i, ["What's one place near you that this story makes you want to protect?"]],
  [/\b(president|prime minister|government|parliament|congress|minister|senate|budget|policy|law)\b/i, ["If you could ask the people in charge{p} one question about this, what would it be?", "Who will feel this decision first, and will they get a say?"]],
];

const CATEGORY_QUESTIONS = {
  business: ["Who feels this first: shoppers, workers or investors?"],
  tech: ["Would this change how you use your phone or apps? Why or why not?"],
  science: ["What question would you want researchers to answer next?"],
  nature: ["What's one place near you that this story makes you want to protect?"],
  sport: ["Is this a one-off, or the start of something bigger?"],
  culture: ["Why do you think this caught so many people's attention?"],
  travel: ["Would this change where you'd want to go next?"],
  food: ["Would this change what ends up on your plate?"],
};

// Same event, same question all day (so friends see the same one), picked by its id.
const hash = (s) => [...String(s)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
const pick = (list, id) => list[hash(id) % list.length];

export function pickQuestion(item) {
  const text = `${item.title} ${(item.sources ?? []).map((s) => s.title).join(" ")}`;
  const where = item.place ? ` in ${item.place}` : "";
  for (const [re, list] of QUESTIONS) if (re.test(text)) return pick(list, item.id).replace("{p}", where);
  if (CATEGORY_QUESTIONS[item.category]) return pick(CATEGORY_QUESTIONS[item.category], item.id);
  if ((item.sourceCount ?? 0) > 1) return `${item.sourceCount} outlets cover this. What would you still want to know that none of them answers?`;
  return "What's the one detail here you'd want to check before sharing it?";
}

export function conversationStarter(item) {
  const fact = pickFact(item);
  return fact ? { fact, question: pickQuestion(item) } : { question: pickQuestion(item) };
}

export function addStarters(items) {
  for (const item of items) item.starter = conversationStarter(item);
}
