// Spotlight on the home page, two ways to see what's inside the Explore tiles:
//
//  1. A slideshow right under Trending that slides through a live preview of
//     every tile (Local weather, the next festivals, today's puzzle, where the
//     photos come from...) every few seconds, and comes back to the front page
//     photos every few slides. It pauses on hover, focus, touch, when the tab
//     is hidden or scrolled away, and never moves by itself for readers who
//     ask for reduced motion.
//  2. Tapping a tile opens the same preview inline under its row, with a
//     button to open the page. Ctrl/Cmd-click still opens the page directly.
//
// Previews are built in spotlight-lib.js. Local shows New York City until the
// reader sets their own zip on the Local page; nothing is stored for them here.

import { buildPreview, homePreview, slideOrder, localPlace, forecastUrl, weatherSummary, wrap } from "./spotlight-lib.js";
import { loadPlaces } from "./places-lib.js";

const strip = document.querySelector(".features");
const root = document.getElementById("spotlight");

const TILE_MS = 3000;
const HOME_MS = 4500;
const reduced = matchMedia("(prefers-reduced-motion: reduce)");

function el(tag, props = {}, children = []) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter((c) => c != null && c !== false));
  return node;
}
const read = (k) => {
  try {
    return JSON.parse(localStorage.getItem(k) || "null");
  } catch {
    return null;
  }
};
const getJson = (url, opts = { cache: "no-cache" }) =>
  fetch(url, opts)
    .then((r) => (r.ok ? r.json() : null))
    .catch(() => null);

// Weather for Local (and My places) in one Open-Meteo call, kept for 30 minutes.
async function weather(points) {
  const key = points.map((p) => `${(+p.lat).toFixed(2)},${(+p.lon).toFixed(2)}`).join("|");
  try {
    const c = JSON.parse(localStorage.getItem("spotWx") || "null");
    if (c && c.key === key && Date.now() - c.at < 30 * 60e3) return c.data;
  } catch {}
  const data = await getJson(forecastUrl(points.map((p) => p.lat), points.map((p) => p.lon)), {});
  if (data) {
    try {
      localStorage.setItem("spotWx", JSON.stringify({ key, at: Date.now(), data }));
    } catch {}
  }
  return data;
}

function tileInfo(t) {
  const key = [...t.classList].find((c) => c.startsWith("f-") && !["f-folded", "f-open"].includes(c))?.slice(2);
  return {
    key,
    name: t.querySelector(".f-txt b")?.dataset.name || t.querySelector(".f-txt b")?.textContent.trim() || "",
    icon: t.querySelector(".f-ico")?.textContent.trim() || "",
    href: t.getAttribute("href") || "",
    bg: getComputedStyle(t).backgroundImage,
  };
}

// ---------------------------------------------------------------- drawing a preview

function photoEl(p, cls) {
  const img = el("img", { className: cls, src: p.image, alt: "", loading: "lazy", decoding: "async" });
  img.referrerPolicy = "no-referrer";
  img.addEventListener("load", () => img.classList.add("loaded"), { once: true });
  img.addEventListener("error", () => img.remove(), { once: true });
  return img;
}

function visual(p) {
  if (p.days?.length) {
    return el("div", { className: "sp-wx" }, [
      p.big ? el("div", { className: "sp-big" }, [el("span", { className: "sp-big-ico", ariaHidden: "true", textContent: p.big.icon }), el("b", { textContent: p.big.value })]) : null,
      el(
        "div",
        { className: "sp-days" },
        p.days.map((d) =>
          el("span", { className: "sp-day" }, [
            el("small", { textContent: d.day }),
            el("span", { className: "sp-day-ico", ariaHidden: "true", textContent: d.icon }),
            el("b", { textContent: d.hi == null ? "—" : `${d.hi}°` }),
            el("small", { textContent: `${d.lo == null ? "—" : `${d.lo}°`}${d.rain ? ` · ☔${d.rain}%` : ""}` }),
          ]),
        ),
      ),
    ]);
  }
  if (p.bars?.length) {
    const max = Math.max(...p.bars.map((b) => b.value));
    return el(
      "div",
      { className: "sp-bars" },
      p.bars.map((b) =>
        el("span", { className: "sp-bar" }, [
          el("span", { className: "sp-bar-l", textContent: b.label }),
          el("span", { className: "sp-bar-t" }, [Object.assign(el("i"), { style: `width:${Math.max(8, (b.value / max) * 100)}%` })]),
          el("b", { textContent: String(b.value) }),
        ]),
      ),
    );
  }
  if (p.list?.length) {
    return el(
      "ul",
      { className: "sp-list" },
      p.list.map((x) => el("li", {}, [el("span", { ariaHidden: "true", textContent: x.icon }), el("b", { textContent: x.label }), el("small", { textContent: x.note ?? "" })])),
    );
  }
  if (p.photos?.length && !p.home) {
    return el(
      "div",
      { className: `sp-mosaic n${Math.min(p.photos.length, 4)}${p.blur ? " blur" : ""}${p.tall ? " tall" : ""}` },
      p.photos.slice(0, 4).map((ph) => photoEl(ph, "")),
    );
  }
  if (p.big) return el("div", { className: "sp-big solo" }, [el("span", { className: "sp-big-ico", textContent: p.big.icon })]);
  return el("div", { className: "sp-emoji", ariaHidden: "true", textContent: p.icon });
}

function body(p, { heading = "h3" } = {}) {
  return el("div", { className: "sp-body" }, [
    el("span", { className: "sp-kicker" }, [el("span", { ariaHidden: "true", textContent: p.icon }), ` ${p.name}`]),
    el(heading, { className: "sp-title", textContent: p.title }),
    p.sub ? el("p", { className: "sp-sub", textContent: p.sub }) : null,
    p.note ? el("p", { className: "sp-note", textContent: p.note }) : null,
    p.chips?.length ? el("div", { className: "sp-chips" }, p.chips.map((c) => el("span", { className: "sp-chip" }, [`${c.icon} `, c.label]))) : null,
    el("span", { className: "sp-cta" }, [p.cta, " →"]),
  ]);
}

function slideEl(p, bg) {
  const a = el("a", { className: `spot-slide s-${p.key}${p.home ? " home" : ""}`, href: p.href }, [
    p.home ? el("div", { className: "sp-home-bg" }, p.photos.slice(0, 5).map((ph, i) => photoEl(ph, `h${i}`))) : null,
    body(p),
    p.home ? null : el("div", { className: "sp-visual" }, [visual(p)]),
  ]);
  if (bg && bg !== "none") a.style.setProperty("--sp-bg", bg);
  a.setAttribute("aria-roledescription", "slide");
  return a;
}

// ---------------------------------------------------------------- the page

function init() {
  const ctx = { now: Date.now(), stories: [], localCard: read("localCard"), places: loadPlaces(), guess: read("guessWhere") };
  const local = localPlace(ctx.localCard);
  const tiles = () => [...strip.querySelectorAll(":scope > .feature")].filter((t) => !t.hidden);
  const previewFor = (t) => {
    const info = tileInfo(t);
    return info.key ? { info, p: buildPreview(info.key, info, ctx) } : null;
  };

  // The Local tile says New York City until the reader sets a zip.
  const localTile = document.getElementById("localCard");
  const paintLocalTile = () => {
    if (!local.isDefault || !localTile) return;
    const b = localTile.querySelector(".f-txt b");
    const s = localTile.querySelector(".f-txt span");
    const w = weatherSummary(ctx.wx);
    b.dataset.name = "Local";
    b.removeAttribute("data-i18n");
    s.removeAttribute("data-i18n");
    b.textContent = w ? `${w.temp}° New York City` : "New York City";
    s.textContent = "Weather & news · tap to set your zip";
    if (w) localTile.querySelector(".f-ico").textContent = w.icon;
  };
  paintLocalTile();

  // ------------------------------------------------ slideshow
  const track = el("div", { className: "spot-track" });
  const counter = el("span", { className: "spot-count", ariaHidden: "true" });
  const bar = el("span", { className: "spot-progress" }, [el("i")]);
  const prev = el("button", { type: "button", className: "spot-btn", ariaLabel: "Previous preview", textContent: "‹" });
  const next = el("button", { type: "button", className: "spot-btn", ariaLabel: "Next preview", textContent: "›" });
  const playBtn = el("button", { type: "button", className: "spot-btn spot-play" });
  const live = el("p", { className: "sr-only", ariaLive: "polite" });
  root.setAttribute("aria-roledescription", "carousel");
  root.replaceChildren(
    el("div", { className: "spot-head" }, [
      el("span", { className: "mood-label", textContent: "✨ Inside the tiles" }),
      el("span", { className: "spot-ctrl" }, [counter, prev, playBtn, next]),
    ]),
    el("div", { className: "spot-viewport" }, [track]),
    bar,
    live,
  );

  let slides = [];
  let index = 0;
  let timer = 0;
  let userPaused = reduced.matches;
  const holds = new Set();

  const rebuild = () => {
    const byKey = new Map();
    for (const t of tiles()) {
      const r = previewFor(t);
      if (r?.p) byKey.set(r.info.key, { p: r.p, bg: r.info.bg });
    }
    const home = homePreview(ctx);
    if (home) byKey.set("home", { p: home, bg: "" });
    const order = slideOrder([...byKey.keys()].filter((k) => k !== "home"), { home: !!home }).filter((k) => byKey.has(k));
    const was = slides[index]?.key;
    slides = order.map((k) => ({ key: k, ...byKey.get(k) }));
    track.replaceChildren(...slides.map((s, i) => {
      const a = slideEl(s.p, s.bg);
      a.setAttribute("aria-label", `${i + 1} of ${slides.length}: ${s.p.name}`);
      if (s.key === "home") a.addEventListener("click", (e) => {
        e.preventDefault();
        document.getElementById("hero")?.scrollIntoView({ behavior: reduced.matches ? "auto" : "smooth", block: "start" });
      });
      return a;
    }));
    root.hidden = !slides.length;
    // While the first data is arriving, stay on the first slide; after that,
    // keep showing the same slide if it's still there.
    const keep = holds.has("loading") ? 0 : slides.findIndex((s) => s.key === was);
    show(keep >= 0 ? keep : Math.min(index, slides.length - 1), false);
  };

  const running = () => !userPaused && !holds.size && slides.length > 1;
  const schedule = () => {
    clearTimeout(timer);
    bar.classList.remove("run");
    playBtn.textContent = userPaused ? "▶" : "❚❚";
    playBtn.ariaLabel = userPaused ? "Play slideshow" : "Pause slideshow";
    root.classList.toggle("paused", !running());
    if (!running()) return;
    const ms = slides[index]?.key === "home" ? HOME_MS : TILE_MS;
    bar.style.setProperty("--spot-ms", `${ms}ms`);
    void bar.offsetWidth; // restart the progress bar
    bar.classList.add("run");
    timer = setTimeout(() => show(index + 1, false), ms);
  };

  function show(i, announce = true) {
    if (!slides.length) return;
    index = wrap(i, slides.length);
    track.style.transform = `translateX(${-index * 100}%)`;
    [...track.children].forEach((s, n) => {
      const on = n === index;
      s.classList.toggle("on", on);
      s.inert = !on;
      s.toggleAttribute("aria-hidden", !on);
    });
    counter.textContent = `${index + 1} / ${slides.length}`;
    if (announce) live.textContent = `${slides[index].p.name}: ${slides[index].p.title}`;
    schedule();
  }

  prev.onclick = () => show(index - 1);
  next.onclick = () => show(index + 1);
  playBtn.onclick = () => {
    userPaused = !userPaused;
    schedule();
  };

  // Pause while the reader is looking closely, or can't see it.
  const hold = (why, on) => {
    on ? holds.add(why) : holds.delete(why);
    schedule();
  };
  root.addEventListener("pointerenter", (e) => e.pointerType === "mouse" && hold("hover", true));
  root.addEventListener("pointerleave", (e) => e.pointerType === "mouse" && hold("hover", false));
  root.addEventListener("focusin", () => hold("focus", true));
  root.addEventListener("focusout", (e) => !root.contains(e.relatedTarget) && hold("focus", false));
  document.addEventListener("visibilitychange", () => hold("hidden", document.hidden));
  new IntersectionObserver(([e]) => hold("away", !e.isIntersecting), { threshold: 0.4 }).observe(root);
  reduced.addEventListener?.("change", () => {
    userPaused = reduced.matches;
    schedule();
  });

  // Swipe on touch screens; a touch also pauses for a while.
  let touchTimer = 0;
  let swipe = null;
  track.addEventListener("pointerdown", (e) => {
    if (e.pointerType === "mouse") return;
    swipe = { x: e.clientX, y: e.clientY };
    clearTimeout(touchTimer);
    hold("touch", true);
  });
  track.addEventListener("pointerup", (e) => {
    if (!swipe) return;
    const dx = e.clientX - swipe.x;
    swipe = null;
    if (Math.abs(dx) > 40) {
      track.dataset.swiped = "1";
      show(index + (dx < 0 ? 1 : -1));
    }
    touchTimer = setTimeout(() => hold("touch", false), 8000);
  });
  track.addEventListener("pointercancel", () => {
    swipe = null;
    touchTimer = setTimeout(() => hold("touch", false), 8000);
  });
  track.addEventListener(
    "click",
    (e) => {
      if (track.dataset.swiped) {
        delete track.dataset.swiped;
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    },
    true,
  );
  root.addEventListener("keydown", (e) => {
    if (e.key === "ArrowLeft") show(index - 1);
    else if (e.key === "ArrowRight") show(index + 1);
  });

  // ------------------------------------------------ tap a tile to expand it
  let panel = null;
  let openTile = null;
  const close = () => {
    panel?.remove();
    openTile?.classList.remove("f-open");
    openTile?.setAttribute("aria-expanded", "false");
    panel = openTile = null;
    hold("panel", false);
  };
  const expand = (t, p, bg) => {
    const same = openTile === t;
    close();
    if (same) return;
    openTile = t;
    t.classList.add("f-open");
    t.setAttribute("aria-expanded", "true");
    // The panel goes under the last tile on the same row, spanning the grid.
    const row = tiles().filter((x) => !x.classList.contains("f-folded") && x.offsetTop === t.offsetTop);
    const after = row[row.length - 1] ?? t;
    const open = el("a", { className: "chip on sp-open", href: p.href }, [p.cta, " →"]);
    const x = el("button", { type: "button", className: "sp-x", ariaLabel: `Close ${p.name} preview`, textContent: "×", onclick: () => (close(), t.focus()) });
    panel = el("section", { className: `spot-panel s-${p.key}`, id: "spotPanel", ariaLabel: `${p.name} preview` }, [
      x,
      body({ ...p, cta: "" }, { heading: "h2" }),
      el("div", { className: "sp-visual" }, [visual(p)]),
      el("div", { className: "sp-panel-foot" }, [open]),
    ]);
    panel.querySelector(".sp-cta")?.remove();
    if (bg && bg !== "none") panel.style.setProperty("--sp-bg", bg);
    after.after(panel);
    t.setAttribute("aria-controls", "spotPanel");
    hold("panel", true);
    const r = panel.getBoundingClientRect();
    if (r.bottom > innerHeight) panel.scrollIntoView({ behavior: reduced.matches ? "auto" : "smooth", block: "nearest" });
  };

  strip.addEventListener("click", (e) => {
    if (e.defaultPrevented || strip.classList.contains("arranging")) return;
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button) return;
    const t = e.target.closest(".feature");
    if (!t || !t.matches("a") || e.target.closest("select")) return;
    const r = previewFor(t);
    if (!r?.p) return;
    e.preventDefault();
    expand(t, r.p, r.info.bg);
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && panel) {
      const t = openTile;
      close();
      t?.focus();
    }
  });
  let width = innerWidth;
  addEventListener("resize", () => {
    if (innerWidth !== width) (width = innerWidth), close();
  });
  // Reordering or folding the tiles moves rows around; start fresh.
  new MutationObserver((list) => {
    if (panel && list.some((m) => [...m.addedNodes].some((n) => n.classList?.contains("feature")) || [...m.removedNodes].includes(panel))) close();
  }).observe(strip, { childList: true });
  document.getElementById("featuresTools")?.addEventListener("click", close);

  // ------------------------------------------------ data
  holds.add("loading");
  rebuild();
  const go = async () => {
    const points = [local, ...ctx.places.filter((p) => Number.isFinite(+p.lat) && Number.isFinite(+p.lon)).slice(0, 4)];
    const tasks = {
      news: getJson("data/news.json"),
      events: getJson("events.json", {}),
      games: getJson("data/games.json"),
      digests: getJson("data/digests.json"),
      weeks: getJson("data/weekly.json"),
      landmarks: getJson("landmarks.json", {}),
      wx: weather(points),
    };
    const done = (name, fn) => tasks[name].then((v) => {
      if (v) fn(v);
      rebuild();
      if (name === "wx") paintLocalTile();
    });
    await Promise.all([
      done("news", (v) => ((ctx.stories = v.stories ?? []), (ctx.updated = v.updated))),
      done("events", (v) => (ctx.events = v.items ?? [])),
      done("games", (v) => (ctx.games = [...(v.games ?? [])].sort((a, b) => b.date.localeCompare(a.date)))),
      done("digests", (v) => (ctx.digests = [...(v.digests ?? [])].sort((a, b) => b.date.localeCompare(a.date)))),
      done("weeks", (v) => (ctx.weeks = [...(v.weeks ?? [])].sort((a, b) => b.start.localeCompare(a.start)))),
      done("landmarks", (v) => (ctx.landmarks = v.landmarks ?? [])),
      done("wx", (v) => {
        const list = Array.isArray(v) ? v : [v];
        ctx.wx = list[0];
        ctx.placesWx = list.slice(1);
      }),
    ]);
  };
  // Start sliding once everything is in, or after a few seconds if something is slow.
  const ready = () => holds.has("loading") && hold("loading", false);
  setTimeout(ready, 4000);
  (window.requestIdleCallback ?? ((f) => setTimeout(f, 300)))(() => go().finally(ready));
}

if (strip && root) init();
