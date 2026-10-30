// "Morning briefing": an opt-in daily notification at a time the reader picks
// (api/push.js sends it; sw.js shows it). Nothing is asked until the reader taps
// the card and then "Turn on".

const KEY = "briefingPush";
const card = document.getElementById("remindCard");
const state = document.getElementById("remindState");
const sheet = document.getElementById("remindSheet");
const form = document.getElementById("remindForm");
const timeInput = document.getElementById("remindTime");
const note = document.getElementById("remindNote");
const onBtn = document.getElementById("remindOn");
const offBtn = document.getElementById("remindOff");

const supported = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
const isIos = /iP(hone|ad|od)/.test(navigator.userAgent);
const standalone = matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;

const saved = () => {
  try {
    return JSON.parse(localStorage.getItem(KEY) || "null");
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

function showState() {
  const on = saved();
  state.textContent = on ? `On, every day at ${clock(on.time)}` : "A nudge at the time you pick";
  offBtn.hidden = !on;
  onBtn.textContent = on ? "Save time" : "Turn on";
  if (on) timeInput.value = on.time;
}

// Web Push wants the server key as raw bytes.
function keyBytes(base64url) {
  const b64 = (base64url + "=".repeat((4 - (base64url.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
}

let publicKey = null;

async function turnOn(time) {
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
  const res = await fetch("api/push", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ subscription: sub.toJSON(), time, tz: Intl.DateTimeFormat().resolvedOptions().timeZone }),
  });
  if (!res.ok) {
    note.textContent = "That didn't save. Please try again in a minute.";
    return false;
  }
  save({ time });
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

async function init() {
  if (!card || !supported) return;
  try {
    const info = await fetch("api/push").then((r) => r.json());
    if (!info.enabled || !info.publicKey) return;
    publicKey = info.publicKey;
  } catch {
    return;
  }
  // The browser may have dropped permission since; then the setting is stale.
  if (saved() && Notification.permission !== "granted") save(null);
  showState();
  card.hidden = false;
  card.onclick = () => {
    note.textContent = "";
    showState();
    sheet.showModal();
  };
  document.getElementById("remindCancel").onclick = () => sheet.close();
  offBtn.onclick = async () => {
    await turnOff();
    showState();
    sheet.close();
  };
  form.onsubmit = async (e) => {
    e.preventDefault();
    onBtn.disabled = true;
    try {
      if (await turnOn(timeInput.value)) {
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
