// Calm by design: photos from stories that are likely to show injury or violence
// (`graphic`, from scripts/tone.mjs) start blurred, with a tap to reveal. Readers
// who'd rather see everything can turn the blur off.

const PREF = "showSensitive";
const revealed = new Set();

export function blurOn() {
  try {
    return localStorage.getItem(PREF) !== "1";
  } catch {
    return true;
  }
}

export const isVeiled = (s) => Boolean(s?.graphic) && blurOn() && !revealed.has(s.id);

export function reveal(id) {
  revealed.add(id);
}

export function setBlur(on) {
  try {
    on ? localStorage.removeItem(PREF) : localStorage.setItem(PREF, "1");
  } catch {}
}

// The cover laid over a blurred photo. onReveal runs after the reader taps "Show photo".
export function veil(s, onReveal) {
  const btn = document.createElement("span");
  btn.className = "veil";
  btn.setAttribute("role", "button");
  btn.tabIndex = 0;
  btn.setAttribute("aria-label", "Sensitive photo. Show it");
  btn.innerHTML = '<b>Sensitive photo</b><span>Tap to view</span>';
  const go = (e) => {
    e.preventDefault();
    e.stopPropagation();
    reveal(s.id);
    onReveal();
  };
  btn.addEventListener("click", go);
  btn.addEventListener("keydown", (e) => (e.key === "Enter" || e.key === " ") && go(e));
  return btn;
}
