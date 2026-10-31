// "For My Life": what the news and the official numbers may mean for a
// reader's household. Pure functions, so every rule is tested
// (test/life.test.mjs) and runs the same in the browser and in Node.
//
// Privacy: the profile lives in this browser's localStorage only. The rules,
// the sums and the wording all run here, on the device. Nothing about the
// household is sent to the server; feedback sends only the rule and a reason.
//
// The pipeline is deterministic: official figure (household.json) → is it
// fresh? → which mechanism → does it reach this household (applies / may
// apply / doesn't apply / not enough to say) → a sum only when every input is
// known → wording from fixed templates, each sentence citing its evidence.
// No AI writes or guesses anything here.

export const FLAGS = { r2: false, r3: false };
export const PROFILE_KEY = "household";
export const SEEN_KEY = "lifeSeen";
export const HIDDEN_KEY = "lifeHidden";
export const ACTIONS_KEY = "lifeActions";
export const WATCH_KEY = "lifeWatch";
export const SCENARIO_LABEL = "Scenario, not a forecast";

// ---------------------------------------------------------------- profile

const opt = (value, label) => ({ value, label });
export const US_STATES = "AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY".split(" ");
export const COUNTRIES = [
  opt("US", "United States"),
  opt("GB", "United Kingdom"),
  opt("CA", "Canada"),
  opt("IN", "India"),
  opt("AU", "Australia"),
  opt("DE", "Germany"),
  opt("FR", "France"),
  opt("other", "Somewhere else"),
];
export const CURRENCY = { US: "USD", GB: "GBP", CA: "CAD", IN: "INR", AU: "AUD", DE: "EUR", FR: "EUR" };
// Countries whose official figures are connected. Everywhere else is a known gap.
export const COVERED = new Set(["US"]);

// The minimal profile first (region, home, work, ages, interests), then
// optional details that only sharpen the sums. Amounts are ranges.
export const FIELDS = {
  country: { group: "basic", label: "Where you live", options: COUNTRIES },
  state: { group: "basic", label: "State (optional)", options: US_STATES.map((s) => opt(s, s)), when: (p) => value(p, "country") === "US" },
  home: {
    group: "basic",
    label: "Your home",
    options: [opt("rent", "Rent"), opt("mortgage", "Own, with a mortgage"), opt("owned", "Own, paid off"), opt("family", "Live with family")],
  },
  industry: {
    group: "basic",
    label: "Work",
    options: [
      opt("healthcare", "Health care"),
      opt("education", "Education"),
      opt("retail", "Retail or hospitality"),
      opt("tech", "Tech"),
      opt("finance", "Finance or insurance"),
      opt("manufacturing", "Manufacturing"),
      opt("construction", "Construction or trades"),
      opt("transport", "Transport or logistics"),
      opt("government", "Government"),
      opt("energy", "Energy or utilities"),
      opt("agriculture", "Farming or food"),
      opt("other", "Something else"),
      opt("none", "Not working / retired / student"),
    ],
  },
  ages: {
    group: "basic",
    label: "Who lives with you (ages)",
    multi: true,
    options: [opt("0-4", "Under 5"), opt("5-17", "5–17"), opt("18-24", "18–24"), opt("25-44", "25–44"), opt("45-64", "45–64"), opt("65+", "65 and over")],
  },
  interests: {
    group: "basic",
    label: "What to keep an eye on",
    multi: true,
    options: [opt("fuel", "⛽ Fuel"), opt("energy", "💡 Home energy"), opt("groceries", "🛒 Groceries & prices"), opt("rates", "🏦 Interest rates")],
  },
  car: {
    group: "detail",
    label: "Your car",
    options: [opt("gasoline", "Gasoline"), opt("hybrid", "Hybrid"), opt("diesel", "Diesel"), opt("electric", "Electric"), opt("none", "No car")],
  },
  gallons: {
    group: "detail",
    label: "Fuel a month",
    range: true,
    unit: "gallon",
    options: [opt("0-20", "Under 20 gal"), opt("20-40", "20–40 gal"), opt("40-60", "40–60 gal"), opt("60-80", "60–80 gal"), opt("80-120", "80–120 gal"), opt("120+", "Over 120 gal")],
    when: (p) => ["gasoline", "hybrid", "diesel"].includes(value(p, "car")),
  },
  utilities: { group: "detail", label: "Energy bills", options: [opt("separate", "I pay them"), opt("included", "Included in rent")] },
  heating: {
    group: "detail",
    label: "Heating",
    options: [opt("gas", "Natural gas"), opt("electric", "Electric"), opt("heatpump", "Heat pump"), opt("oil", "Heating oil"), opt("other", "Other")],
  },
  kwh: {
    group: "detail",
    label: "Electricity a month",
    range: true,
    unit: "kWh",
    options: [opt("0-500", "Under 500 kWh"), opt("500-750", "500–750 kWh"), opt("750-1000", "750–1,000 kWh"), opt("1000-1500", "1,000–1,500 kWh"), opt("1500+", "Over 1,500 kWh")],
  },
  mortgageType: {
    group: "detail",
    label: "Mortgage rate",
    options: [opt("fixed", "Fixed"), opt("variable", "Variable / adjustable")],
    when: (p) => value(p, "home") === "mortgage",
  },
  groceries: {
    group: "detail",
    label: "Groceries a month",
    range: true,
    unit: "USD",
    options: [opt("0-400", "Under $400"), opt("400-700", "$400–700"), opt("700-1000", "$700–1,000"), opt("1000-1500", "$1,000–1,500"), opt("1500+", "Over $1,500")],
  },
  savings: {
    group: "detail",
    label: "Savings",
    range: true,
    unit: "USD",
    options: [opt("none", "None"), opt("0-5000", "Under $5k"), opt("5000-25000", "$5k–25k"), opt("25000-100000", "$25k–100k"), opt("100000+", "Over $100k")],
  },
};

export const emptyProfile = () => ({ version: 0, fields: {} });

// "unknown" is not "none": a field nobody answered is unknown.
export function value(profile, key) {
  const f = profile?.fields?.[key];
  if (!f || f.value == null || f.value === "" || (Array.isArray(f.value) && !f.value.length && !f.confirmedEmpty)) return "unknown";
  return f.value;
}

export function setField(profile, key, v, { provenance = "user_entered", now = Date.now() } = {}) {
  if (!FIELDS[key]) throw new Error(`unknown field ${key}`);
  const fields = { ...(profile?.fields ?? {}) };
  if (v == null || v === "" || v === "unknown") delete fields[key];
  else fields[key] = { value: v, provenance, updatedAt: new Date(now).toISOString() };
  return { version: (profile?.version ?? 0) + 1, fields };
}

export function loadProfile(storage = globalThis.localStorage) {
  try {
    const p = JSON.parse(storage?.getItem(PROFILE_KEY) ?? "null");
    if (p && typeof p === "object" && p.fields && typeof p.fields === "object") return p;
  } catch {}
  return emptyProfile();
}

export function saveProfile(profile, storage = globalThis.localStorage) {
  try {
    storage?.setItem(PROFILE_KEY, JSON.stringify(profile));
  } catch {}
}

export function deleteProfile(storage = globalThis.localStorage) {
  for (const k of [PROFILE_KEY, SEEN_KEY, HIDDEN_KEY, ACTIONS_KEY, WATCH_KEY]) {
    try {
      storage?.removeItem(k);
    } catch {}
  }
}

export const answered = (profile) => Object.keys(FIELDS).filter((k) => value(profile, k) !== "unknown");
export function completeness(profile) {
  const basic = Object.keys(FIELDS).filter((k) => FIELDS[k].group === "basic" && k !== "state");
  const done = basic.filter((k) => value(profile, k) !== "unknown").length;
  return { done, of: basic.length, details: answered(profile).filter((k) => FIELDS[k].group === "detail").length };
}
export const labelOf = (key, v) => {
  const f = FIELDS[key];
  const one = (x) => f?.options?.find((o) => o.value === x)?.label ?? x;
  return Array.isArray(v) ? v.map(one).join(", ") : one(v);
};

// "40-60" → {min: "40", max: "60"}, "120+" → {min: "120", max: null} (open-ended).
export function parseRange(s) {
  const m = /^(\d+(?:\.\d+)?)(?:-(\d+(?:\.\d+)?)|(\+))?$/.exec(String(s ?? "").trim());
  if (!m) return null;
  return { min: m[1], max: m[3] ? null : (m[2] ?? m[1]) };
}

// ---------------------------------------------------------------- exact decimals

// Money sums use scaled integers, never floating point, and round only for display.
const SCALE = 10n ** 9n;
export function toD(x) {
  if (typeof x === "bigint") return x;
  const s = typeof x === "number" ? x.toFixed(9) : String(x ?? "").trim();
  const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(s);
  if (!m) throw new Error(`not a number: ${x}`);
  const frac = (m[3] ?? "").slice(0, 9).padEnd(9, "0");
  const v = BigInt(m[2]) * SCALE + BigInt(frac);
  return m[1] ? -v : v;
}
const mulD = (a, b) => (a * b) / SCALE;
const divInt = (a, n) => a / BigInt(n);
export function fixed(d, places = 2) {
  const neg = d < 0n;
  let v = neg ? -d : d;
  const unit = 10n ** BigInt(9 - places);
  v = (v + unit / 2n) / unit; // half away from zero
  const s = v.toString().padStart(places + 1, "0");
  const out = places ? `${s.slice(0, -places)}.${s.slice(-places)}` : s;
  return neg && v !== 0n ? `-${out}` : out;
}

// ---------------------------------------------------------------- scenarios

// Each formula names its inputs with the unit and period they must have.
// A missing or mismatched input blocks the sum with a reason (never a guess).
export const FORMULAS = {
  "fuel@1": {
    title: "Fuel",
    inputs: { delta: { unit: "USD/gallon", label: "price change per gallon" }, volume: { unit: "gallon", period: "month", label: "gallons a month" } },
    out: "USD/month",
    calc: ({ delta, volume }) => mulD(delta, volume),
    excludes: ["local differences from the national average"],
  },
  "power@1": {
    title: "Electricity",
    inputs: { delta: { unit: "USD/kWh", label: "rate change per kWh" }, volume: { unit: "kWh", period: "month", label: "kWh a month" } },
    out: "USD/month",
    calc: ({ delta, volume }) => mulD(delta, volume),
    excludes: ["fixed charges", "taxes and fees"],
  },
  "heat@1": {
    title: "Natural gas",
    inputs: { delta: { unit: "USD/therm", label: "rate change per therm" }, volume: { unit: "therm", period: "month", label: "therms a month" } },
    out: "USD/month",
    calc: ({ delta, volume }) => mulD(delta, volume),
    excludes: ["fixed charges", "taxes and fees"],
  },
  "grocery@1": {
    title: "Groceries",
    inputs: { budget: { unit: "USD", period: "month", label: "grocery spending a month" }, pct: { unit: "%", label: "assumed change in your basket" } },
    out: "USD/month",
    calc: ({ budget, pct }) => divInt(mulD(budget, pct), 100),
    excludes: ["your own basket, which differs from the index"],
  },
  "savings@1": {
    title: "Savings interest",
    inputs: {
      balance: { unit: "USD", label: "savings balance" },
      rate: { unit: "%/year", label: "change in your account's rate" },
      months: { unit: "month", label: "months" },
    },
    out: "USD",
    calc: ({ balance, rate, months }) => divInt(mulD(divInt(mulD(balance, rate), 100), months), 12),
    excludes: ["compounding", "tax"],
  },
};

const rangeOf = (v) => {
  if (v == null || v === "") return null;
  if (typeof v === "object") return v.min == null || v.min === "" ? null : { min: String(v.min), max: v.max === undefined ? String(v.min) : v.max === null || v.max === "" ? null : String(v.max) };
  return { min: String(v), max: String(v) };
};

// inputs: { name: { value: "0.20" | {min, max}, unit, period?, origin: "user"|"observed"|"assumption", evidence? } }
// currency: the household's currency; these formulas are in US dollars.
export function compute(formulaId, inputs, { currency = "USD" } = {}) {
  const f = FORMULAS[formulaId];
  if (!f) return { formula: formulaId, blocked: true, missing: [], message: "Unknown calculation." };
  if (f.out.startsWith("USD") && currency !== "USD")
    return { formula: formulaId, blocked: true, missing: ["currency"], message: `These figures are in US dollars and your currency is ${currency}, so we won't convert or estimate.` };
  const missing = [];
  const vals = {};
  for (const [name, spec] of Object.entries(f.inputs)) {
    const inp = inputs?.[name];
    const r = rangeOf(inp?.value);
    let ok = Boolean(r) && inp.unit === spec.unit && (!spec.period || inp.period === spec.period);
    try {
      if (ok) vals[name] = { min: toD(r.min), max: r.max == null ? null : toD(r.max) };
    } catch {
      ok = false;
    }
    if (!ok) missing.push(!r ? spec.label : `${spec.label} (needs ${spec.unit}${spec.period ? " per " + spec.period : ""})`);
  }
  if (missing.length) return { formula: formulaId, blocked: true, missing, message: `Can't work this out without: ${missing.join(", ")}.` };
  // Range arithmetic: try every corner, keep the lowest and highest. An open-ended
  // input ("over 120 gallons") gives an open-ended answer, never a made-up cap.
  const names = Object.keys(vals);
  let open = false;
  const results = [];
  const corners = (i, pick) => {
    if (i === names.length) return results.push(f.calc(pick));
    const v = vals[names[i]];
    corners(i + 1, { ...pick, [names[i]]: v.min });
    if (v.max == null) open = true;
    else if (v.max !== v.min) corners(i + 1, { ...pick, [names[i]]: v.max });
  };
  corners(0, {});
  const min = results.reduce((a, b) => (b < a ? b : a));
  const max = results.reduce((a, b) => (b > a ? b : a));
  return {
    formula: formulaId,
    blocked: false,
    inputs: Object.fromEntries(Object.entries(inputs).filter(([k]) => f.inputs[k])),
    result: { min, max: open ? null : max, open, rising: min >= 0n },
    unit: f.out,
    label: SCENARIO_LABEL,
    excludes: f.excludes,
  };
}

const groupThousands = (s) => s.replace(/^(-?)(\d+)/, (_, sign, int) => sign + int.replace(/\B(?=(\d{3})+(?!\d))/g, ","));
export const usd = (d, places = 2, signed = false) => {
  const s = fixed(typeof d === "bigint" ? d : toD(d), places);
  const neg = s.startsWith("-");
  const body = `$${groupThousands(neg ? s.slice(1) : s)}`;
  return neg ? `−${body}` : signed && s !== fixed(0n, places) ? `+${body}` : body;
};
export function formatResult(calc) {
  if (!calc || calc.blocked) return null;
  const { min, max, open } = calc.result;
  const per = calc.unit === "USD/month" ? " a month" : "";
  if (open) return `at least ${usd(min, 2, true)}${per}`;
  if (min === max) return `${usd(min, 2, true)}${per}`;
  // Falling amounts read smallest change first: "−$0.32 to −$0.48".
  return max <= 0n ? `${usd(max, 2, true)} to ${usd(min, 2, true)}${per}` : `${usd(min, 2, true)} to ${usd(max, 2, true)}${per}`;
}

// ---------------------------------------------------------------- news → domains

// News is only a discovery signal: it says a topic is moving, never how much.
export const DOMAINS = {
  fuel: { icon: "⛽", name: "Fuel", words: /\b(gas(oline)? prices?|petrol|pump prices?|fuel (prices?|costs?|tax(es)?)|oil prices?|crude( oil)?|opec\+?|diesel|barrel)\b/i },
  energy: { icon: "💡", name: "Home energy", words: /\b(electricity|power (bills?|prices?)|energy (bills?|prices?|costs?)|natural gas|heating (bills?|costs?)|utility (bills?|rates?)|price cap)\b/i },
  groceries: { icon: "🛒", name: "Groceries & prices", words: /\b(inflation|consumer prices?|cpi|grocer(y|ies)|food prices?|cost[- ]of[- ]living|egg prices?|tariffs?)\b/i },
  rates: { icon: "🏦", name: "Interest rates", words: /\b(interest rates?|rate (cut|hike|rise|increase|decision)s?|federal reserve|the fed|fed (chair|officials?|cuts?|holds?|raises?)|central bank|mortgage rates?|bank of england|ecb|borrowing costs?|powell)\b/i },
};

export function domainsOf(item) {
  const text = [item?.title, item?.summary, ...(item?.sources ?? []).map((s) => s.title)].filter(Boolean).join(" ");
  return Object.keys(DOMAINS).filter((d) => DOMAINS[d].words.test(text));
}

// The briefing's events (one per cluster, so five outlets on one story are one
// event, not five confirmations), grouped by domain.
export function newsByDomain(briefing) {
  const out = {};
  for (const item of [...(briefing?.items ?? []), ...(briefing?.extra ?? [])]) {
    for (const d of domainsOf(item)) (out[d] ??= []).push(item);
  }
  return out;
}

// ---------------------------------------------------------------- evidence

const DAY = 86400000;
export function freshness(series, src, now = Date.now()) {
  if (!series?.latest) return { ok: false, state: "missing" };
  // How old the observation is, measured from the end of its period.
  const end = Date.parse(`${series.latest.date}T00:00:00Z`) + (src?.cadence?.startsWith("monthly") ? 31 * DAY : src?.cadence?.startsWith("weekly") ? 7 * DAY : DAY);
  const ageDays = (now - end) / DAY;
  const fetchedDays = (now - Date.parse(series.retrievedAt)) / DAY;
  const ok = ageDays <= (src?.freshDays ?? 7) && fetchedDays <= 3;
  return { ok, state: ok ? "fresh" : "stale", ageDays: Math.max(0, Math.round(ageDays)) };
}

export function evidenceList(data) {
  const out = {};
  for (const src of data?.sources ?? []) {
    const s = data.series?.[src.id];
    if (!s) continue;
    for (const pt of [s.latest, s.previous, s.yearAgo, s.lastMove && { date: s.lastMove.date, value: s.lastMove.to, evidence: s.lastMove.evidence }].filter(Boolean)) {
      out[pt.evidence] = {
        id: pt.evidence,
        label: src.label,
        publisher: src.publisher,
        via: src.via,
        link: src.link,
        date: pt.date,
        value: pt.value,
        unit: src.unit,
        dateMeans: src.dateMeans,
        retrievedAt: s.retrievedAt,
      };
    }
  }
  return out;
}

// ---------------------------------------------------------------- wording helpers

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const SHORT = MONTHS.map((m) => m.slice(0, 3));
export const dayName = (iso) => {
  const [y, m, d] = iso.split("-").map(Number);
  return `${SHORT[m - 1]} ${d}${y !== new Date().getUTCFullYear() ? `, ${y}` : ""}`;
};
export const monthName = (iso) => {
  const [y, m] = iso.split("-").map(Number);
  return `${MONTHS[m - 1]}${y !== new Date().getUTCFullYear() ? ` ${y}` : ""}`;
};
const pct = (n) => `${Math.abs(n).toFixed(1)}%`;
const rate = (n) => `${Number(n).toFixed(2)}%`;
const PRICE_PLACES = { "USD/gallon": 3, "USD/therm": 3, "USD/kWh": 3, "USD/barrel": 2 };

// A builder that records every number it prints, so the checker can tell a
// templated number from one that wandered in.
function writer() {
  const numbers = new Set();
  const note = (s) => {
    for (const n of String(s).match(/\d+(?:,\d{3})*(?:\.\d+)?/g) ?? []) numbers.add(n);
    return s;
  };
  return {
    numbers,
    note,
    price: (v, unit) => note(usd(toD(v), PRICE_PLACES[unit] ?? 2)),
    change: (a, b, unit) => {
      const d = toD(a) - toD(b);
      const s = usd(d < 0n ? -d : d, PRICE_PLACES[unit] ?? 2);
      return { dir: d > 0n ? "up" : d < 0n ? "down" : "flat", text: note(s), d };
    },
    pct: (n) => note(pct(n)),
    rate: (n) => note(rate(n)),
    day: (iso) => note(dayName(iso)),
    month: (iso) => note(monthName(iso)),
  };
}

// ---------------------------------------------------------------- rules

export const RULES = { fuel: "fuel@1", energy: "energy@1", groceries: "groceries@1", rates: "rates@1" };

const src = (data, id) => data?.sources?.find((s) => s.id === id);
const fig = (data, id) => data?.series?.[id];
const claim = (id, text, refs) => ({ id, text, refs });
const PROFILE = "profile";

function rangeInput(profile, key, unit, period = "month") {
  const r = parseRange(value(profile, key));
  return r ? { value: r, unit, period, origin: "user" } : null;
}

function fuelRule(ctx) {
  const { profile, data, w, now } = ctx;
  const car = value(profile, "car");
  const useDiesel = car === "diesel";
  const id = useDiesel ? "diesel" : "gas";
  const s = fig(data, id);
  const meta = src(data, id);
  if (!s) return null;
  const fresh = freshness(s, meta, now);
  const name = useDiesel ? "diesel" : "regular gasoline";
  const claims = [];
  const lead = s.previous ? w.change(s.latest.value, s.previous.value, meta.unit) : null;
  claims.push(
    claim(
      "fuel-now",
      `The US average price of ${name} was ${w.price(s.latest.value, meta.unit)} a gallon in the week of ${w.day(s.latest.date)}` +
        (lead ? (lead.dir === "flat" ? ", unchanged from the week before." : `, ${lead.dir} ${lead.text} from the week before.`) : "."),
      [s.latest.evidence, s.previous?.evidence].filter(Boolean),
    ),
  );
  if (s.yearAgo) {
    const y = w.change(s.latest.value, s.yearAgo.value, meta.unit);
    if (y.dir !== "flat") claims.push(claim("fuel-year", `That is ${y.text} ${y.dir === "up" ? "more" : "less"} than a year earlier.`, [s.yearAgo.evidence]));
  }
  const crude = fig(data, "crude");
  if (crude?.previous && freshness(crude, src(data, "crude"), now).ok) {
    const c = w.change(crude.latest.value, crude.previous.value, "USD/barrel");
    claims.push(
      claim(
        "fuel-crude",
        `Crude oil closed at ${w.price(crude.latest.value, "USD/barrel")} a barrel on ${w.day(crude.latest.date)}${c.dir === "flat" ? "" : `, ${c.dir} ${c.text} on the day before`}. Crude is a different price: pump prices tend to follow it only partly, and weeks later.`,
        [crude.latest.evidence, crude.previous.evidence],
      ),
    );
  }
  let applicability;
  let household;
  const matched = ["country"];
  if (car === "unknown") {
    applicability = "insufficient_information";
    household = claim("fuel-you", "We don't know whether you buy fuel, so we can't say how this reaches you.", [PROFILE]);
  } else if (car === "electric" || car === "none") {
    applicability = "does_not_apply";
    matched.push("car");
    household = claim(
      "fuel-you",
      `You told us you ${car === "none" ? "don't have a car" : "drive electric"}, so pump prices don't reach your budget directly. Fuel costs can still show up in delivery and travel prices.`,
      [PROFILE],
    );
  } else {
    applicability = "applies";
    matched.push("car");
    household = claim("fuel-you", `You drive a ${labelOf("car", car).toLowerCase()} car, so pump prices reach your budget directly.`, [PROFILE]);
  }
  claims.push(household);

  let calc = null;
  const unknowns = [];
  if (applicability === "applies") {
    const volume = rangeInput(profile, "gallons", "gallon");
    if (!volume) unknowns.push("how much fuel you buy");
    else if (!fresh.ok) unknowns.push("a current national price (the last one is too old to use)");
    else if (lead && lead.dir !== "flat") {
      calc = compute("fuel@1", { delta: { value: fixed(lead.d, 9), unit: "USD/gallon", origin: "observed", evidence: s.latest.evidence }, volume }, { currency: ctx.currency });
      if (!calc.blocked) {
        matched.push("gallons");
        claims.push(
          claim(
            "fuel-calc",
            `If your pump moved like the national average, ${w.note(labelOf("gallons", value(profile, "gallons")))} a month comes to ${w.note(formatResult(calc))}. ${SCENARIO_LABEL}.`,
            ["calc:fuel@1", PROFILE],
          ),
        );
      } else unknowns.push(calc.message);
    }
  }
  return {
    domain: "fuel",
    rule: RULES.fuel,
    version: s.latest.evidence,
    headline: lead ? (lead.dir === "up" ? "Pump prices rose" : lead.dir === "down" ? "Pump prices fell" : "Pump prices held steady") : "Pump prices",
    applicability,
    confidence: "limited",
    confidenceWhy: "National average from official data. Stations near you can differ a lot.",
    fresh,
    matched,
    unknowns,
    causal: ["Crude oil and wholesale fuel prices move", "Retailers pass some of it on to pump prices, partly and later", "What you pay depends on the stations you use and how much you fill up"],
    claims,
    calc,
    magnitude: calc ? "scenario" : "not_quantified",
    window: "Pump prices can change within days.",
    next:
      applicability !== "applies"
        ? { text: "No action needed." }
        : lead?.dir === "up"
          ? { text: "Prices at stations near you can differ a lot from the national average. A fuel price app shows them." }
          : { text: "No action needed." },
    question: car === "unknown" ? { field: "car", ask: "Do you buy fuel for a car?" } : !rangeInput(profile, "gallons", "gallon") && applicability === "applies" ? { field: "gallons", ask: "Roughly how much fuel a month? (a range is fine)" } : null,
    series: [id, "crude"],
  };
}

function energyRule(ctx) {
  const { profile, data, w, now } = ctx;
  const el = fig(data, "electricity");
  const gas = fig(data, "pipedgas");
  if (!el && !gas) return null;
  const utilities = value(profile, "utilities");
  const heating = value(profile, "heating");
  const claims = [];
  const calcs = [];
  const unknowns = [];
  const matched = ["country"];
  let headline = "Home energy prices";
  const line = (s, meta, what, unitWord, key) => {
    const ch = s.previous ? w.change(s.latest.value, s.previous.value, meta.unit) : null;
    const yr = s.yearAgo ? w.change(s.latest.value, s.yearAgo.value, meta.unit) : null;
    claims.push(
      claim(
        key,
        `${what} averaged ${w.price(s.latest.value, meta.unit)} per ${unitWord} across US cities in ${w.month(s.latest.date)}` +
          (ch ? (ch.dir === "flat" ? ", the same as the month before" : `, ${ch.dir} ${ch.text} on the month before`) : "") +
          (yr && yr.dir !== "flat" ? ` and ${yr.text} ${yr.dir === "up" ? "higher" : "lower"} than a year earlier.` : "."),
        [s.latest.evidence, s.previous?.evidence, s.yearAgo?.evidence].filter(Boolean),
      ),
    );
    return ch;
  };
  const elCh = el && line(el, src(data, "electricity"), "Electricity", "kWh", "energy-power");
  const usesGas = heating === "gas";
  const gasCh = gas && (usesGas || heating === "unknown") ? line(gas, src(data, "pipedgas"), "Piped natural gas for homes", "therm", "energy-gas") : null;
  const lead = usesGas ? gasCh : elCh;
  if (lead) headline = lead.dir === "up" ? (usesGas ? "Home gas prices rose" : "Electricity prices rose") : lead.dir === "down" ? (usesGas ? "Home gas prices fell" : "Electricity prices fell") : "Home energy prices held steady";

  let applicability;
  if (utilities === "included") {
    applicability = "does_not_apply";
    matched.push("utilities");
    claims.push(claim("energy-you", "Your rent includes energy, so these prices reach you only if your landlord changes the rent.", [PROFILE]));
  } else if (utilities === "separate" || value(profile, "home") === "mortgage" || value(profile, "home") === "owned") {
    applicability = "applies";
    matched.push(utilities === "separate" ? "utilities" : "home");
    claims.push(
      claim(
        "energy-you",
        heating === "unknown"
          ? "You pay for your home's energy, so these prices can reach your bills, depending on your provider and plan."
          : `You pay your energy bills and heat with ${labelOf("heating", heating).toLowerCase()}, so ${usesGas ? "gas" : "electricity"} prices matter most for you.`,
        [PROFILE],
      ),
    );
    if (heating !== "unknown") matched.push("heating");
  } else {
    applicability = "may_apply";
    claims.push(claim("energy-you", "If you pay your own energy bills, these prices can reach them, depending on your provider and plan.", [PROFILE]));
  }
  if (applicability === "applies") {
    const volume = rangeInput(profile, "kwh", "kWh");
    if (!volume) unknowns.push("how much electricity you use");
    else if (!freshness(el, src(data, "electricity"), now).ok) unknowns.push("a current electricity price (the last one is too old to use)");
    else if (elCh && elCh.dir !== "flat") {
      const c = compute("power@1", { delta: { value: fixed(elCh.d, 9), unit: "USD/kWh", origin: "observed", evidence: el.latest.evidence }, volume }, { currency: ctx.currency });
      if (!c.blocked) {
        calcs.push(c);
        matched.push("kwh");
        claims.push(
          claim(
            "energy-calc",
            `If your rate moved like the city average, ${w.note(labelOf("kwh", value(profile, "kwh")))} a month comes to ${w.note(formatResult(c))}, before fixed charges and taxes. ${SCENARIO_LABEL}.`,
            ["calc:power@1", PROFILE],
          ),
        );
      } else unknowns.push(c.message);
    }
  }
  if (heating === "unknown" && applicability !== "does_not_apply") unknowns.push("how you heat your home");
  return {
    domain: "energy",
    rule: RULES.energy,
    version: el?.latest.evidence ?? gas.latest.evidence,
    headline,
    applicability,
    confidence: "limited",
    confidenceWhy: "US city averages from official data. Your bill follows your provider's own rates and contract.",
    fresh: freshness(el ?? gas, src(data, el ? "electricity" : "pipedgas"), now),
    matched,
    unknowns,
    causal: ["Wholesale energy and network costs change", "Providers change their rates, on dates set by their tariffs or regulators", "Your bill moves with your rate and how much you use"],
    claims,
    calc: calcs[0] ?? null,
    magnitude: calcs.length ? "scenario" : "not_quantified",
    window: "Bills change when your provider changes its rates, often once or twice a year.",
    next: applicability === "applies" && lead?.dir === "up" ? { text: "Your bill shows the rate you actually pay. Your provider's published rates show upcoming changes." } : { text: "No action needed." },
    question: utilities === "unknown" && value(profile, "home") !== "mortgage" && value(profile, "home") !== "owned" ? { field: "utilities", ask: "Do you pay your own energy bills?" } : heating === "unknown" ? { field: "heating", ask: "How do you heat your home?" } : null,
    series: ["electricity", "pipedgas"],
  };
}

function groceriesRule(ctx) {
  const { profile, data, w, now } = ctx;
  const food = fig(data, "food");
  const cpi = fig(data, "cpi");
  if (!food || food.yoy == null) return null;
  const claims = [];
  // A lower positive rate means prices are still going up, just more slowly.
  let trend = "";
  if (food.yoy > 0 && food.prevYoy != null) {
    if (food.prevYoy > food.yoy) trend = ` Prices are still rising, but more slowly than the month before, when the rise was ${w.pct(food.prevYoy)}.`;
    else if (food.prevYoy < food.yoy) trend = ` That's a faster rise than the month before (${w.pct(food.prevYoy)}).`;
  }
  claims.push(
    claim(
      "groceries-now",
      food.yoy > 0
        ? `US grocery prices in ${w.month(food.latest.date)} were ${w.pct(food.yoy)} higher than a year earlier.${trend}`
        : food.yoy < 0
          ? `US grocery prices in ${w.month(food.latest.date)} were ${w.pct(food.yoy)} lower than a year earlier: prices actually fell.`
          : `US grocery prices in ${w.month(food.latest.date)} were about the same as a year earlier.`,
      [food.latest.evidence, food.yearAgo?.evidence].filter(Boolean),
    ),
  );
  if (cpi?.yoy != null) claims.push(claim("groceries-cpi", `Prices across everything people buy were ${w.pct(cpi.yoy)} ${cpi.yoy >= 0 ? "higher" : "lower"} than a year earlier.`, [cpi.latest.evidence]));
  claims.push(claim("groceries-you", "Every household buys food, but your own basket won't match the national average exactly.", [PROFILE]));
  const unknowns = [];
  let calc = null;
  const budget = rangeInput(profile, "groceries", "USD");
  const fresh = freshness(food, src(data, "food"), now);
  if (!budget) unknowns.push("what you spend on groceries");
  else if (!fresh.ok) unknowns.push("a current grocery price figure (the last one is too old to use)");
  else if (food.yoy !== 0) {
    calc = compute("grocery@1", { budget, pct: { value: String(food.yoy), unit: "%", origin: "assumption", evidence: food.latest.evidence } }, { currency: ctx.currency });
    if (!calc.blocked)
      claims.push(
        claim(
          "groceries-calc",
          `If your basket changed like the national index, a ${w.note(labelOf("groceries", value(profile, "groceries")))} monthly grocery bill would be ${w.note(formatResult(calc))} compared with a year ago. ${SCENARIO_LABEL}.`,
          ["calc:grocery@1", PROFILE],
        ),
      );
    else unknowns.push(calc.message);
  }
  const fast = food.yoy >= 3;
  return {
    domain: "groceries",
    rule: RULES.groceries,
    version: food.latest.evidence,
    headline: food.yoy > 0 ? (food.prevYoy != null && food.prevYoy > food.yoy ? "Grocery prices are rising more slowly" : "Grocery prices are still rising") : food.yoy < 0 ? "Grocery prices fell" : "Grocery prices held steady",
    applicability: "applies",
    confidence: "strong",
    confidenceWhy: "Official national price index, current. It measures a typical basket, not yours.",
    fresh,
    matched: ["country", ...(calc && !calc.blocked ? ["groceries"] : [])],
    unknowns,
    causal: ["Costs for farms, transport, energy and labor change", "Stores pass them on to shelf prices over months", "Your spending moves with what you buy and where"],
    claims,
    calc: calc && !calc.blocked ? calc : null,
    magnitude: calc && !calc.blocked ? "scenario" : "not_quantified",
    window: "Measured monthly. Shelf prices move gradually.",
    next: fast ? { text: "Unit prices on shelf labels are the quickest way to compare brands and sizes." } : { text: "No action needed." },
    question: budget ? null : { field: "groceries", ask: "Roughly what do you spend on groceries a month? (a range is fine)" },
    series: ["food", "cpi"],
  };
}

function ratesRule(ctx) {
  const { profile, data, w, now } = ctx;
  const fed = fig(data, "fed");
  const mort = fig(data, "mortgage");
  if (!fed && !mort) return null;
  const claims = [];
  if (fed) {
    const move = fed.lastMove;
    claims.push(
      claim(
        "rates-fed",
        `The Federal Reserve's policy rate tops out at ${w.rate(fed.latest.value)}` +
          (move ? `, ${move.to > move.from ? "up" : "down"} from ${w.rate(move.from)} since ${w.day(move.date)}.` : "."),
        [fed.latest.evidence, move?.evidence].filter(Boolean),
      ),
    );
  }
  if (mort)
    claims.push(
      claim(
        "rates-mortgage",
        `New ${w.note("30")}-year fixed mortgages averaged ${w.rate(mort.latest.value)} in the week of ${w.day(mort.latest.date)}` + (mort.yearAgo ? `, against ${w.rate(mort.yearAgo.value)} a year earlier.` : "."),
        [mort.latest.evidence, mort.yearAgo?.evidence].filter(Boolean),
      ),
    );
  claims.push(claim("rates-how", "The Fed's rate is not your rate: banks set mortgage, card and savings rates themselves, and often, but not always, follow it.", [fed?.latest.evidence ?? mort.latest.evidence]));
  const home = value(profile, "home");
  const type = value(profile, "mortgageType");
  let applicability = "may_apply";
  let you;
  let next = { text: "No action needed." };
  let question = null;
  const matched = ["country"];
  if (home === "mortgage") {
    matched.push("home");
    if (type === "fixed") {
      applicability = "does_not_apply";
      matched.push("mortgageType");
      you = "Your mortgage rate is fixed, so its principal and interest don't reset because the Fed moved. Property taxes and insurance paid through the loan can still change on their own schedule.";
    } else if (type === "variable") {
      applicability = "may_apply";
      matched.push("mortgageType");
      you = "Your mortgage rate is variable, so your payment can change at the reset dates in your contract. We can't estimate a new payment without its terms.";
      next = { text: "Your loan papers show the next reset date and how the new rate is set." };
    } else {
      applicability = "insufficient_information";
      you = "You have a mortgage, but we don't know if its rate is fixed or variable, so we can't say whether these moves reach your payment.";
      question = { field: "mortgageType", ask: "Is your mortgage rate fixed or variable?" };
    }
  } else if (home === "rent" || home === "owned" || home === "family") {
    matched.push("home");
    you = "You don't have a mortgage, so the main way these moves can reach you is through card balances, loans and what savings accounts pay.";
  } else {
    you = "These moves can reach you through a variable-rate mortgage, card balances, loans, or what savings accounts pay.";
    question = { field: "home", ask: "Do you rent or own your home?" };
  }
  claims.push(claim("rates-you", you, [PROFILE]));
  const fresh = fed ? freshness(fed, src(data, "fed"), now) : freshness(mort, src(data, "mortgage"), now);
  const recent = fed?.lastMove && now - Date.parse(`${fed.lastMove.date}T00:00:00Z`) < 45 * DAY;
  const m = mort?.previous ? w.change(mort.latest.value, mort.previous.value, "%") : null;
  return {
    domain: "rates",
    rule: RULES.rates,
    version: fed?.latest.evidence ?? mort.latest.evidence,
    headline: recent ? (fed.lastMove.to < fed.lastMove.from ? "The Fed cut its rate" : "The Fed raised its rate") : m && m.dir !== "flat" ? (m.dir === "down" ? "Mortgage rates eased" : "Mortgage rates rose") : "Interest rates held",
    applicability,
    confidence: "strong",
    confidenceWhy: "Official rates, current. How they reach you depends on your own loans and accounts.",
    fresh,
    matched,
    unknowns: applicability === "insufficient_information" ? ["whether your mortgage rate is fixed"] : [],
    causal: ["The Fed changes its policy rate", "Banks and lenders reprice some products, on their own timing", "Fixed loans stay put; variable loans, cards and savings can move"],
    claims,
    calc: null,
    magnitude: "not_quantified",
    window: recent ? "The Fed's last move was recent; banks often reprice within weeks." : "Rates change at Fed meetings, about every six weeks.",
    next,
    question,
    series: ["fed", "mortgage"],
    recent,
  };
}

const RULE_FNS = { fuel: fuelRule, energy: energyRule, groceries: groceriesRule, rates: ratesRule };

// ---------------------------------------------------------------- evaluate & rank

export const insightKey = (i) => `${i.rule}:${i.version}`;

const APPLY_WEIGHT = { applies: 1, may_apply: 0.6, insufficient_information: 0.3, does_not_apply: 0 };

// Relevance is a ranking policy, not a probability: 35% profile match, 25%
// place, 20% timing, 20% what the reader asked to watch.
export function relevance(insight, { profile, news, seen }) {
  const country = value(profile, "country");
  const profileMatch = APPLY_WEIGHT[insight.applicability] ?? 0;
  const geo = country === "US" ? (value(profile, "state") === "unknown" ? 0.8 : 0.7) : 0; // national figures; a state is no closer
  const isNew = seen ? insight.series.some((id) => seen.latest?.[id] && seen.latest[id] !== insight.latestDates?.[id]) : false;
  const timing = (news[insight.domain]?.length ? 0.5 : 0) + (isNew || insight.recent ? 0.5 : 0.2);
  const interests = value(profile, "interests");
  const priority = Array.isArray(interests) ? (interests.includes(insight.domain) ? 1 : 0.2) : 0.5;
  const parts = { profile: 0.35 * profileMatch, geo: 0.25 * geo, timing: 0.2 * Math.min(1, timing), priority: 0.2 * priority };
  return { score: Math.round((parts.profile + parts.geo + parts.timing + parts.priority) * 100), parts, isNew };
}

// Everything for one reader, now: ranked insights (at most five), the ones
// checked and found not to reach them, and whether this is personalized at all.
export function evaluate({ profile = emptyProfile(), data, briefing = null, now = Date.now(), seen = null, hidden = {} } = {}) {
  const country = value(profile, "country");
  const news = newsByDomain(briefing);
  const personalized = answered(profile).length > 0;
  const currency = CURRENCY[country] ?? (country === "unknown" ? "USD" : "other");
  const w = writer();
  const out = { personalized, country, covered: country === "unknown" || COVERED.has(country), insights: [], checked: [], gaps: [], numbers: w.numbers, news };
  if (!data?.series || !Object.keys(data.series).length) {
    out.unavailable = true;
    return out;
  }
  if (!out.covered) {
    // No official figures for this country yet. Say so; don't apply US numbers to them.
    const name = labelOf("country", country);
    for (const d of Object.keys(RULE_FNS)) {
      out.gaps.push({ domain: d, text: `We don't have official ${DOMAINS[d].name.toLowerCase()} figures for ${country === "other" ? "your country" : name} connected yet, so we can't say how this reaches your household.`, news: news[d] ?? [] });
    }
    return out;
  }
  const ctx = { profile, data, now, w, currency: country === "unknown" ? "USD" : currency };
  for (const [domain, fn] of Object.entries(RULE_FNS)) {
    const ins = fn(ctx);
    if (!ins) continue;
    ins.id = `${ins.rule}:${ins.version}`;
    ins.latestDates = Object.fromEntries(ins.series.map((id) => [id, data.series[id]?.latest?.date]).filter(([, d]) => d));
    ins.news = (news[domain] ?? []).slice(0, 3);
    // Stale figures never feed a new money estimate.
    if (!ins.fresh.ok) {
      ins.stale = true;
      ins.claims = ins.claims.filter((c) => !c.id.endsWith("-calc"));
      ins.calc = null;
      ins.magnitude = "not_quantified";
    }
    if (!personalized) ins.general = true;
    ins.relevance = relevance(ins, { profile, news, seen });
    if (hidden[ins.id]) continue;
    if (ins.applicability === "does_not_apply") out.checked.push(ins);
    else out.insights.push(ins);
  }
  out.insights.sort((a, b) => b.relevance.score - a.relevance.score);
  // At most two per domain (one rule per domain today) and five overall.
  out.insights = out.insights.slice(0, 5);
  return out;
}

// ---------------------------------------------------------------- narrative

// The short story at the top: one opening, one paragraph per insight, up to
// three next steps. Each sentence keeps the refs of the claims it came from.
export function narrative(result) {
  const paras = [];
  const top = result.insights[0];
  if (!top) return { paragraphs: [], steps: [], empty: true };
  const opening = result.personalized
    ? `${top.headline}. Here's how the latest official numbers line up with what you told us.`
    : `${top.headline}. This is the general picture for US households, not personalized.`;
  paras.push([{ text: opening, refs: result.personalized ? [PROFILE] : [] }]);
  for (const ins of result.insights) {
    const keep = ins.claims.filter((c) => c.id !== `${ins.domain}-crude` && c.id !== `${ins.domain}-cpi` && c.id !== "rates-how" && c.id !== "fuel-year");
    paras.push(keep.map((c) => ({ text: c.text, refs: c.refs, claim: c.id, domain: ins.domain })));
  }
  const steps = [];
  for (const ins of result.insights) if (steps.length < 3 && !steps.includes(ins.next.text)) steps.push(ins.next.text);
  return { paragraphs: paras, steps };
}

// The gate between the templates and the page: every cited id must be real,
// every sentence with a number must cite something, and every number must be
// one the rules printed. A paragraph that fails is dropped, never shown.
export function verifyNarrative(narr, { evidence, numbers }) {
  const problems = [];
  const known = (r) => r === PROFILE || r.startsWith("calc:") || Boolean(evidence[r]);
  const paragraphs = narr.paragraphs.filter((p, i) => {
    const bad = [];
    for (const s of p) {
      for (const r of s.refs) if (!known(r)) bad.push(`unknown source ${r}`);
      const nums = s.text.match(/\d+(?:,\d{3})*(?:\.\d+)?/g) ?? [];
      if (nums.length && !s.refs.length) bad.push(`uncited numbers in “${s.text}”`);
      for (const n of nums) if (!numbers.has(n)) bad.push(`unexpected number ${n}`);
    }
    if (bad.length) problems.push({ paragraph: i, bad });
    return !bad.length;
  });
  return { ok: !problems.length, problems, narrative: { ...narr, paragraphs } };
}

// What changed since the last visit: which figures have a newer observation.
export function changedSince(seen, data) {
  if (!seen?.latest || !data?.series) return null;
  return Object.keys(data.series).filter((id) => seen.latest[id] && seen.latest[id] !== data.series[id].latest.date);
}
export const snapshot = (data, now = Date.now()) => ({ at: new Date(now).toISOString(), latest: Object.fromEntries(Object.entries(data?.series ?? {}).map(([id, s]) => [id, s.latest.date])) });

// Actions are suggestions the reader can save, mark done or dismiss. Saving one
// never means it's been done.
export const ACTION_STATES = ["suggested", "saved", "done", "dismissed"];
export function setAction(actions, key, state, text, now = Date.now()) {
  if (!ACTION_STATES.includes(state)) throw new Error(`bad state ${state}`);
  return { ...actions, [key]: { state, text, at: new Date(now).toISOString() } };
}

// What a public share may carry: the page link and general topic only, never
// the profile, amounts or family details.
export function publicShare(insight, origin = "https://justvisualnews.vercel.app") {
  return { title: `${DOMAINS[insight.domain].name}: ${insight.headline}`, url: `${origin}/life.html#${insight.domain}` };
}
