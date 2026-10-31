// Private vault screens for For My Life: the lock screen, PIN set-up with the
// recovery key, settings (lock now, auto-lock, change PIN, recovery key,
// encrypted backup, erase), and the lifecycle that locks on inactivity, on tab
// hide and on page close. The PIN lives only in the input while typed: it is
// never logged, stored, sent, put in a URL or copied.

import { createVault, timeoutMinutes, TIMEOUT_KEY, TIMEOUTS, ATTEMPTS_KEY, readBackup, VaultError } from "./vault-core.js";
import { idbBackend } from "./vault-idb.js";
import { checkPinPair, cryptoAvailable } from "./vault-crypto.js";
import { PRIVATE_KEYS, VAULT_MARKER } from "./private-storage.js";
import * as S from "./life-share.js";

export const DISCLOSURE =
  "Locks your private details in this browser. A six-digit PIN has limited protection against offline guessing. Anyone controlling this device or malicious code running on this site could compromise unlocked information.";
const NO_RECOVERY =
  "There's no account, so we can't reset your PIN or see your details. Clearing this browser's site data, losing this device or browser profile, or forgetting both your PIN and your recovery key means losing access.";
const SHARE_NOTE =
  "This household also has a share link. The lock protects this browser's copy only: it doesn't stop that link. Anyone who has it can still open and change the shared copy until you choose “Stop sharing for everyone”.";
const ERASE_SHARE_NOTE =
  "If you shared this household with a link, erasing here doesn't delete the shared copy. Unlock and choose “Stop sharing for everyone” first, or it expires 90 days after its last change.";

function el(tag, props = {}, children = []) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...[children].flat(Infinity).filter((c) => c != null && c !== false));
  return node;
}
// replaceChildren() would print "null" for a skipped piece, so drop those first.
const put = (node, ...kids) => node.replaceChildren(...kids.flat().filter((k) => k != null && k !== false));
const chip = (label, onclick, extra = {}) => el("button", { type: "button", className: "chip", textContent: label, onclick, ...extra });
const msg = (text = "") => el("p", { className: "vault-msg", role: "status", ariaLive: "polite", textContent: text });
const mmss = (ms) => {
  const s = Math.ceil(ms / 1000);
  return s >= 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}` : `${s} seconds`;
};
const say = (e) => (e instanceof VaultError || e?.name === "VaultLocked" ? e.message : "Something went wrong. Nothing was changed.");

let vault = null;
export const getVault = () => vault;
export function openVault() {
  const channel = "BroadcastChannel" in globalThis ? new BroadcastChannel("jvn-vault") : null;
  const supported = cryptoAvailable() && "indexedDB" in globalThis;
  vault = createVault({ backend: supported ? idbBackend() : null, channel, crypto: supported });
  return vault;
}

// ------------------------------------------------------------ PIN inputs

let uid = 0;
function pinField(label, { autocomplete = "off" } = {}) {
  const id = `vault-pin-${++uid}`;
  const input = el("input", {
    id,
    type: "password",
    inputMode: "numeric",
    pattern: "[0-9]*",
    maxLength: 6,
    autocomplete,
    spellcheck: false,
    className: "vault-pin",
    required: true,
  });
  // Paste works; anything that isn't a digit is dropped. Kept as a string, so leading zeros stay.
  input.addEventListener("input", () => {
    const v = input.value.replace(/\D/g, "").slice(0, 6);
    if (v !== input.value) input.value = v;
  });
  return { input, row: el("p", { className: "vault-row" }, [el("label", { htmlFor: id, textContent: label }), input]) };
}
function showToggle(inputs) {
  const b = chip("👁 Show", () => {
    const on = b.getAttribute("aria-pressed") !== "true";
    b.setAttribute("aria-pressed", String(on));
    b.textContent = on ? "🙈 Hide" : "👁 Show";
    for (const i of inputs) i.type = on ? "text" : "password";
  });
  b.setAttribute("aria-pressed", "false");
  b.setAttribute("aria-label", "Show the PIN while typing");
  return b;
}
const clear = (...inputs) => inputs.forEach((i) => (i.value = ""));
function keyField(label) {
  const id = `vault-key-${++uid}`;
  const input = el("input", { id, type: "text", autocomplete: "off", spellcheck: false, autocapitalize: "characters", className: "vault-key", placeholder: "XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX" });
  return { input, row: el("p", { className: "vault-row" }, [el("label", { htmlFor: id, textContent: label }), input]) };
}
function download(text, name) {
  const a = el("a", { href: URL.createObjectURL(new Blob([text], { type: name.endsWith(".json") ? "application/json" : "text/plain" })), download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// ------------------------------------------------------------ recovery key display

let hold = false; // while the recovery key is on screen, switching apps (to save it) doesn't lock
function recoveryPanel(recoveryKey, onConfirmed) {
  hold = true;
  const out = el("div", { className: "vault-recovery" });
  const show = () => {
    const note = msg();
    put(out,
      el("h3", { textContent: "Save your recovery key" }),
      el("p", { textContent: "It's the only way back in if you forget your PIN, and it opens your encrypted backups. We show it once and don't keep a copy anywhere." }),
      el("p", { className: "vault-code", textContent: recoveryKey, ariaLabel: `Recovery key: ${recoveryKey.split("").join(" ")}` }),
      el("p", { className: "brief-actions" }, [
        chip("⬇ Download as a text file", () =>
          download(`Just Visual News: recovery key for For My Life\n\n${recoveryKey}\n\nKeep this somewhere safe, away from this device. It unlocks your household details in the browser where you set up the lock, and opens your encrypted backups.\n`, "justvisualnews-recovery-key.txt"),
        ),
        chip("Copy", async () => {
          try {
            await navigator.clipboard.writeText(recoveryKey);
            note.textContent = "Copied. Paste it into a password manager or note you trust, then clear your clipboard.";
          } catch {
            note.textContent = "Couldn't copy. Write it down or download it instead.";
          }
        }),
        el("button", { type: "button", className: "chip on", textContent: "I've saved it", onclick: check }),
      ]),
      note,
    );
  };
  const check = () => {
    const id = `vault-last-${++uid}`;
    const input = el("input", { id, type: "text", maxLength: 4, autocomplete: "off", spellcheck: false, autocapitalize: "characters", className: "vault-key vault-last" });
    const note = msg();
    put(out,
      el("h3", { textContent: "Check you saved it" }),
      el("form", {
        onsubmit: async (e) => {
          e.preventDefault();
          if (input.value.trim().toUpperCase() !== recoveryKey.slice(-4)) {
            note.textContent = "That doesn't match the last group. Look at the key you saved, or go back to see it again.";
            return;
          }
          await vault.confirmRecovery().catch(() => {});
          hold = false;
          onConfirmed();
        },
      }, [
        el("p", { className: "vault-row" }, [el("label", { htmlFor: id, textContent: "Type the last group of four characters" }), input]),
        el("p", { className: "brief-actions" }, [el("button", { type: "submit", className: "chip on", textContent: "Confirm" }), chip("Show the key again", show)]),
        note,
      ]),
    );
    input.focus();
  };
  show();
  return out;
}

// ------------------------------------------------------------ set-up (from plain mode)

// What stays outside the lock, shown before set-up so nothing is a surprise.
function outsidePreview() {
  const n = (k) => {
    try {
      const v = JSON.parse(localStorage.getItem(k) || "[]");
      return Array.isArray(v) ? v.length : 0;
    } catch {
      return 0;
    }
  };
  const zip = localStorage.getItem("zip");
  let push = null;
  try {
    push = JSON.parse(localStorage.getItem("briefingPush") || "null");
  } catch {}
  const items = [
    `Following on the news pages: ${n("follows")} item${n("follows") === 1 ? "" : "s"}`,
    `My places: ${n("myPlaces")} place${n("myPlaces") === 1 ? "" : "s"}`,
    zip ? `Local weather ZIP code: ${zip}` : "Local weather ZIP code: none saved",
    push?.follows ? "Notifications you turned on: our server keeps your notification choices and, for For My Life, the topic names you watch (like “fuel”), never your answers" : null,
    "Appearance and language choices",
  ];
  return el("details", { className: "vault-outside" }, [
    el("summary", { textContent: "What stays outside the lock" }),
    el("ul", {}, items.filter(Boolean).map((t) => el("li", { textContent: t }))),
    el("p", { className: "lc-note", textContent: "These are used by the public news pages, which never ask for a PIN. Clear them from those pages if you'd rather not keep them." }),
  ]);
}

export function openSetup({ onDone } = {}) {
  if (!vault || vault.status !== "none") return;
  const d = el("dialog", { className: "install-sheet vault-dialog", ariaLabel: "Lock your household details" });
  d.dataset.private = "";
  document.body.append(d);
  const share = S.loadShare(localStorage);
  const finish = () => {
    hold = false;
    d.close();
    d.remove();
    onDone?.();
  };
  d.addEventListener("close", () => {
    if (d.isConnected) {
      hold = false;
      d.remove();
      if (vault.status === "unlocked") onDone?.();
    }
  });

  function intro() {
    let choice = null;
    const note = msg();
    const radios = share
      ? el("fieldset", { className: "vault-share-choice" }, [
          el("legend", { textContent: "This household is shared with a link" }),
          el("p", { className: "lc-note", textContent: "A PIN protects this browser's copy only. It doesn't stop that link: anyone who has it can still open and change the shared copy. Choose what happens to it:" }),
          ...[
            ["keep", "Keep the link working. Changes you make here keep syncing to the encrypted shared copy while you're unlocked."],
            ["stop", "Stop sharing for everyone now. The shared copy is deleted and every link stops working."],
          ].map(([v, t]) => {
            const id = `vault-share-${v}`;
            return el("p", { className: "vault-radio" }, [el("input", { type: "radio", name: "vault-share", id, value: v, onchange: () => (choice = v) }), el("label", { htmlFor: id, textContent: t })]);
          }),
        ])
      : null;
    put(d,
      el("p", { className: "remind-bell", ariaHidden: "true", textContent: "🔒" }),
      el("h2", { textContent: "Keep your household details private with a six-digit PIN" }),
      el("p", { textContent: "Your answers, ZIP code, dates, bills, saved steps, history and Family feed choices get encrypted in this browser. You'll need the PIN to see them. Reading the news never needs it." }),
      el("p", { className: "lc-note", textContent: DISCLOSURE }),
      el("h3", { textContent: "Before you start" }),
      el("p", { className: "lc-note", textContent: `${NO_RECOVERY} Next you'll get a recovery key to keep somewhere safe.` }),
      outsidePreview(),
      radios,
      el("p", { className: "brief-actions" }, [
        el("button", {
          type: "button",
          className: "chip on",
          textContent: "Continue",
          onclick: () => {
            if (share && !choice) {
              note.textContent = "Choose what happens to the share link first.";
              return;
            }
            pinStep(choice);
          },
        }),
        chip("Not now", () => d.close()),
      ]),
      note,
    );
  }

  function pinStep(shareChoice) {
    const a = pinField("New six-digit PIN", { autocomplete: "new-password" });
    const b = pinField("Type it again", { autocomplete: "new-password" });
    const note = msg();
    const go = el("button", { type: "submit", className: "chip on", textContent: "Lock my details" });
    put(d,
      el("h2", { textContent: "Choose your PIN" }),
      el("p", { className: "lc-note", textContent: "Six digits. Avoid six of the same digit, straight runs like 123456, and dates or numbers others know." }),
      el("form", {
        onsubmit: async (e) => {
          e.preventDefault();
          const c = checkPinPair(a.input.value, b.input.value);
          if (!c.ok) {
            note.textContent = c.message;
            (c.reason === "mismatch" ? b.input : a.input).focus();
            return;
          }
          go.disabled = true;
          note.textContent = "Locking your details… this takes a few seconds.";
          try {
            if (shareChoice === "stop") await S.stopSharing({ storage: localStorage });
            const { recoveryKey } = await vault.setup({ pin: a.input.value, confirm: b.input.value });
            clear(a.input, b.input);
            put(d, recoveryPanel(recoveryKey, done));
          } catch (err) {
            go.disabled = false;
            note.textContent = shareChoice === "stop" && !(err instanceof VaultError) ? "Couldn't stop sharing right now, so nothing was locked. Try again, or keep the link." : say(err);
          }
        },
      }, [a.row, b.row, el("p", { className: "brief-actions" }, [go, showToggle([a.input, b.input]), chip("Back", intro)]), note]),
    );
    a.input.focus();
  }

  function done() {
    put(d,
      el("h2", { textContent: "🔒 Your household details are locked in this browser" }),
      el("p", { textContent: `It locks after ${timeoutMinutes()} minutes without use, when you switch to another tab or app, and whenever this page is closed or reloaded. Change that in Profile.` }),
      el("p", { className: "brief-actions" }, [el("button", { type: "button", className: "chip on", textContent: "Done", onclick: finish })]),
    );
  }

  intro();
  d.showModal();
}

// ------------------------------------------------------------ the gate (locked page)

function unlockForm(onUnlocked) {
  const p = pinField("Your six-digit PIN", { autocomplete: "current-password" });
  const note = msg();
  const go = el("button", { type: "submit", className: "chip on", textContent: "Unlock" });
  let tick = null;
  const waiting = () => {
    clearInterval(tick);
    const ms = vault.waitMs();
    if (ms <= 0) {
      go.disabled = false;
      return false;
    }
    go.disabled = true;
    const show = () => {
      const left = vault.waitMs();
      if (left <= 0) {
        clearInterval(tick);
        go.disabled = false;
        note.textContent = "You can try again now.";
        return;
      }
      note.textContent = `Too many wrong PINs. Try again in ${mmss(left)}. This only slows guessing in this browser; your details are never deleted for wrong tries.`;
    };
    show();
    tick = setInterval(show, 1000);
    return true;
  };
  addEventListener("storage", (e) => e.key === ATTEMPTS_KEY && waiting());
  const form = el("form", {
    className: "vault-unlock",
    onsubmit: async (e) => {
      e.preventDefault();
      if (waiting()) return;
      go.disabled = true;
      go.textContent = "Unlocking…";
      note.textContent = "Checking your PIN…";
      const pin = p.input.value;
      clear(p.input);
      try {
        await vault.unlock(pin);
        note.textContent = "";
        onUnlocked();
      } catch (err) {
        go.disabled = false;
        go.textContent = "Unlock";
        if (err.code === "wrong" && err.ms > 0) waiting();
        else note.textContent = err.code === "wrong" ? `That PIN isn't right.${err.fails >= 3 && err.fails < 5 ? ` ${5 - err.fails} more wrong ${5 - err.fails === 1 ? "try" : "tries"} and you'll need to wait 30 seconds.` : ""}` : say(err);
        if (err.code === "wait") waiting();
        p.input.focus();
      }
    },
  }, [p.row, el("p", { className: "brief-actions" }, [go, showToggle([p.input])]), note]);
  setTimeout(() => (waiting(), p.input.focus()), 0);
  return form;
}

function recoverForm(onUnlocked) {
  const k = keyField("Recovery key");
  const a = pinField("New six-digit PIN", { autocomplete: "new-password" });
  const b = pinField("Type it again", { autocomplete: "new-password" });
  const note = msg();
  const go = el("button", { type: "submit", className: "chip on", textContent: "Unlock and set new PIN" });
  return el("form", {
    onsubmit: async (e) => {
      e.preventDefault();
      const c = checkPinPair(a.input.value, b.input.value);
      if (!c.ok) {
        note.textContent = c.message;
        return;
      }
      go.disabled = true;
      note.textContent = "Checking your recovery key…";
      try {
        await vault.recover(k.input.value, a.input.value, b.input.value);
        clear(k.input, a.input, b.input);
        onUnlocked();
      } catch (err) {
        go.disabled = false;
        note.textContent = say(err);
      }
    },
  }, [k.row, a.row, b.row, el("p", { className: "brief-actions" }, [go, showToggle([a.input, b.input])]), note]);
}

function eraseForm(after) {
  const id = `vault-erase-${++uid}`;
  const box = el("input", { type: "checkbox", id });
  const note = msg();
  const go = el("button", { type: "button", className: "chip danger", textContent: "Erase from this browser", disabled: true });
  box.onchange = () => (go.disabled = !box.checked);
  go.onclick = async () => {
    go.disabled = true;
    try {
      await vault.erase();
      after?.();
    } catch (err) {
      note.textContent = say(err);
    }
  };
  return el("div", {}, [
    el("p", { className: "lc-note", textContent: "Erasing deletes the locked household from this browser for good. It doesn't recover anything, and we have no copy." }),
    el("p", { className: "lc-note", textContent: ERASE_SHARE_NOTE }),
    el("p", { className: "vault-radio" }, [box, el("label", { htmlFor: id, textContent: "I understand my household details in this browser will be gone for good." })]),
    el("p", { className: "brief-actions" }, [go]),
    note,
  ]);
}

// Pick a backup file, open it with its recovery key, preview, then use it.
function restoreForm({ apply }) {
  const fileId = `vault-file-${++uid}`;
  const file = el("input", { type: "file", id: fileId, accept: ".json,application/json" });
  const k = keyField("The recovery key for that backup");
  const note = msg();
  const out = el("div", {});
  const form = el("form", {
    onsubmit: async (e) => {
      e.preventDefault();
      const f = file.files?.[0];
      if (!f) {
        note.textContent = "Choose a backup file first.";
        return;
      }
      note.textContent = "Opening…";
      try {
        const text = f.size > 2_000_000 ? "x".repeat(2_000_001) : await f.text();
        const r = await readBackup(text, k.input.value);
        clear(k.input);
        const s = r.summary;
        note.textContent = "";
        const parts = [`${s.answers} household answer${s.answers === 1 ? "" : "s"}`, `${s.family} Family feed choice${s.family === 1 ? "" : "s"}`, `${s.dates} date${s.dates === 1 ? "" : "s"}`, `${s.bills} bill${s.bills === 1 ? "" : "s"}`, `${s.steps} saved step${s.steps === 1 ? "" : "s"}`, `${s.history} history entr${s.history === 1 ? "y" : "ies"}`];
        put(out,
          el("p", { textContent: `This backup${r.created ? ` from ${new Date(r.created).toLocaleString()}` : ""} has ${parts.join(", ")}.` }),
          s.shared ? el("p", { className: "lc-note", textContent: "It also remembers a share link. Restoring doesn't stop or restart sharing by itself." }) : null,
          apply(r.data),
        );
      } catch (err) {
        note.textContent = say(err);
      }
    },
  }, [el("p", { className: "vault-row" }, [el("label", { htmlFor: fileId, textContent: "Backup file" }), file]), k.row, el("p", { className: "brief-actions" }, [el("button", { type: "submit", className: "chip on", textContent: "Open backup" })]), note]);
  return el("div", {}, [form, out]);
}

// Merge or replace: in the gate this also needs this browser's PIN.
function applyChoices(data, { needPin, done }) {
  const p = needPin ? pinField("This browser's PIN") : null;
  const note = msg();
  const run = async (mode) => {
    try {
      note.textContent = "Restoring…";
      if (needPin) {
        const pin = p.input.value;
        clear(p.input);
        await vault.unlock(pin);
      }
      await vault.importBackup(data, mode);
      done();
    } catch (err) {
      note.textContent = say(err);
    }
  };
  return el("div", {}, [
    p?.row,
    el("p", { className: "brief-actions" }, [
      el("button", { type: "button", className: "chip on", textContent: "Add what's missing", onclick: () => run("merge") }),
      chip("Replace what's here", () => confirm("Replace the household details in this browser with the backup?") && run("replace")),
    ]),
    el("p", { className: "lc-note", textContent: "Adding keeps your answers here and adds dates, bills and steps from the backup that aren't here yet (matched by their id, so nothing is doubled)." }),
    note,
  ]);
}

function newPinForSeed(data, done) {
  const a = pinField("New six-digit PIN", { autocomplete: "new-password" });
  const b = pinField("Type it again", { autocomplete: "new-password" });
  const note = msg();
  return el("form", {
    onsubmit: async (e) => {
      e.preventDefault();
      const c = checkPinPair(a.input.value, b.input.value);
      if (!c.ok) {
        note.textContent = c.message;
        return;
      }
      note.textContent = "Locking your restored details…";
      try {
        if (vault.status !== "none") await vault.init();
        const { recoveryKey } = await vault.setup({ pin: a.input.value, confirm: b.input.value, seed: data });
        clear(a.input, b.input);
        done(recoveryKey);
      } catch (err) {
        note.textContent = say(err);
      }
    },
  }, [a.row, b.row, el("p", { className: "brief-actions" }, [el("button", { type: "submit", className: "chip on", textContent: "Restore and lock" }), showToggle([a.input, b.input])]), note]);
}

const details = (summary, body, open = false) => el("details", { className: "vault-more", open }, [el("summary", { textContent: summary }), body]);
const newsLink = () => el("p", { className: "lc-note" }, ["Reading the news never needs a PIN: ", el("a", { href: "./", textContent: "all news" }), "."]);

// The page while locked (or when the vault can't be opened). Shows nothing personal.
export function renderGate(root, status, { onUnlocked }) {
  const reload = () => location.reload();
  const card = (title, ...body) => put(root, el("section", { className: "lc-setup-card vault-gate" }, [el("p", { className: "vault-lock-ico", ariaHidden: "true", textContent: "🔒" }), el("h2", { textContent: title }), ...body]));
  if (status === "locked" || status === "unfinished") {
    card(
      "Your household details are locked",
      el("p", { textContent: "Enter your PIN to see your briefing, Family feed, plan and profile." }),
      status === "unfinished" ? el("p", { className: "lc-note", textContent: "Protection isn't finished: this browser still holds a plain copy we couldn't remove. Unlock, then reload, to finish." }) : null,
      unlockForm(onUnlocked),
      details("Forgot your PIN?", el("div", {}, [
        el("h3", { textContent: "Use your recovery key" }),
        recoverForm(onUnlocked),
        el("h3", { textContent: "Or erase and start again" }),
        eraseForm(reload),
      ])),
      details("Restore from a backup file", restoreForm({ apply: (data) => applyChoices(data, { needPin: true, done: onUnlocked }) })),
      details("How safe is this?", el("p", { className: "lc-note", textContent: `${DISCLOSURE} ${NO_RECOVERY}` })),
      newsLink(),
    );
    return;
  }
  if (status === "missing") {
    card(
      "Your locked household isn't in this browser any more",
      el("p", { textContent: "This happens when the browser's site data is cleared, or in another browser or profile. It can't be recovered from here: there's no account and no copy on our servers. A backup file and its recovery key can bring it back." }),
      details("Restore from a backup file", restoreForm({
        apply: (data) => {
          localStorage.removeItem(VAULT_MARKER);
          const box = el("div", {});
          box.append(newPinForSeed(data, (key) => put(box, recoveryPanel(key, onUnlocked))));
          return box;
        },
      }), true),
      el("p", { className: "brief-actions" }, [chip("Start fresh without it", () => confirm("Start fresh? You can still restore a backup later.") && (localStorage.removeItem(VAULT_MARKER), reload()))]),
      newsLink(),
    );
    return;
  }
  if (status === "damaged") {
    card(
      "Your locked household failed its integrity check",
      el("p", { textContent: "It may have been changed or damaged, so it isn't shown: nothing here is treated as an empty household. If you have a backup, erase this copy and restore the backup." }),
      details("Erase this copy", eraseForm(reload)),
      newsLink(),
    );
    return;
  }
  if (status === "outdated") {
    card("This page is out of date", el("p", { textContent: "Your household was saved by a newer version of the site. Reload to update this page." }), el("p", { className: "brief-actions" }, [chip("Reload", reload)]));
    return;
  }
  // unavailable: a vault exists but this browser can't open storage or crypto right now.
  card(
    "Your locked household can't be opened in this browser right now",
    el("p", { textContent: "The private lock needs a secure (https) page, the browser's built-in encryption and its site storage. One of them isn't available here, so nothing is shown, and nothing is unlocked or saved without the lock." }),
    el("p", { className: "brief-actions" }, [chip("Try again", reload)]),
    newsLink(),
  );
}

// ------------------------------------------------------------ while unlocked

let lifecycleOn = false;
// Locks on inactivity (1, 5 or 15 minutes), when the tab is hidden, and when the
// page is put away. Timers can be throttled in the background, so every check
// compares real times instead of trusting a timer to fire.
export function startLifecycle() {
  if (lifecycleOn) return;
  lifecycleOn = true;
  let last = Date.now();
  const touch = () => (last = Date.now());
  for (const t of ["pointerdown", "keydown", "touchstart", "wheel", "input", "scroll"]) addEventListener(t, touch, { passive: true, capture: true });
  const idleLimit = () => (hold ? 15 : timeoutMinutes()) * 60_000;
  const check = () => vault.status === "unlocked" && Date.now() - last > idleLimit() && vault.lock("idle");
  setInterval(check, 5000);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") {
      if (!hold) vault.lock("hidden");
    } else check();
  });
  addEventListener("focus", check);
  addEventListener("pagehide", () => vault.lock("hidden"));
  document.addEventListener("freeze", () => vault.lock("hidden"));
  addEventListener("pageshow", (e) => e.persisted && vault.status !== "unlocked" && location.reload());
}

// Locking: clear everything private on the page at once, then reload so no
// decrypted state survives in this page's memory. (JavaScript can't promise
// the browser has wiped its own memory; reloading is the strongest step a page has.)
export function clearPage(saved = Promise.resolve()) {
  try {
    globalThis.speechSynthesis?.cancel();
  } catch {}
  for (const d of document.querySelectorAll("dialog[open]")) d.close();
  for (const n of document.querySelectorAll("[data-private]")) n.replaceChildren();
  document.body.classList.add("vault-locked");
  const tabs = document.querySelector(".life-tabs");
  if (tabs) tabs.hidden = true;
  Promise.race([saved, new Promise((r) => setTimeout(r, 1500))]).then(() => location.reload());
}

export function headerButton() {
  const bar = document.querySelector("header.bar");
  if (!bar || bar.querySelector(".vault-lock-btn")) return;
  const b = el("button", { type: "button", className: "caption-toggle vault-lock-btn", textContent: "🔒 Lock now", onclick: () => vault.lock("user") });
  b.setAttribute("aria-label", "Lock your household details now");
  bar.querySelector(".back-link")?.before(b);
}
export function lockedBadge() {
  const bar = document.querySelector("header.bar");
  if (!bar || bar.querySelector(".vault-badge")) return;
  bar.querySelector(".back-link")?.before(el("span", { className: "vault-badge", textContent: "🔒 Locked" }));
}

export function banner(text, { action } = {}) {
  let b = document.querySelector(".vault-banner");
  if (!b) {
    b = el("div", { className: "vault-banner", role: "status" });
    document.querySelector("main")?.before(b);
  }
  put(b, el("span", { textContent: text }), action ?? null);
  b.hidden = false;
  return b;
}

// ------------------------------------------------------------ settings (Profile tab)

export function vaultSection({ rerender }) {
  if (!vault) return null;
  const st = vault.status;
  if (st === "none" || st === "unsupported") {
    const ok = st === "none";
    return el("section", { className: "life-card vault-settings" }, [
      el("h3", { textContent: "🔓 Private lock: off" }),
      el("p", { textContent: "Your household details are saved in this browser without a lock. Anyone who can use this browser can open this page and see them." }),
      ok
        ? el("p", { className: "brief-actions" }, [el("button", { type: "button", className: "chip on", textContent: "🔒 Lock with a six-digit PIN", onclick: () => openSetup({ onDone: rerender }) })])
        : el("p", { className: "lc-note", textContent: "This browser can't use the private lock: it needs a secure (https) page, the browser's built-in encryption and site storage. Nothing is pretended: your details stay as they are." }),
      ok ? el("p", { className: "lc-note", textContent: DISCLOSURE }) : null,
      ok
        ? details("Restore from an encrypted backup", restoreForm({
            apply: (data) => {
              const box = el("div", {}, [el("p", { className: "lc-note", textContent: "Choose a PIN for this browser. What's already here is kept where the backup has nothing for it." })]);
              box.append(newPinForSeed(data, (key) => put(box, recoveryPanel(key, () => (dispatchEvent(new Event("private-data-changed")), rerender())))));
              return box;
            },
          }))
        : null,
    ]);
  }
  if (st !== "unlocked") return null;
  const h = vault.header ?? {};
  let share = null;
  try {
    share = S.loadShare();
  } catch {}
  const sel = el("select", { id: "vault-timeout", onchange: (e) => localStorage.setItem(TIMEOUT_KEY, e.target.value) }, TIMEOUTS.map((m) => el("option", { value: String(m), textContent: `${m} minute${m === 1 ? "" : "s"}`, selected: m === timeoutMinutes() })));

  const change = (() => {
    const cur = pinField("Current PIN", { autocomplete: "current-password" });
    const a = pinField("New PIN", { autocomplete: "new-password" });
    const b = pinField("New PIN again", { autocomplete: "new-password" });
    const note = msg();
    return el("form", {
      onsubmit: async (e) => {
        e.preventDefault();
        note.textContent = "Changing…";
        try {
          await vault.changePin(cur.input.value, a.input.value, b.input.value);
          note.textContent = `PIN changed.${share ? " The share link isn't changed or stopped by this." : ""}`;
        } catch (err) {
          note.textContent = say(err);
        }
        clear(cur.input, a.input, b.input);
      },
    }, [cur.row, a.row, b.row, el("p", { className: "brief-actions" }, [el("button", { type: "submit", className: "chip on", textContent: "Change PIN" }), showToggle([cur.input, a.input, b.input])]), note]);
  })();

  const recovery = (() => {
    const box = el("div", {});
    const cur = pinField("Current PIN", { autocomplete: "current-password" });
    const note = msg();
    box.append(
      el("p", { className: "lc-note", textContent: "A new key replaces the old one for this browser. Backups you made earlier still open with the key that was current then." }),
      el("form", {
        onsubmit: async (e) => {
          e.preventDefault();
          try {
            const { recoveryKey } = await vault.newRecovery(cur.input.value);
            clear(cur.input);
            put(box, recoveryPanel(recoveryKey, rerender));
          } catch (err) {
            clear(cur.input);
            note.textContent = say(err);
          }
        },
      }, [cur.row, el("p", { className: "brief-actions" }, [el("button", { type: "submit", className: "chip", textContent: "Make a new recovery key" })]), note]),
    );
    return box;
  })();

  const backupNote = msg();
  const backup = el("div", {}, [
    el("p", { className: "lc-note", textContent: "A backup file is encrypted and opens only with your recovery key, never with the PIN alone. Use it to move your household to another browser, or to get it back if this browser's data is cleared." }),
    h.recoveryConfirmed ? null : el("p", { className: "lc-note", textContent: "You haven't confirmed a recovery key yet, so make a new one first or the backup can't be opened." }),
    el("p", { className: "brief-actions" }, [
      chip("⬇ Download encrypted backup", async () => {
        try {
          download(await vault.exportBackup(), `justvisualnews-private-backup-${new Date().toISOString().slice(0, 10)}.json`);
          backupNote.textContent = "Saved. Keep it with, but not next to, your recovery key.";
        } catch (err) {
          backupNote.textContent = say(err);
        }
      }),
    ]),
    backupNote,
    details("Restore from a backup file", restoreForm({ apply: (data) => applyChoices(data, { needPin: false, done: () => (dispatchEvent(new Event("private-data-changed")), rerender()) }) })),
  ]);

  return el("section", { className: "life-card vault-settings" }, [
    el("h3", { textContent: "🔒 Private lock: on" }),
    el("p", { textContent: "Your household details are encrypted in this browser and need your PIN. Nothing about them is sent to us." }),
    h.recoveryConfirmed ? null : el("p", { className: "vault-warn", textContent: "You haven't confirmed a recovery key. Make a new one below so you can get back in if you forget your PIN." }),
    share ? el("p", { className: "vault-warn", textContent: SHARE_NOTE }) : null,
    el("p", { className: "brief-actions" }, [el("button", { type: "button", className: "chip on", textContent: "🔒 Lock now", onclick: () => vault.lock("user") })]),
    el("p", { className: "vault-row" }, [el("label", { htmlFor: "vault-timeout", textContent: "Lock after no use for" }), sel]),
    el("p", { className: "lc-note", textContent: "It also locks when you switch to another tab or app, and every time this page is closed or reloaded. That's on purpose, for privacy." }),
    details("Change PIN", change),
    details("Recovery key", recovery),
    details("Encrypted backup", backup),
    details("Erase the locked household", eraseForm(() => location.reload())),
    details("How safe is this?", el("div", {}, [
      el("p", { className: "lc-note", textContent: DISCLOSURE }),
      el("p", { className: "lc-note", textContent: `${NO_RECOVERY} No email, no username and no IP address are used: nothing identifies you. A random id for this browser only tells its own records apart, and never unlocks anything.` }),
      el("p", { className: "lc-note", textContent: `Argon2id (${h.kdf?.m ?? "?"} KiB, ${h.kdf?.t ?? "?"} passes) turns your PIN into a key; AES-256-GCM encrypts your details. Locking clears them from this page; the browser itself may keep traces in memory we can't erase.` }),
      outsidePreview(),
    ])),
  ]);
}

export { PRIVATE_KEYS };
