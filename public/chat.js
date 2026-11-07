// "Ask the news": a chat bubble in the bottom-right corner. Readers ask about a
// place, a person or a topic and get today's matching stories back, each linked
// to its outlet. Answers come from chat-lib.js over the site's own data, so it is
// free to run and never makes things up.

import { buildIndex, reply, replyAbout, FEEDBACK_CHIPS, FEEDBACK_START } from "./chat-lib.js";
import { checkFeedback, MAX_FEEDBACK } from "./feedback-lib.js";

const TEASED = "chatTeased";
let index = null;
let loading = null;
// While set, the next message typed is a feedback note of this kind.
let noteKind = null;
// A note the reader already typed in full, waiting for its kind.
let draft = null;
const CANCEL = "✖️ Never mind";

function el(tag, props = {}, children = []) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter((c) => c != null && c !== false));
  return node;
}

async function json(url) {
  try {
    const res = await fetch(url, { cache: "no-cache" });
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}

const loadIndex = () => (loading ??= Promise.all([json("data/briefing.json"), json("data/news.json")]).then(([b, n]) => (index = buildIndex(b, n))));

const fab = el("button", { type: "button", className: "chat-fab", ariaLabel: "Ask the news: chat about today's stories", title: "Ask the news" }, [
  el("span", { className: "chat-fab-ico", ariaHidden: "true", textContent: "💬" }),
  el("span", { className: "chat-fab-spark", ariaHidden: "true", textContent: "✨" }),
]);
fab.setAttribute("aria-expanded", "false");
fab.setAttribute("aria-controls", "chatPanel");

const log = el("div", { className: "chat-log", role: "log", ariaLive: "polite" });
const chips = el("div", { className: "chat-chips" });
const input = el("input", { type: "text", className: "chat-input", placeholder: "Ask about a place, person or topic…", ariaLabel: "Ask about today's news", enterKeyHint: "send", maxLength: 120, autocomplete: "off" });
const send = el("button", { type: "submit", className: "chat-send", ariaLabel: "Send", textContent: "➤" });
const form = el("form", { className: "chat-form" }, [input, send]);
const close = el("button", { type: "button", className: "chat-close", ariaLabel: "Close chat", textContent: "×" });
const panel = el("section", { className: "chat-panel", id: "chatPanel", ariaLabel: "Ask the news", hidden: true }, [
  el("header", { className: "chat-head" }, [
    el("span", { className: "chat-avatar", ariaHidden: "true", textContent: "🗞️" }),
    el("div", {}, [el("b", { textContent: "Ask the news" }), el("span", { textContent: "today's stories · with sources" })]),
    close,
  ]),
  log,
  chips,
  form,
  el("p", { className: "chat-foot", textContent: "Searches today's stories on this site and links every answer to its outlet. Not an AI, so it won't guess. Feedback is anonymous." }),
]);

function bubble(who, children) {
  const b = el("div", { className: `chat-msg ${who}` }, children);
  log.append(b);
  // Long answers are read from the top, so scroll to where the reply starts.
  log.scrollTop = who === "bot" && b.offsetHeight > log.clientHeight * 0.7 ? b.offsetTop - 12 : log.scrollHeight;
  return b;
}

function cardNode(c) {
  const img = c.image ? el("img", { src: c.image, alt: "", loading: "lazy", decoding: "async" }) : null;
  if (img) {
    img.referrerPolicy = "no-referrer";
    img.onerror = () => img.remove();
  }
  const ext = /^https?:/.test(c.link);
  return el("article", { className: "chat-card" }, [
    img && el("a", { className: "chat-card-photo", href: c.link, target: ext ? "_blank" : "", rel: "noopener", tabIndex: -1, ariaHidden: "true" }, [img]),
    el("div", { className: "chat-card-body" }, [
      c.meta ? el("p", { className: "chat-card-meta", textContent: c.meta }) : null,
      el("a", { className: "chat-card-title", href: c.link, target: ext ? "_blank" : "", rel: "noopener", textContent: c.title }),
      ...c.lines.map((l) =>
        el("p", { className: "chat-line" }, [
          l.label ? el("b", { textContent: `${l.label}: ` }) : null,
          l.text,
          l.link ? " " : null,
          l.link ? el("a", { href: l.link, target: "_blank", rel: "noopener", className: "chat-attr", textContent: `(${l.linkText ?? "source"})` }) : null,
        ]),
      ),
      c.sources.length > 1 || c.explainer
        ? el("p", { className: "chat-card-src" }, [
            ...c.sources.flatMap((s, i) => [i ? " · " : "", el("a", { href: s.link, target: "_blank", rel: "noopener", textContent: s.source })]),
            c.explainer ? el("a", { className: "chat-attr", href: c.explainer, textContent: " · full explainer ↗" }) : null,
          ])
        : null,
    ]),
  ]);
}

function showChips(list) {
  chips.replaceChildren(
    ...list.map((label) => {
      const b = el("button", { type: "button", className: "chat-chip", textContent: label });
      b.onclick = () => ask(label);
      return b;
    }),
  );
}

async function respond(make) {
  const typing = bubble("bot typing", [el("span"), el("span"), el("span")]);
  typing.ariaLabel = "Typing";
  chips.replaceChildren();
  await loadIndex();
  // A short pause reads as a reply rather than a page refresh.
  await new Promise((r) => setTimeout(r, 380));
  const out = make(index);
  typing.remove();
  draft = out.note ?? null;
  // Chips first: they change the log's height, which the scroll position depends on.
  showChips(out.chips);
  bubble("bot", [el("p", { textContent: out.text }), ...out.cards.map(cardNode)]);
}

function say(text, chipList = []) {
  showChips(chipList);
  bubble("bot", [el("p", { textContent: text })]);
}

function startNote(kind) {
  noteKind = kind;
  input.maxLength = MAX_FEEDBACK;
  input.placeholder = "Type your feedback…";
  if (draft) {
    const text = draft;
    draft = null;
    return sendNote(text);
  }
  say("got it ✍️ tell me in a line or two. It's anonymous, so please leave out names, emails, phone numbers or anything personal.", [CANCEL]);
  if (matchMedia("(pointer: fine)").matches) input.focus();
}

function endNote() {
  noteKind = null;
  input.maxLength = 120;
  input.placeholder = "Ask about a place, person or topic…";
}

async function sendNote(text) {
  const checked = checkFeedback(text);
  if (!checked.ok) {
    if (checked.reason === "short") return say("can you say a bit more? 🙏", [CANCEL]);
    return say(`that looks like it has ${checked.found[0]} in it 🙈 I can't keep personal details, so try again without it?`, [CANCEL]);
  }
  const kind = noteKind;
  endNote();
  let status = 0;
  try {
    const res = await fetch("api/feedback", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ area: "chat", kind, text: checked.text, page: location.pathname }) });
    status = res.ok ? ((await res.json()).enabled === false ? 0 : 200) : res.status;
  } catch {}
  if (status === 200) return say("thank you 🫶 sent, anonymously. Notes are read every day and the good ideas get built.", ["🔥 What's the biggest story?", FEEDBACK_START]);
  if (status === 422) return say("that looks like it has personal details in it 🙈 so I didn't keep it. Try again without them?", Object.keys(FEEDBACK_CHIPS));
  if (status === 429) return say("you've sent a lot of feedback today, thank you! 🙏 try again tomorrow.", SUGGESTED);
  say("hmm, that didn't send 😕 try again in a bit?", [FEEDBACK_START]);
}

const SUGGESTED = ["🔥 What's the biggest story?", "🌱 Good news only", "🎲 Surprise me", "💬 Give me a conversation starter", FEEDBACK_START];

function ask(text) {
  const q = text.trim();
  if (!q) return;
  bubble("me", [el("p", { textContent: q })]);
  if (q === CANCEL) {
    endNote();
    draft = null;
    return say("no worries 👍 ask me anything about today's news.", SUGGESTED);
  }
  if (FEEDBACK_CHIPS[q]) return startNote(FEEDBACK_CHIPS[q]);
  if (noteKind) return sendNote(q);
  respond((idx) => reply(q, idx));
}

function open(state = true) {
  panel.hidden = !state;
  fab.setAttribute("aria-expanded", String(state));
  fab.classList.toggle("open", state);
  document.querySelector(".chat-teaser")?.remove();
  if (state) {
    loadIndex();
    if (!log.childNodes.length) {
      bubble("bot", [el("p", { textContent: "hey 👋 I know everything in today's news on this site. Ask me about anything, or tap one of these:" })]);
      showChips(SUGGESTED);
    }
    if (matchMedia("(pointer: fine)").matches) input.focus();
  } else fab.focus();
}

fab.onclick = () => open(panel.hidden);
close.onclick = () => open(false);
panel.addEventListener("keydown", (e) => {
  if (e.key === "Escape") open(false);
});
form.onsubmit = (e) => {
  e.preventDefault();
  ask(input.value);
  input.value = "";
};

// "Ask the chat" on a briefing card's conversation starter.
addEventListener("chat-ask", (e) => {
  open(true);
  bubble("me", [el("p", { textContent: `Tell me about "${e.detail.title}"` })]);
  respond((idx) => replyAbout(e.detail.id, idx));
});

document.body.append(panel, fab);

// One gentle hint, the first time only.
try {
  if (!localStorage.getItem(TEASED)) {
    localStorage.setItem(TEASED, "1");
    setTimeout(() => {
      if (!panel.hidden) return;
      const tip = el("button", { type: "button", className: "chat-teaser", textContent: "psst 👀 ask me about today's news" });
      tip.onclick = () => open(true);
      document.body.append(tip);
      setTimeout(() => tip.remove(), 7000);
    }, 4000);
  }
} catch {}
