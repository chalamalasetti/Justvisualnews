// For My Life starts here. If the household is behind the private lock, the
// page shows only the lock screen until the PIN is entered; the household
// screens (life.js, family-ui.js) aren't even loaded before that, so nothing
// private can render or be read while locked.

import { openVault, renderGate, startLifecycle, clearPage, headerButton, lockedBadge, banner, openSetup } from "./vault-ui.js";
import { PRIVATE_KEYS, VAULT_MARKER } from "./private-storage.js";

const vault = openVault();
const main = document.querySelector("main");
const tabs = document.querySelector(".life-tabs");
main.dataset.private = "";

let booted = false;
async function boot() {
  if (booted) return;
  booted = true;
  document.querySelector(".vault-gate-wrap")?.remove();
  document.querySelector(".vault-badge")?.remove();
  tabs.hidden = false;
  main.hidden = false;
  await import("./life.js");
  await import("./family-ui.js");
  await import("./health-ui.js");
}

function unlocked() {
  headerButton();
  startLifecycle();
  boot();
}

vault.on("locked", ({ saved }) => clearPage(saved));
vault.on("deleted", () => clearPage());
// Another tab locked the household for the first time: this tab's plain view is out of date.
vault.on("created", () => vault.status === "none" && location.reload());
vault.on("changed", ({ remote }) => remote && dispatchEvent(new Event("private-data-changed")));
vault.on("save-failed", () => banner("Your last change wasn't saved: this browser refused to store it (it may be out of space). Your earlier locked version is safe. Try again in a moment."));
vault.on("outdated", () => banner("This tab is out of date, so changes here aren't being saved. Reload it to carry on."));
vault.on("stray", () => banner("Another open tab of this site, running an older version, tried to save household details without the lock. That copy wasn't kept. Reload any other open tabs of this site."));
addEventListener("storage", (e) => {
  if (PRIVATE_KEYS.includes(e.key) && e.newValue != null && localStorage.getItem(VAULT_MARKER)) vault.sweepStray();
});

const status = await vault.init();
if (status === "none" || status === "unsupported") {
  await boot();
  if (status === "none") {
    // Offer the lock up front (dismissible), not buried in settings.
    if (!localStorage.getItem("vaultOfferDismissed")) {
      const b = banner("🔒 Keep your household details private with a six-digit PIN.");
      const go = Object.assign(document.createElement("button"), { type: "button", className: "chip on", textContent: "Set up" });
      const no = Object.assign(document.createElement("button"), { type: "button", className: "chip", textContent: "Not now" });
      go.onclick = () => openSetup({ onDone: () => (b.hidden = true, unlocked(), dispatchEvent(new Event("private-data-changed"))) });
      no.onclick = () => (localStorage.setItem("vaultOfferDismissed", "1"), (b.hidden = true));
      b.append(go, no);
    }
    // Set-up from the Profile tab ends here too.
    vault.on("unlocked", () => {
      document.querySelector(".vault-banner")?.setAttribute("hidden", "");
      unlocked();
    });
  }
} else {
  tabs.hidden = true;
  main.hidden = true;
  lockedBadge();
  const wrap = Object.assign(document.createElement("div"), { className: "lc-report vault-gate-wrap" });
  main.before(wrap);
  renderGate(wrap, status, { onUnlocked: unlocked });
}
