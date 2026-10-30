// "Was this useful?" under the finished briefing: one tap, once a day, and on
// "Not really" an optional reason. Answers are counted by api/feedback.js.

const KEY = "briefingFeedback";
const REASONS = [
  ["too-long", "Too long"],
  ["missed-story", "Missed a big story"],
  ["not-my-topics", "Not my topics"],
  ["hard-to-follow", "Hard to follow"],
  ["too-gloomy", "Too gloomy"],
  ["more-pictures", "Want more pictures"],
];

const today = () => new Date().toISOString().slice(0, 10);

function answeredToday() {
  try {
    return localStorage.getItem(KEY) === today();
  } catch {
    return false;
  }
}

function send(body) {
  try {
    localStorage.setItem(KEY, today());
  } catch {}
  return fetch("api/feedback", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), keepalive: true }).catch(() => {});
}

function chip(text, onclick) {
  return Object.assign(document.createElement("button"), { type: "button", className: "chip", textContent: text, onclick });
}

// The row for the "You're caught up" panel.
export function feedbackRow() {
  const row = document.createElement("div");
  row.className = "brief-feedback";
  const thanks = (msg) => row.replaceChildren(Object.assign(document.createElement("p"), { className: "brief-muted", textContent: msg }));
  if (answeredToday()) {
    thanks("Thanks for telling us how today's briefing went.");
    return row;
  }
  const ask = Object.assign(document.createElement("p"), { textContent: "Was this briefing useful?" });
  const buttons = document.createElement("p");
  buttons.className = "brief-actions";
  buttons.append(
    chip("👍 Yes", () => {
      send({ useful: true });
      thanks("Thank you! See you tomorrow.");
    }),
    chip("👎 Not really", () => {
      // Count the "no" now; the reason is a bonus if they give one.
      send({ useful: false });
      const why = document.createElement("p");
      why.className = "brief-actions";
      why.append(
        ...REASONS.map(([id, label]) =>
          chip(label, () => {
            fetch("api/feedback", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ useful: false, reason: id, reasonOnly: true }) }).catch(() => {});
            thanks("Thanks, that helps us make it better.");
          }),
        ),
      );
      row.replaceChildren(Object.assign(document.createElement("p"), { textContent: "Sorry about that. What would make it better?" }), why);
    }),
  );
  row.append(ask, buttons);
  // Hidden until we know the counter is switched on.
  row.hidden = true;
  fetch("api/feedback")
    .then((r) => r.json())
    .then((v) => (row.hidden = !v.enabled))
    .catch(() => {});
  return row;
}
