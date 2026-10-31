// Notifications: an opt-in morning briefing at a time the reader picks, big
// breaking stories, and new photos on what they follow (api/push.js sends them;
// sw.js shows them). Nothing is asked until the reader taps the card and "Turn on".

import { loadFollows } from "./follow.js";
import { loadPlaces, placeLabel } from "./places-lib.js";
import { privateStorage } from "./private-storage.js";

const KEY = "briefingPush";
const $ = (id) => document.getElementById(id);
const card = $("remindCard");
const bell = $("bellBtn");
const bellDot = $("bellDot");
const state = $("remindState");
const sheet = $("remindSheet");
const form = $("remindForm");
const timeInput = $("remindTime");
const morningBox = $("remindMorning");
const breakingBox = $("remindBreaking");
const followsBox = $("remindFollows");
const followsNote = $("remindFollowsNote");
const maxSelect = $("remindMax");
const note = $("remindNote");
const onBtn = $("remindOn");
const offBtn = $("remindOff");

const supported = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
const isIos = /iP(hone|ad|od)/.test(navigator.userAgent);
const standalone = matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;

// Older saves were just { time } for the morning briefing.
const saved = () => {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || "null");
    return v && { time: v.time ?? null, breaking: !!v.breaking, follows: !!v.follows, max: v.max ?? 3 };
  } catch {
    return null;
  }
};
const save = (v) => {
  try {
    v ? localStorage.setItem(KEY, JSON.stringify(v)) : localStorage.removeItem(KEY);
  } catch {}
};

const clock = (hhmm) => {
  const [h, m] = hhmm.split(":").map(Number);
  return new Date(2000, 0, 1, h, m).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
};

const short = (t) => (t && t.length > 60 ? `${t.slice(0, 57).replace(/\s+\S*$/, "")}…` : t);

// What the server needs to match: the reader's follows plus their My places by name.
export function followList() {
  const follows = loadFollows().map((f) => ({
    type: f.type,
    value: f.value,
    words: f.words,
    label: f.type === "story" ? short(f.value) || "a story you follow" : f.type === "topic" ? f.value[0].toUpperCase() + f.value.slice(1) : f.value,
  }));
  const places = loadPlaces().map((p) => ({ type: "name", value: p.name, label: placeLabel(p) }));
  return [...follows, ...places];
}

// For My Life topics the reader watches. null while the household is behind
// the private lock and locked in this tab: then we don't know, so the server
// keeps the topics it already has instead of being told "none".
export function lifeTopics() {
  try {
    const v = JSON.parse(privateStorage.getItem("lifeWatch") || "[]");
    return Array.isArray(v) ? v.filter((t) => typeof t === "string").slice(0, 12) : [];
  } catch (e) {
    return e?.name === "VaultLocked" ? null : [];
  }
}

function summary(on) {
  const parts = [];
  if (on.time) parts.push(`briefing at ${clock(on.time)}`);
  if (on.breaking) parts.push("breaking");
  if (on.follows) parts.push("follows");
  return parts.length ? `On: ${parts.join(", ")}` : "Briefing, breaking news, follows";
}

function showState() {
  const on = saved();
  state.textContent = on ? summary(on) : "Briefing, breaking news, follows";
  if (bell) {
    bellDot.hidden = !on;
    bell.title = on ? `Notifications ${summary(on).toLowerCase()}` : "Turn on notifications";
  }
  offBtn.hidden = !on;
  onBtn.textContent = on ? "Save" : "Turn on";
  const n = followList().length;
  followsNote.textContent = n
    ? `New photos on the ${n} ${n === 1 ? "thing" : "things"} you follow and your places`
    : "Follow a story, place or person from any briefing card (or add My places) and we'll tell you when there's news";
  const life = lifeTopics()?.length ?? 0;
  if (life) followsNote.textContent += `, plus new official figures for ${life} For My Life topic${life === 1 ? "" : "s"}`;
  if (on) {
    morningBox.checked = !!on.time;
    if (on.time) timeInput.value = on.time;
    breakingBox.checked = on.breaking;
    followsBox.checked = on.follows;
    maxSelect.value = String(on.max);
  }
}

// Web Push wants the server key as raw bytes.
function keyBytes(base64url) {
  const b64 = (base64url + "=".repeat((4 - (base64url.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
}

let publicKey = null;

async function upload(sub, choice) {
  return fetch("api/push", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      subscription: sub.toJSON(),
      tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
      time: choice.time,
      breaking: choice.breaking,
      follows: choice.follows ? followList() : [],
      // For My Life topics the reader watches: names only, never the household profile.
      life: choice.follows ? lifeTopics() ?? undefined : [],
      max: choice.max,
    }),
  });
}

async function turnOn(choice) {
  if (isIos && !standalone) {
    note.textContent = "On iPhone and iPad, add Just Visual News to your Home Screen first (Share, then Add to Home Screen), then turn this on from there.";
    return false;
  }
  const permission = await Notification.requestPermission();
  if (permission !== "granted") {
    note.textContent = "Notifications are blocked for this site. You can allow them in your browser's site settings, then try again.";
    return false;
  }
  const reg = await navigator.serviceWorker.ready;
  const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) }));
  const res = await upload(sub, choice);
  if (!res.ok) {
    note.textContent = "That didn't save. Please try again in a minute.";
    return false;
  }
  save(choice);
  return true;
}

async function turnOff() {
  try {
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    if (sub) {
      await fetch("api/push", { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ endpoint: sub.endpoint }) });
      await sub.unsubscribe();
    }
  } catch {}
  save(null);
}

// When the reader follows or unfollows something, keep the server's copy in step.
let syncTimer;
export function syncFollows() {
  const on = saved();
  if (!supported || !on?.follows || Notification.permission !== "granted") return;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(async () => {
    try {
      const sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
      if (sub) await upload(sub, on);
    } catch {}
  }, 1500);
}

// iPhone and iPad only allow notifications in the Home Screen app, so in Safari
// the bell still shows and explains that instead of disappearing.
const iosBrowser = isIos && !standalone;

async function init() {
  if (!card || !(supported || iosBrowser)) return;
  try {
    const info = await fetch("api/push").then((r) => r.json());
    if (!info.enabled || !info.publicKey) return;
    publicKey = info.publicKey;
  } catch {
    return;
  }
  // The browser may have dropped permission since; then the setting is stale.
  if (supported && saved() && Notification.permission !== "granted") save(null);
  showState();
  card.hidden = false;
  if (bell) bell.hidden = false;
  addEventListener("follows-changed", syncFollows);
  addEventListener("storage", (e) => e.key === "myPlaces" && syncFollows());
  // Opened from the header bell, the card, or a link such as /?notify.
  const open = () => {
    note.textContent = iosBrowser
      ? "On iPhone and iPad, add Just Visual News to your Home Screen first (Share, then Add to Home Screen), then open it from there and tap 🔔."
      : "";
    onBtn.disabled = iosBrowser;
    showState();
    sheet.showModal();
  };
  card.onclick = open;
  if (bell) bell.onclick = open;
  if (new URLSearchParams(location.search).has("notify")) open();
  $("remindCancel").onclick = () => sheet.close();
  offBtn.onclick = async () => {
    await turnOff();
    showState();
    sheet.close();
  };
  form.onsubmit = async (e) => {
    e.preventDefault();
    const choice = {
      time: morningBox.checked ? timeInput.value || "07:30" : null,
      breaking: breakingBox.checked,
      follows: followsBox.checked,
      max: Number(maxSelect.value) || 3,
    };
    if (!choice.time && !choice.breaking && !choice.follows) {
      await turnOff();
      showState();
      sheet.close();
      return;
    }
    onBtn.disabled = true;
    try {
      if (await turnOn(choice)) {
        showState();
        sheet.close();
      }
    } catch {
      note.textContent = "Your browser didn't allow notifications here.";
    } finally {
      onBtn.disabled = false;
    }
  };
}

init();
