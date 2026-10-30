// Lets readers put the home page feature cards in their own order: drag them
// (mouse or finger) or use the arrow buttons, in an "Arrange" mode so a normal
// tap still opens the card. The order lives in localStorage via card-order-lib.

import { cardKey, arrange, move, loadOrder, saveOrder, sameOrder } from "./card-order-lib.js";

const strip = document.querySelector(".features");
if (strip) init(strip);

function init(strip) {
  const cards = () => [...strip.querySelectorAll(":scope > .feature")];
  const keyOf = (el) => cardKey(el.classList);
  const defaults = cards().map(keyOf).filter(Boolean);
  const current = () => cards().map(keyOf).filter(Boolean);

  const place = (order) => {
    const byKey = new Map(cards().map((el) => [keyOf(el), el]));
    for (const k of order) if (byKey.has(k)) strip.append(byKey.get(k));
  };
  const save = () => {
    saveOrder(localStorage, current(), defaults);
    reset.disabled = sameOrder(current(), defaults);
  };

  place(arrange(defaults, loadOrder(localStorage)));

  // The tool row under the strip.
  const bar = document.createElement("div");
  bar.className = "features-tools";
  bar.innerHTML = `
    <span class="ft-hint" hidden>Drag the cards, or use the arrows. Your order stays on this device.</span>
    <button type="button" class="ft-btn ft-reset" hidden>Reset order</button>
    <button type="button" class="ft-btn ft-toggle" aria-pressed="false">⇅ Arrange cards</button>`;
  strip.after(bar);
  const hint = bar.querySelector(".ft-hint");
  const reset = bar.querySelector(".ft-reset");
  const toggle = bar.querySelector(".ft-toggle");
  reset.disabled = sameOrder(current(), defaults);

  // Arrow buttons on every card, only shown while arranging.
  for (const el of cards()) {
    const k = keyOf(el);
    if (!k) continue;
    const name = el.querySelector("b")?.textContent.trim() || k;
    const arrows = document.createElement("span");
    arrows.className = "f-move";
    arrows.innerHTML = `<button type="button" class="f-mv" data-d="-1" aria-label="Move ${name} earlier"></button><button type="button" class="f-mv" data-d="1" aria-label="Move ${name} later"></button>`;
    el.append(arrows);
  }

  const arranging = () => strip.classList.contains("arranging");
  const setMode = (on) => {
    strip.classList.toggle("arranging", on);
    toggle.setAttribute("aria-pressed", String(on));
    toggle.textContent = on ? "Done" : "⇅ Arrange cards";
    hint.hidden = reset.hidden = !on;
    for (const el of cards()) {
      el.querySelectorAll(".f-mv").forEach((b) => (b.tabIndex = on ? 0 : -1));
    }
    if (on) strip.scrollLeft = 0;
  };
  setMode(false);

  toggle.addEventListener("click", () => setMode(!arranging()));
  reset.addEventListener("click", () => {
    place(defaults);
    save();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && arranging()) setMode(false);
  });

  // While arranging, a tap on a card must not open it; the arrows move it.
  strip.addEventListener(
    "click",
    (e) => {
      if (!arranging()) return;
      const btn = e.target.closest(".f-mv");
      if (!btn && e.target.closest("select")) return;
      e.preventDefault();
      if (!btn) return;
      const el = btn.closest(".feature");
      place(move(current(), keyOf(el), Number(btn.dataset.d)));
      save();
      btn.focus();
    },
    true,
  );

  // Dragging, with pointer events so mouse, pen and touch share one path.
  let drag = null;
  strip.addEventListener("pointerdown", (e) => {
    if (!arranging() || e.button !== 0 || e.target.closest(".f-mv, select")) return;
    const el = e.target.closest(".feature");
    if (!el || !keyOf(el)) return;
    e.preventDefault();
    drag = { el, id: e.pointerId, x: e.clientX, y: e.clientY, moved: false };
    el.setPointerCapture(e.pointerId);
  });
  strip.addEventListener("pointermove", (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 6) return;
    drag.moved = true;
    drag.el.classList.add("dragging");
    // Find the card under the finger and slot the dragged one before or after it.
    const over = cards().find((c) => {
      if (c === drag.el || c.hidden) return false;
      const r = c.getBoundingClientRect();
      return e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
    });
    if (over) {
      const list = cards();
      const after = list.indexOf(over) > list.indexOf(drag.el);
      over[after ? "after" : "before"](drag.el);
    }
    // Keep the page scrolling when dragging near the top or bottom edge.
    const edge = 60;
    if (e.clientY < edge) scrollBy(0, -12);
    else if (e.clientY > innerHeight - edge) scrollBy(0, 12);
  });
  const end = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    drag.el.classList.remove("dragging");
    if (drag.moved) save();
    drag = null;
  };
  strip.addEventListener("pointerup", end);
  strip.addEventListener("pointercancel", end);
}
