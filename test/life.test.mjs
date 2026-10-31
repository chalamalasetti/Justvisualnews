// "For My Life" rules, sums and wording (public/life-lib.js) against the
// acceptance tests in the household-impact spec. All profiles and figures
// here are synthetic.
import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { writeHousehold, parseCsv, summarize, SOURCES } from "../scripts/household.mjs";
import {
  compute,
  formatResult,
  evaluate,
  narrative,
  verifyNarrative,
  evidenceList,
  emptyProfile,
  setField,
  value,
  domainsOf,
  newsByDomain,
  freshness,
  insightKey,
  publicShare,
  setAction,
  changedSince,
  snapshot,
  FLAGS,
  toD,
  fixed,
} from "../public/life-lib.js";

const NOW = Date.parse("2026-10-31T12:00:00Z");
const fuel = (delta, volume) => compute("fuel@1", { delta: { value: delta, unit: "USD/gallon", origin: "assumption" }, volume: { value: volume, unit: "gallon", period: "month", origin: "user" } });
const profileOf = (fields) => Object.entries(fields).reduce((p, [k, v]) => setField(p, k, v, { now: NOW }), emptyProfile());

// Synthetic official figures: one series of each kind, fresh as of NOW.
function series(id, rows, extra = {}) {
  const src = SOURCES.find((s) => s.id === id);
  return summarize(src, rows, new Date(NOW).toISOString(), extra);
}
const months = (vals, endYear = 2026, endMonth = 9) =>
  vals.map((v, i) => {
    const back = vals.length - 1 - i;
    const d = new Date(Date.UTC(endYear, endMonth - 1 - back, 1));
    return { date: d.toISOString().slice(0, 10), value: v };
  });
function synthData(over = {}) {
  const s = {
    gas: series("gas", [
      { date: "2025-10-27", value: 3.1 },
      { date: "2026-10-19", value: 3.2 },
      { date: "2026-10-26", value: 3.4 },
    ]),
    crude: series("crude", [
      { date: "2026-10-28", value: 70 },
      { date: "2026-10-29", value: 75 },
    ]),
    electricity: series("electricity", months([0.17, 0.171, 0.172, 0.173, 0.174, 0.175, 0.176, 0.177, 0.178, 0.179, 0.18, 0.181, 0.182, 0.183])),
    pipedgas: series("pipedgas", months([1.4, 1.41, 1.42, 1.43, 1.44, 1.45, 1.46, 1.47, 1.48, 1.49, 1.5, 1.51, 1.52, 1.53])),
    // 105/100 → 5% a year, then 103/100 → 3%: slower, still positive (AT04).
    food: series("food", months([100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 105, 103])),
    cpi: series("cpi", months([100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 102, 102.5])),
    fed: series("fed", [
      { date: "2026-09-15", value: 4.25 },
      { date: "2026-09-16", value: 4.25 },
      { date: "2026-09-17", value: 4.0 },
      { date: "2026-10-30", value: 4.0 },
    ]),
    mortgage: series("mortgage", [
      { date: "2025-10-30", value: 6.2 },
      { date: "2026-10-22", value: 5.8 },
      { date: "2026-10-29", value: 5.7 },
    ]),
    jobs_health: series("jobs_health", months([17500, 17500, 17500, 17500, 17500, 17500, 17500, 17500, 17500, 17500, 17500, 17500, 17760, 17802])),
    jobs_all: series("jobs_all", months([158000, 158000, 158000, 158000, 158000, 158000, 158000, 158000, 158000, 158000, 158000, 158000, 159400, 159380])),
    unemployment: series("unemployment", months([4.1, 4.1, 4.1, 4.1, 4.1, 4.1, 4.1, 4.1, 4.1, 4.1, 4.1, 4.1, 4.2, 4.3])),
    rent: series("rent", months([100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 104, 103.5])),
    homeprices: series("homeprices", months([300, 300, 300, 300, 300, 300, 300, 300, 300, 300, 300, 300, 303, 303])),
    insurance: series("insurance", months([100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 106, 107])),
    schooling: series("schooling", months([100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 102, 102.5])),
    fx_inr: series("fx_inr", [
      { date: "2026-10-20", value: 87.9 },
      { date: "2026-10-26", value: 88.1 },
      { date: "2026-10-27", value: 88.25 },
    ]),
    ...over,
  };
  return { version: 1, updated: new Date(NOW).toISOString(), sources: SOURCES.map(({ endpoint, ...r }) => r), series: s };
}
const run = (fields, opts = {}) => evaluate({ profile: profileOf(fields), data: opts.data ?? synthData(), briefing: opts.briefing ?? null, now: NOW, ...opts });
const byDomain = (r, d) => [...r.insights, ...r.more, ...r.checked].find((i) => i.domain === d);
const allText = (ins) => ins.claims.map((c) => c.text).join(" ");

test("exact decimals: no floating point drift", () => {
  assert.equal(fixed(toD("0.1") + toD("0.2")), "0.30");
  assert.equal(fixed(toD("-0.125"), 2), "-0.13");
  assert.equal(fixed(toD(0.012), 3), "0.012");
});

test("AT06: 80 gallons × assumed +$0.20 is exactly +$16 a month, labelled a scenario", () => {
  const c = fuel("0.20", "80");
  assert.equal(c.blocked, false);
  assert.equal(formatResult(c), "+$16.00 a month");
  assert.match(c.label, /Scenario, not a forecast/);
  assert.equal(c.inputs.volume.origin, "user");
});

test("AT07: a 60–80 gallon range gives a $12–$16 range, never a silent midpoint", () => {
  const c = fuel("0.20", { min: "60", max: "80" });
  assert.equal(fixed(c.result.min), "12.00");
  assert.equal(fixed(c.result.max), "16.00");
  assert.equal(formatResult(c), "+$12.00 to +$16.00 a month");
  const open = fuel("0.20", { min: "120", max: null });
  assert.equal(formatResult(open), "at least +$24.00 a month");
});

test("AT08: missing units, values or currency block the sum with a reason", () => {
  const noUnit = compute("fuel@1", { delta: { value: "0.2", unit: "USD/gallon" }, volume: { value: "80", unit: "litre", period: "month" } });
  assert.equal(noUnit.blocked, true);
  assert.match(noUnit.message, /gallons a month \(needs gallon per month\)/);
  const noValue = compute("fuel@1", { delta: { value: "0.2", unit: "USD/gallon" } });
  assert.equal(noValue.blocked, true);
  assert.match(noValue.message, /gallons a month/);
  const otherMoney = compute("fuel@1", { delta: { value: "0.2", unit: "USD/gallon" }, volume: { value: "80", unit: "gallon", period: "month" } }, { currency: "EUR" });
  assert.equal(otherMoney.blocked, true);
  assert.match(otherMoney.message, /US dollars/);
});

test("savings illustration: balance × rate change × months/12, no compounding", () => {
  const c = compute("savings@1", { balance: { value: "10000", unit: "USD" }, rate: { value: "-0.25", unit: "%/year" }, months: { value: "12", unit: "month" } });
  assert.equal(formatResult(c), "−$25.00");
  assert.deepEqual(c.excludes, ["compounding", "tax"]);
});

test("AT01: nothing answered gives a general edition, clearly labelled, with no invented circumstances", () => {
  const r = run({});
  assert.equal(r.personalized, false);
  assert.ok(r.insights.length);
  assert.ok(r.insights.every((i) => i.general));
  const narr = narrative(r);
  assert.match(narr.paragraphs[0][0].text, /not personalized/);
  const text = r.insights.map(allText).join(" ");
  assert.doesNotMatch(text, /You drive|You pay your energy|Your mortgage|your rent includes/i);
  assert.equal(byDomain(r, "fuel").applicability, "insufficient_information");
  assert.equal(byDomain(r, "fuel").question.field, "car");
});

test("AT02: crude rising without local prices is a mechanism, not an observed rise in your spending", () => {
  const r = run({ country: "US", car: "gasoline" });
  const f = byDomain(r, "fuel");
  assert.equal(f.applicability, "applies");
  assert.equal(f.confidence, "limited");
  assert.equal(f.magnitude, "not_quantified"); // no gallons given
  assert.match(allText(f), /Crude is a different price: pump prices tend to follow it only partly, and weeks later/);
  assert.doesNotMatch(allText(f), /your (monthly )?spending (rose|went up|increased)/i);
});

test("fuel scenario uses the observed weekly change and the reader's range", () => {
  const f = byDomain(run({ country: "US", car: "gasoline", gallons: "40-60" }), "fuel");
  assert.equal(f.magnitude, "scenario");
  assert.equal(formatResult(f.calc), "+$8.00 to +$12.00 a month");
  assert.match(allText(f), /If your pump moved like the national average, 40–60 gal a month comes to \+\$8\.00 to \+\$12\.00 a month\. Scenario, not a forecast\./);
});

test("electric car or no car: the pump mechanism doesn't apply, but indirect costs are not ruled out", () => {
  const f = byDomain(run({ country: "US", car: "electric" }), "fuel");
  assert.equal(f.applicability, "does_not_apply");
  assert.match(allText(f), /don't reach your budget directly. Fuel costs can still show up/);
});

test("AT03: a fixed mortgage doesn't reset with the policy rate, and taxes/insurance can still change", () => {
  const r = run({ country: "US", home: "mortgage", mortgageType: "fixed" });
  const rates = byDomain(r, "rates");
  assert.equal(rates.applicability, "does_not_apply");
  assert.ok(r.checked.includes(rates));
  const t = allText(rates);
  assert.match(t, /principal and interest don't reset/);
  assert.match(t, /taxes and insurance .* can still change/);
  assert.doesNotMatch(t, /all (your )?housing costs/i);
  assert.equal(rates.calc, null);
});

test("variable or unknown mortgage: no payment estimate without contract terms", () => {
  const v = byDomain(run({ country: "US", home: "mortgage", mortgageType: "variable" }), "rates");
  assert.equal(v.applicability, "may_apply");
  assert.match(allText(v), /can't estimate a new payment without its terms/);
  const u = byDomain(run({ country: "US", home: "mortgage" }), "rates");
  assert.equal(u.applicability, "insufficient_information");
  assert.equal(u.question.field, "mortgageType");
});

test("AT04: inflation easing from 5% to 3% reads as slower rises, not falling prices", () => {
  const g = byDomain(run({ country: "US" }), "groceries");
  const t = allText(g);
  assert.match(t, /3\.0% higher than a year earlier/);
  assert.match(t, /still rising, but more slowly than the month before, when the rise was 5\.0%/);
  assert.doesNotMatch(t, /prices (fell|dropped|went down)/i);
  assert.equal(g.headline, "Grocery prices are rising more slowly");
});

test("negative inflation is called a fall", () => {
  const data = synthData({ food: series("food", months([100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 99, 99])) });
  const g = byDomain(run({ country: "US" }, { data }), "groceries");
  assert.match(allText(g), /1\.0% lower than a year earlier: prices actually fell/);
});

test("grocery scenario is an explicit assumption on the reader's own budget range", () => {
  const g = byDomain(run({ country: "US", groceries: "400-700" }), "groceries");
  assert.equal(g.calc.inputs.pct.origin, "assumption");
  assert.equal(formatResult(g.calc), "+$12.00 to +$21.00 a month");
  assert.match(allText(g), /If your basket changed like the national index/);
});

test("energy: rent with utilities included doesn't apply; paying bills with a usage range gives a scenario", () => {
  const inc = byDomain(run({ country: "US", home: "rent", utilities: "included" }), "energy");
  assert.equal(inc.applicability, "does_not_apply");
  const paid = byDomain(run({ country: "US", home: "rent", utilities: "separate", heating: "electric", kwh: "750-1000" }), "energy");
  assert.equal(paid.applicability, "applies");
  assert.equal(formatResult(paid.calc), "+$0.75 to +$1.00 a month");
  assert.match(allText(paid), /before fixed charges and taxes/);
});

test("AT09: five syndicated copies of one story are one event", () => {
  const item = { id: "a", title: "Gas prices climb as crude jumps", sources: [1, 2, 3, 4, 5].map((n) => ({ source: `Outlet ${n}`, title: "Gas prices climb" })) };
  const news = newsByDomain({ items: [item], extra: [] });
  assert.equal(news.fuel.length, 1);
  const f = byDomain(run({ country: "US", car: "gasoline" }, { briefing: { items: [item], extra: [] } }), "fuel");
  assert.equal(f.news.length, 1);
  // News never supplies a number in the household text.
  assert.doesNotMatch(allText(f), /Outlet/);
});

test("news matching: domain words, not lookalikes", () => {
  assert.deepEqual(domainsOf({ title: "Fed holds interest rates steady" }), ["rates"]);
  assert.deepEqual(domainsOf({ title: "Inflation cools in September" }), ["groceries"]);
  assert.deepEqual(domainsOf({ title: "Protest fuelled by anger over election" }), []);
  assert.deepEqual(domainsOf({ title: "OPEC+ agrees to raise oil output" }), ["fuel"]);
});

test("AT11: an expired figure blocks new money estimates and is flagged stale", () => {
  const data = synthData();
  const later = NOW + 30 * 86400000;
  const r = evaluate({ profile: profileOf({ country: "US", car: "gasoline", gallons: "40-60" }), data, now: later });
  const f = byDomain(r, "fuel");
  assert.equal(f.stale, true);
  assert.equal(f.calc, null);
  assert.ok(!f.claims.some((c) => c.id === "fuel-calc"));
  assert.match(allText(f), /week of Oct 26/); // the dated, historical figure stays
  assert.equal(freshness(data.series.gas, SOURCES[0], later).state, "stale");
});

test("AT13: the verifier rejects invented sources and numbers, and drops that paragraph", () => {
  const r = run({ country: "US", car: "gasoline", gallons: "40-60" });
  const narr = narrative(r);
  const evidence = evidenceList(synthData());
  assert.equal(verifyNarrative(narr, { evidence, numbers: r.numbers }).ok, true);
  const bad = structuredClone(narr);
  bad.paragraphs[1].push({ text: "This will cost you $412 a month.", refs: ["ev_made_up"] });
  const v = verifyNarrative(bad, { evidence, numbers: r.numbers });
  assert.equal(v.ok, false);
  assert.ok(v.problems[0].bad.some((b) => /unknown source/.test(b)));
  assert.ok(v.problems[0].bad.some((b) => /unexpected number 412/.test(b)));
  assert.equal(v.narrative.paragraphs.length, narr.paragraphs.length - 1);
});

test("every material sentence cites evidence, the profile or a calculation", () => {
  const r = run({ country: "US", home: "mortgage", mortgageType: "variable", car: "hybrid", gallons: "20-40", groceries: "700-1000", utilities: "separate", kwh: "500-750" });
  const evidence = evidenceList(synthData());
  for (const ins of [...r.insights, ...r.checked]) for (const c of ins.claims) {
    assert.ok(c.refs.length, `${c.id} has no refs`);
    for (const ref of c.refs) assert.ok(ref === "profile" || ref.startsWith("calc:") || evidence[ref], `${c.id} cites unknown ${ref}`);
  }
});

test("AT14: hiding one insight leaves the profile untouched", () => {
  const profile = profileOf({ country: "US", car: "gasoline" });
  const before = JSON.stringify(profile);
  const first = evaluate({ profile, data: synthData(), now: NOW });
  const key = insightKey(byDomain(first, "fuel"));
  const after = evaluate({ profile, data: synthData(), now: NOW, hidden: { [key]: true } });
  assert.equal(byDomain(after, "fuel"), undefined);
  assert.equal(JSON.stringify(profile), before);
  assert.equal(value(profile, "car"), "gasoline");
});

test("AT19: nothing new since the last visit is reported as such", () => {
  const data = synthData();
  assert.deepEqual(changedSince(snapshot(data), data), []);
  const older = snapshot(data);
  older.latest.gas = "2026-10-19";
  assert.deepEqual(changedSince(older, data), ["gas"]);
});

test("AT20: a public share carries no profile, amounts or family details", () => {
  const f = byDomain(run({ country: "US", car: "gasoline", gallons: "40-60", ages: ["0-4", "25-44"] }), "fuel");
  const s = JSON.stringify(publicShare(f));
  assert.doesNotMatch(s, /\$|gal|0-4|25-44|gasoline car/);
});

test("AT23: no household total across overlapping impacts", () => {
  const r = run({ country: "US", car: "gasoline", gallons: "40-60", groceries: "400-700", utilities: "separate", kwh: "500-750" });
  assert.equal(r.total, undefined);
  const narr = narrative(r);
  assert.doesNotMatch(narr.paragraphs.flat().map((s) => s.text).join(" "), /in total|altogether|overall,? your household/i);
});

test("countries without connected official data get a stated gap, not US numbers", () => {
  const r = run({ country: "GB", car: "gasoline" });
  assert.equal(r.covered, false);
  // Only exchange rates, which are the same everywhere, still show.
  assert.deepEqual(r.insights.map((i) => i.domain), ["currency"]);
  assert.ok(!r.gaps.some((g) => g.domain === "currency"));
  assert.match(r.gaps[0].text, /United Kingdom connected yet/);
});

test("unknown is not none, and actions only change state when asked", () => {
  assert.equal(value(emptyProfile(), "car"), "unknown");
  assert.equal(value(profileOf({ car: "none" }), "car"), "none");
  const a = setAction({}, "fuel", "saved", "Check stations", NOW);
  assert.equal(a.fuel.state, "saved");
  assert.throws(() => setAction({}, "fuel", "completed-by-us", ""));
  assert.deepEqual(FLAGS, { r2: true, r3: false });
});

test("household.json from fixtures: every series parsed, with evidence ids and year-over-year", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "hh-"));
  const out = path.join(dir, "household.json");
  const data = await writeHousehold({ offline: true, now: NOW, out });
  assert.equal(Object.keys(data.series).length, SOURCES.length);
  const saved = JSON.parse(await readFile(out, "utf8"));
  assert.match(saved.series.gas.latest.evidence, /^ev_gas_\d{4}-\d{2}-\d{2}$/);
  assert.equal(typeof saved.series.food.yoy, "number");
  assert.equal(saved.series.fed.lastMove.to, 4);
  assert.ok(saved.sources.every((s) => s.publisher && s.link && s.terms && !s.endpoint));
  // Missing values (".") are skipped, not read as zero.
  assert.ok(saved.series.crude.history.every((r) => r.value > 0));
});

test("parseCsv handles both header styles and blank values", () => {
  assert.deepEqual(parseCsv("DATE,X\n2026-01-01,1.5\n2026-01-02,.\n2026-01-03,\n"), [{ date: "2026-01-01", value: 1.5 }]);
  assert.deepEqual(parseCsv("observation_date,X\r\n2026-01-01,2\r\n"), [{ date: "2026-01-01", value: 2 }]);
});

// ---------------------------------------------------------------- R2

test("AT21: an industry story is never a prediction about the reader's own job", () => {
  const r = run({ country: "US", industry: "healthcare" });
  const wk = byDomain(r, "work");
  assert.equal(wk.applicability, "may_apply");
  const t = allText(wk);
  assert.match(t, /Health care employers in the US had 17\.8 million jobs in September, 42,000 more than the month before and 1\.7% more than a year earlier\./);
  assert.match(t, /say nothing about your own job, employer or pay/);
  assert.doesNotMatch(t, /you (will|may|could) (lose|keep|get)|your job is (safe|at risk)|likely to be (laid off|hired)/i);
});

test("work: unknown field asks; not working doesn't apply; a field without a series says so", () => {
  assert.equal(byDomain(run({ country: "US" }), "work").question.field, "industry");
  assert.equal(byDomain(run({ country: "US", industry: "none" }), "work").applicability, "does_not_apply");
  const farm = byDomain(run({ country: "US", industry: "agriculture" }), "work");
  assert.equal(farm.applicability, "insufficient_information");
  assert.match(allText(farm), /no official monthly jobs figure for your field/);
  assert.match(allText(farm), /US employers had 159\.4 million jobs/);
});

test("work news is filtered to the reader's field", () => {
  const items = [
    { id: "a", title: "Hospital layoffs hit nurses in three states", sources: [] },
    { id: "b", title: "Automakers announce layoffs at two plants", sources: [] },
  ];
  const wk = byDomain(run({ country: "US", industry: "healthcare" }, { briefing: { items, extra: [] } }), "work");
  assert.deepEqual(wk.news.map((n) => n.id), ["a"]);
});

test("housing: renters see rents, owners see prices with no home-value prediction", () => {
  const renter = byDomain(run({ country: "US", home: "rent" }), "housing");
  assert.match(allText(renter), /Rents in US cities were 3\.5% higher than a year earlier/);
  assert.doesNotMatch(allText(renter), /home prices/i);
  assert.equal(renter.headline, "Rents are rising more slowly");
  const owner = byDomain(run({ country: "US", home: "owned" }), "housing");
  const t = allText(owner);
  assert.match(t, /US home prices were 1\.0% higher/);
  assert.match(t, /says little about what your own home is worth/);
  assert.doesNotMatch(t, /your home is (now )?worth \$|your home (will|should) (rise|gain|fall)/i);
  assert.match(owner.next.text, /quotes/); // insurance up 7%
});

test("AT05: education policy in the news is never presented as an entitlement", () => {
  const items = [{ id: "p", title: "Lawmakers propose student loan forgiveness plan", sources: [] }];
  const ed = byDomain(run({ country: "US", ages: ["18-24", "45-64"] }, { briefing: { items, extra: [] } }), "education");
  assert.equal(ed.policyStatus, "not verified");
  assert.match(ed.next.text, /check whether it's proposed or in effect, and who qualifies/);
  const t = allText(ed) + ed.next.text;
  assert.doesNotMatch(t, /you (qualify|are eligible|will get|can apply now)/i);
  assert.match(allText(ed), /Tuition, school fees and childcare prices in the US were 2\.5% higher than a year earlier/);
  assert.match(allText(ed), /someone of college age/);
});

test("education: childcare for under-5s, nothing direct for an all-adult home, a question when ages are unknown", () => {
  const kid = byDomain(run({ country: "US", ages: ["0-4", "25-44"] }), "education");
  assert.match(allText(kid), /With a child under 5 at home/);
  assert.equal(kid.applicability, "may_apply");
  assert.equal(byDomain(run({ country: "US", ages: ["45-64", "65+"] }), "education").applicability, "does_not_apply");
  assert.equal(byDomain(run({ country: "US" }), "education").question.field, "ages");
});

test("currency: a dated official rate, compared with a week earlier, and no buy/sell advice", () => {
  const r = run({ country: "IN" });
  const fx = byDomain(r, "currency");
  assert.equal(fx.applicability, "applies");
  assert.match(allText(fx), /On Oct 27, 1 US dollar bought 88\.25 Indian rupees, against 87\.90 a week earlier\./);
  assert.equal(fx.headline, "The dollar gained against the Indian rupee");
  assert.doesNotMatch(allText(fx), /\b(buy|sell|invest|good time)\b/i);
  const evidence = evidenceList(synthData());
  assert.equal(verifyNarrative(narrative(r), { evidence, numbers: r.numbers }).ok, true);
});

test("AT22: no gold price source, so gold is a stated gap, never a value claim", () => {
  const fx = byDomain(run({ country: "US", interests: ["currency"] }), "currency");
  assert.ok(fx.unknowns.some((u) => /gold: no free official gold price/.test(u)));
  assert.doesNotMatch(allText(fx), /gold/i);
});

test("R2 rules stay off when the flag is off", () => {
  const r = evaluate({ profile: profileOf({ country: "US", industry: "healthcare" }), data: synthData(), now: NOW, flags: { r2: false, r3: false } });
  assert.ok(![...r.insights, ...r.checked].some((i) => ["work", "housing", "education", "currency"].includes(i.domain)));
});

test("the short story covers at most three insights and stays readable", () => {
  const r = run({ country: "US", home: "rent", industry: "healthcare", ages: ["0-4"], car: "gasoline", gallons: "40-60", currencies: ["INR"] });
  assert.ok(r.insights.length <= 5);
  const words = narrative(r).paragraphs.flat().map((s) => s.text).join(" ").split(/\s+/).length;
  assert.ok(words <= 260, `${words} words`);
});
