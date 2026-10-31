// For My Life, R3 screens: the Plan tab (dates to remember, bill comparison),
// the History tab, read-aloud, and the shared household. life.js passes in its
// small helpers so both files build the page the same way. Nothing here asks
// for names, contact details, addresses or account numbers: dates, fixed
// choices and amounts only.

import * as P from "./life-plan.js";
import * as V from "./life-voice.js";
import * as S from "./life-share.js";

const dayFmt = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString([], { weekday: "short", month: "short", day: "numeric", year: "numeric" });
const when = (n) => (n === 0 ? "today" : n === 1 ? "tomorrow" : `in ${n} days`);

export function createR3({ el, chip, store, L, getState, renderAll, showTab }) {
  // ---------------------------------------------------------- sync
  let pushTimer = null;
  let syncNote = "";
  const schedulePush = () => {
    if (!S.loadShare()) return;
    clearTimeout(pushTimer);
    pushTimer = setTimeout(async () => {
      try {
        const r = await S.push();
        if (r.conflict) {
          syncNote = "Someone else in your household changed it first, so their version is shown.";
          getState().profile = L.loadProfile();
          renderAll();
        } else syncNote = r.error ? "Couldn't sync just now. We'll try again after your next change." : "";
      } catch {
        syncNote = "Couldn't sync just now. We'll try again after your next change.";
      }
    }, 1500);
  };
  const save = (k, v) => {
    store.set(k, v);
    if (S.SHARED_KEYS.includes(k)) schedulePush();
  };

  async function pullShared() {
    if (!S.loadShare()) return;
    try {
      const r = await S.pull();
      if (r.gone) syncNote = "The shared household was stopped, so this device is no longer sharing. Your copy stays here.";
      if (r.updated) getState().profile = L.loadProfile();
      if (r.gone || r.updated) renderAll();
    } catch {}
  }

  // A share link opened on this device: show what it holds before using it.
  let join = null;
  async function checkJoin() {
    const j = S.parseJoin(location.hash);
    if (!j) return;
    history.replaceState(null, "", location.pathname);
    try {
      const pv = await S.preview(j);
      join = pv ? { pv } : { gone: true };
    } catch {
      join = { failed: true };
    }
    showTab("briefing");
    renderAll();
  }

  function joinCard() {
    if (!join) return null;
    const close = () => ((join = null), renderAll());
    if (!join.pv)
      return el("section", { className: "lc-setup-card life-join" }, [
        el("h2", { textContent: join.gone ? "This shared household isn't there any more" : "We couldn't open this shared household" }),
        el("p", { textContent: join.gone ? "It was stopped, or it expired after 90 days without changes. Ask for a new link." : "Try the link again in a minute." }),
        chip("OK", close),
      ]);
    const b = join.pv.bundle ?? {};
    const answers = b.household ? L.answered(b.household).length : 0;
    return el("section", { className: "lc-setup-card life-join" }, [
      el("h2", { textContent: "Join this shared household?" }),
      el("p", {
        textContent: `It has ${answers} household answer${answers === 1 ? "" : "s"}, ${(b.lifeDates ?? []).length} date${(b.lifeDates ?? []).length === 1 ? "" : "s"}, ${(b.lifeBills ?? []).length} bill${(b.lifeBills ?? []).length === 1 ? "" : "s"}, ${Object.keys(b.lifeActions ?? {}).length} saved step${Object.keys(b.lifeActions ?? {}).length === 1 ? "" : "s"} and ${(b.lifeWatch ?? []).length} watched topic${(b.lifeWatch ?? []).length === 1 ? "" : "s"}. Last changed ${new Date(join.pv.updated).toLocaleString()}.`,
      }),
      el("p", { className: "lc-note", textContent: "Joining replaces this device's answers, dates, bills and saved steps with the shared ones. Your history stays yours." }),
      el("p", { className: "brief-actions" }, [
        el("button", {
          type: "button",
          className: "chip on",
          textContent: "Join",
          onclick: () => {
            join.pv.confirm();
            join = null;
            getState().profile = L.loadProfile();
            renderAll();
          },
        }),
        chip("Not now", close),
      ]),
    ]);
  }

  // ---------------------------------------------------------- read aloud
  let speaking = false;
  function readAloud(result, englishStory) {
    const lang = store.get("lifeVoiceLang", "en");
    const out = el("span", { className: "lc-note", ariaLive: "polite" });
    const can = typeof speechSynthesis !== "undefined";
    const stop = () => {
      speechSynthesis.cancel();
      speaking = false;
      btn.textContent = "🔊 Read aloud";
    };
    const btn = chip(speaking ? "⏹ Stop" : "🔊 Read aloud", () => {
      if (!can) return (out.textContent = "This browser can't read aloud.");
      if (speaking) return stop();
      const tag = V.VOICE_LANGS[lang].tag;
      const voice = V.voiceFor(speechSynthesis.getVoices(), tag);
      if (!voice && lang !== "en") return (out.textContent = `This device has no ${V.VOICE_LANGS[lang].name} voice. You can add one in your device's speech settings.`);
      const lines = V.spokenSummary(result, lang, { englishStory });
      speaking = true;
      btn.textContent = "⏹ Stop";
      out.textContent = lang === "en" ? "" : "A short summary in your language. Figures are on the page.";
      lines.forEach((text, i) => {
        const u = new SpeechSynthesisUtterance(text);
        u.lang = tag;
        if (voice) u.voice = voice;
        if (i === lines.length - 1) u.onend = u.onerror = stop;
        speechSynthesis.speak(u);
      });
    });
    const select = el(
      "select",
      { ariaLabel: "Language to read in", onchange: (e) => (store.set("lifeVoiceLang", e.target.value), speaking && stop()) },
      Object.entries(V.VOICE_LANGS).map(([k, v]) => el("option", { value: k, textContent: v.name, selected: k === lang })),
    );
    return el("p", { className: "brief-actions life-voice" }, [btn, select, out]);
  }

  // ---------------------------------------------------------- plan tab
  function datesSection() {
    const dates = P.cleanDates(store.get(P.DATES_KEY, []));
    const list = P.upcoming(dates, { days: 120 });
    const kind = el("select", { id: "d-kind" }, Object.entries(P.DATE_KINDS).map(([k, v]) => el("option", { value: k, textContent: `${v.icon} ${v.label}` })));
    const date = el("input", { id: "d-date", type: "date", min: new Date().toISOString().slice(0, 10) });
    const msg = el("span", { className: "lc-note", ariaLive: "polite" });
    const add = chip("Add date", () => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date.value)) return (msg.textContent = "Pick a date first.");
      save(P.DATES_KEY, P.cleanDates([...dates, { id: Math.random().toString(36).slice(2, 10), kind: kind.value, date: date.value }]));
      renderPlan();
    });
    const ics = chip("📅 Add to my calendar (.ics)", () => {
      const a = el("a", { href: URL.createObjectURL(new Blob([P.toICS(list)], { type: "text/calendar" })), download: "for-my-life-dates.ics" });
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    });
    return el("section", { className: "life-card life-plan" }, [
      el("h3", { textContent: "📅 Dates that matter" }),
      el("p", { className: "lc-note", textContent: "Add a renewal or deadline by type and date. Scheduled official releases that move rates and jobs figures show up here too." }),
      el("div", { className: "life-inputs" }, [
        el("label", { className: "life-in", htmlFor: "d-kind" }, [el("span", { textContent: "What" }), kind]),
        el("label", { className: "life-in", htmlFor: "d-date" }, [el("span", { textContent: "When" }), date]),
      ]),
      el("p", { className: "brief-actions" }, [add, list.length ? ics : null, msg]),
      list.length
        ? el(
            "ul",
            { className: "life-dates" },
            list.map((d) =>
              el("li", { className: d.own ? "own" : "official" }, [
                el("b", { textContent: `${d.icon} ${d.title}` }),
                el("span", { textContent: `${dayFmt(d.date)}, ${when(P.daysUntil(d.date))}` }),
                d.tip ? el("small", { textContent: d.tip }) : null,
                d.source ? el("a", { href: d.source, target: "_blank", rel: "noopener", textContent: "Official schedule" }) : null,
                d.own ? chip("Remove", () => (save(P.DATES_KEY, dates.filter((x) => x.id !== d.id)), renderPlan())) : null,
              ]),
            ),
          )
        : el("p", { textContent: "Nothing in the next four months yet." }),
    ]);
  }

  function billsSection() {
    const data = getState().data;
    const bills = P.cleanBills(store.get(P.BILLS_KEY, []));
    const rows = P.compareBills(bills, data);
    const kind = el("select", { id: "b-kind", onchange: () => (usageWrap.hidden = !P.BILL_KINDS[kind.value].unit) }, Object.entries(P.BILL_KINDS).map(([k, v]) => el("option", { value: k, textContent: `${v.icon} ${v.label}` })));
    const month = el("input", { id: "b-month", type: "month", max: new Date().toISOString().slice(0, 7) });
    const amount = el("input", { id: "b-amount", type: "number", inputMode: "decimal", min: "0", step: "0.01" });
    const usage = el("input", { id: "b-usage", type: "number", inputMode: "decimal", min: "0", step: "any" });
    const usageWrap = el("label", { className: "life-in", htmlFor: "b-usage" }, [el("span", { textContent: "Usage (optional)" }), usage]);
    usageWrap.hidden = !P.BILL_KINDS[kind.value].unit;
    const msg = el("span", { className: "lc-note", ariaLive: "polite" });
    const add = chip("Add bill", () => {
      const [bill] = P.cleanBills([{ kind: kind.value, month: month.value, amount: amount.value, ...(usage.value && !usageWrap.hidden && { usage: usage.value }) }]);
      if (!bill) return (msg.textContent = "Add the month and the total.");
      // One bill per kind and month: a second entry replaces the first.
      save(P.BILLS_KEY, [...bills.filter((b) => b.kind !== bill.kind || b.month !== bill.month), bill]);
      renderPlan();
    });
    return el("section", { className: "life-card life-bills" }, [
      el("h3", { textContent: "🧾 Compare your bills" }),
      el("p", { className: "lc-note", textContent: "Enter just the month and the total. We compare it with your earlier bill and with the official price change over the same months. There's no place for account numbers or addresses, and none is needed." }),
      el("div", { className: "life-inputs" }, [
        el("label", { className: "life-in", htmlFor: "b-kind" }, [el("span", { textContent: "Bill" }), kind]),
        el("label", { className: "life-in", htmlFor: "b-month" }, [el("span", { textContent: "Month" }), month]),
        el("label", { className: "life-in", htmlFor: "b-amount" }, [el("span", { textContent: "Total ($)" }), amount]),
        usageWrap,
      ]),
      el("p", { className: "brief-actions" }, [add, msg]),
      ...rows.map((r) =>
        el("div", { className: "life-bill" }, [
          el("p", { className: "lc-h", textContent: `${r.icon} ${r.label}` }),
          ...r.lines.map((t) => el("p", { textContent: t })),
          r.source ? el("p", { className: "lc-note" }, ["Source: ", el("a", { href: r.source.link, target: "_blank", rel: "noopener", textContent: r.source.label }), ` · ${r.source.publisher}`]) : null,
        ]),
      ),
      bills.length
        ? el("details", {}, [
            el("summary", { textContent: `Your bills (${bills.length})` }),
            el(
              "ul",
              {},
              bills.map((b, i) =>
                el("li", {}, [`${P.BILL_KINDS[b.kind].icon} ${P.monthLabel(b.month)}: $${b.amount}${b.usage ? ` · ${b.usage} ${P.BILL_KINDS[b.kind].unit}` : ""} `, chip("Remove", () => (save(P.BILLS_KEY, bills.filter((_, j) => j !== i)), renderPlan()))]),
              ),
            ),
          ])
        : null,
    ]);
  }

  function renderPlan() {
    document.getElementById("panel-plan").replaceChildren(
      el("p", { className: "lc-note", textContent: "Plan ahead with your own dates and bills. Like everything here, they stay on this device unless you share your household." }),
      el("div", { className: "life-cards" }, [datesSection(), billsSection()]),
    );
  }

  // ---------------------------------------------------------- history tab
  function record(result) {
    const { data } = getState();
    if (!data || !result?.covered) return;
    store.set(P.HISTORY_KEY, P.recordHistory(store.get(P.HISTORY_KEY, []), result, data));
  }

  function renderHistory() {
    const panel = document.getElementById("panel-history");
    const hist = store.get(P.HISTORY_KEY, []);
    const domains = [...new Set(hist.map((h) => h.domain))].filter((d) => L.DOMAINS[d]);
    const APPLY = { applies: "Applied to you", may_apply: "May have applied", does_not_apply: "Didn't reach you directly", insufficient_information: "Not enough to say" };
    panel.replaceChildren(
      el("p", { className: "lc-note", textContent: "What your briefing said on the days you visited, kept on this device for 180 days. A new line appears only when something changed." }),
      domains.length
        ? el(
            "div",
            { className: "life-cards" },
            domains.map((d) =>
              el("article", { className: "life-card" }, [
                el("h3", { textContent: `${L.DOMAINS[d].icon} ${L.DOMAINS[d].name}` }),
                el(
                  "ol",
                  { className: "life-history" },
                  P.changesFor(hist, d)
                    .slice(0, 12)
                    .map((h) => el("li", {}, [el("b", { textContent: dayFmt(h.day) }), ` · ${h.headline} `, el("small", { textContent: `${APPLY[h.applicability] ?? ""}${h.figure ? ` · figure for ${h.figure.date}` : ""}` })])),
                ),
              ]),
            ),
          )
        : el("p", { textContent: "Nothing yet. Each time you open your briefing, what it said is added here." }),
      hist.length ? el("p", { className: "brief-actions" }, [chip("🗑 Clear history", () => confirm("Clear your history on this device?") && (store.set(P.HISTORY_KEY, []), renderHistory()))]) : null,
    );
  }

  // ---------------------------------------------------------- sharing (profile)
  function shareSection() {
    const s = S.loadShare();
    const msg = el("p", { className: "lc-note", ariaLive: "polite", textContent: syncNote });
    const what = "Shares your answers, dates, bills, saved steps and watched topics. History stays on each device.";
    if (!s && !S.newSharesAllowed())
      return el("section", { className: "life-card life-share" }, [
        el("h3", { textContent: "👪 Share with your household" }),
        el("p", { textContent: "New share links are paused for locked households. A link today can both see and change the shared copy, and we don't yet have view-only links that our server can enforce, so we won't offer a permission switch that wouldn't hold." }),
        el("p", { className: "lc-note", textContent: "Meanwhile, an encrypted backup (in the private lock settings below) moves your household to another browser, opened with your recovery key." }),
      ]);
    if (!s)
      return el("section", { className: "life-card life-share" }, [
        el("h3", { textContent: "👪 Share with your household" }),
        el("p", { textContent: `Get a private link for the people you live with. ${what} No sign-in, no names or contact details.` }),
        el("p", { className: "lc-note", textContent: "It's encrypted on this device before it's sent. The key is only in the link, so we can't read it. Anyone with the link can see and change it. Stopping deletes it at once, and it expires after 90 days without changes." }),
        el("p", { className: "brief-actions" }, [
          chip("Create a share link", async () => {
            msg.textContent = "Creating…";
            try {
              await S.startSharing();
              syncNote = "";
              renderAll();
            } catch {
              msg.textContent = "Sharing isn't available right now. Try again later.";
            }
          }),
        ]),
        msg,
      ]);
    const link = S.linkFor(location.origin, s);
    const input = el("input", { type: "text", readOnly: true, value: link, ariaLabel: "Share link", onfocus: (e) => e.target.select() });
    return el("section", { className: "life-card life-share" }, [
      el("h3", { textContent: "👪 Shared household" }),
      el("p", { textContent: `This device is sharing. ${what} Changes sync when you make them and when you open this page.` }),
      el("p", { className: "lc-note", textContent: "Anyone with the link can see and change the shared copy. Your PIN protects only this browser's copy: locking, or changing your PIN, doesn't stop the link. Only “Stop sharing for everyone” does." }),
      input,
      el("p", { className: "brief-actions" }, [
        chip("Copy link", async () => {
          try {
            await navigator.clipboard.writeText(link);
            msg.textContent = "Copied. Send it only to people in your household.";
          } catch {
            input.select();
          }
        }),
        navigator.share ? chip("Send…", () => navigator.share({ title: "Our household on For My Life", url: link }).catch(() => {})) : null,
        chip("Stop sharing for everyone", async () => {
          if (!confirm("Delete the shared copy now? Everyone's link stops working. Your answers stay on this device.")) return;
          await S.stopSharing();
          renderAll();
        }),
        chip("Leave on this device", () => {
          if (!confirm("Stop syncing this device? The shared copy stays for the others.")) return;
          S.leave();
          renderAll();
        }),
      ]),
      msg,
    ]);
  }

  async function forget() {
    if (S.loadShare()) await S.stopSharing().catch(() => {});
  }

  return { save, schedulePush, pullShared, checkJoin, joinCard, readAloud, renderPlan, renderHistory, record, shareSection, forget };
}
