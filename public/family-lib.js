// Family Intelligence Feed: the private half. Pure functions, no network, no
// DOM, shared by the page (family-ui.js), the ingestion script and the tests.
//
// The household watch list lives only in this browser (localStorage
// "familyWatch"). Matching, ranking and the narrative all run here, against the
// public file data/family.json. Nothing personal is sent anywhere.
//
// Every insight keeps four parts apart:
//   1. Published fact   what the source actually says (linked, dated)
//   2. Household match  which detail the reader gave makes it relevant
//   3. Interpretation   the plausible consequence and how sure we can be
//   4. Next step        what the reader can reasonably do
// and goes to one destination: Act, Plan, Watch, Discover or FYI.

// ------------------------------------------------------------------ switches
// Kill switches: a domain, a rule or a source can be turned off here without
// touching anything else. There is no AI writing in R1 and no notifications.
export const FLAGS = {
  enabled: true,
  generated: false,
  notifications: false,
  domains: { services: true, costs: true, community: true, things: true },
  rulesOff: [],
  sourcesOff: [],
};

import { privateStorage } from "./private-storage.js";

export const WATCH_KEY = "familyWatch";
export const SEEN_KEY = "familySeen";
export const HIDDEN_KEY = "familyHidden";
export const SAVED_KEY = "familySaved";
export const KEYS = [WATCH_KEY, SEEN_KEY, HIDDEN_KEY, SAVED_KEY];
export const TZ = "America/New_York";
const DAY = 864e5;

// ------------------------------------------------------------------ geography

export const BOROUGHS = {
  MN: { name: "Manhattan", county: "New York", cds: 12, zones: ["NYZ072"], parks: "M" },
  BX: { name: "Bronx", county: "Bronx", cds: 12, zones: ["NYZ073"], parks: "X" },
  BK: { name: "Brooklyn", county: "Kings", cds: 18, zones: ["NYZ075"], parks: "B" },
  QN: { name: "Queens", county: "Queens", cds: 14, zones: ["NYZ176", "NYZ178"], parks: "Q" },
  SI: { name: "Staten Island", county: "Richmond", cds: 3, zones: ["NYZ074"], parks: "R" },
};
export const ZONES = Object.fromEntries(Object.entries(BOROUGHS).flatMap(([b, v]) => v.zones.map((z) => [z, b])));
export const ZONE_NAMES = { NYZ072: "Manhattan", NYZ073: "the Bronx", NYZ074: "Staten Island", NYZ075: "Brooklyn", NYZ176: "northern Queens", NYZ178: "southern Queens" };

// US states and territories (USPS codes) and every other country (ISO codes).
export const STATES = {
  AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California", CO: "Colorado", CT: "Connecticut", DE: "Delaware", DC: "District of Columbia",
  FL: "Florida", GA: "Georgia", HI: "Hawaii", ID: "Idaho", IL: "Illinois", IN: "Indiana", IA: "Iowa", KS: "Kansas", KY: "Kentucky", LA: "Louisiana", ME: "Maine",
  MD: "Maryland", MA: "Massachusetts", MI: "Michigan", MN: "Minnesota", MS: "Mississippi", MO: "Missouri", MT: "Montana", NE: "Nebraska", NV: "Nevada",
  NH: "New Hampshire", NJ: "New Jersey", NM: "New Mexico", NY: "New York", NC: "North Carolina", ND: "North Dakota", OH: "Ohio", OK: "Oklahoma", OR: "Oregon",
  PA: "Pennsylvania", RI: "Rhode Island", SC: "South Carolina", SD: "South Dakota", TN: "Tennessee", TX: "Texas", UT: "Utah", VT: "Vermont", VA: "Virginia",
  WA: "Washington", WV: "West Virginia", WI: "Wisconsin", WY: "Wyoming", PR: "Puerto Rico", GU: "Guam", VI: "U.S. Virgin Islands", AS: "American Samoa", MP: "Northern Mariana Islands",
};
// Canadian provinces and territories, and the UK's four nations, for the
// country editions (fixed choices, kept on this device).
export const CA_PROVINCES = { AB: "Alberta", BC: "British Columbia", MB: "Manitoba", NB: "New Brunswick", NL: "Newfoundland and Labrador", NS: "Nova Scotia", NT: "Northwest Territories", NU: "Nunavut", ON: "Ontario", PE: "Prince Edward Island", QC: "Quebec", SK: "Saskatchewan", YT: "Yukon" };
export const UK_NATIONS = { "GB-ENG": "England", "GB-SCT": "Scotland", "GB-WLS": "Wales", "GB-NIR": "Northern Ireland" };
const COUNTRY_CODES =
  "AD AE AF AG AI AL AM AO AQ AR AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GT GW GY HK HN HR HT HU ID IE IL IM IN IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG US UY UZ VA VC VE VG VN VU WF WS XK YE YT ZA ZM ZW".split(" ");
const regionName = (() => {
  try {
    const d = new Intl.DisplayNames(["en"], { type: "region" });
    return (c) => (c === "US" ? "United States" : d.of(c) ?? c);
  } catch {
    return (c) => c;
  }
})();
export const COUNTRIES = Object.fromEntries(COUNTRY_CODES.map((c) => [c, regionName(c)]));

// A ZIP code is turned into places on this device, from fixed tables: never
// looked up online. First three digits → state (USPS prefixes); a New York City
// ZIP → its borough. Military (AA/AE/AP) and unassigned prefixes aren't places.
const ZIP3 = [
  [5, 5, "NY"], [6, 7, "PR"], [8, 8, "VI"], [9, 9, "PR"], [10, 27, "MA"], [28, 29, "RI"], [30, 38, "NH"], [39, 49, "ME"], [50, 54, "VT"], [55, 55, "MA"], [56, 59, "VT"],
  [60, 69, "CT"], [70, 89, "NJ"], [100, 149, "NY"], [150, 196, "PA"], [197, 199, "DE"], [200, 200, "DC"], [201, 201, "VA"], [202, 205, "DC"], [206, 219, "MD"],
  [220, 246, "VA"], [247, 268, "WV"], [270, 289, "NC"], [290, 299, "SC"], [300, 319, "GA"], [320, 339, "FL"], [341, 349, "FL"], [350, 369, "AL"], [370, 385, "TN"],
  [386, 397, "MS"], [398, 399, "GA"], [400, 427, "KY"], [430, 459, "OH"], [460, 479, "IN"], [480, 499, "MI"], [500, 528, "IA"], [530, 549, "WI"], [550, 567, "MN"],
  [569, 569, "DC"], [570, 577, "SD"], [580, 588, "ND"], [590, 599, "MT"], [600, 629, "IL"], [630, 658, "MO"], [660, 679, "KS"], [680, 693, "NE"], [700, 714, "LA"],
  [716, 729, "AR"], [730, 732, "OK"], [733, 733, "TX"], [734, 749, "OK"], [750, 799, "TX"], [800, 816, "CO"], [820, 831, "WY"], [832, 838, "ID"], [840, 847, "UT"],
  [850, 865, "AZ"], [870, 884, "NM"], [885, 885, "TX"], [889, 898, "NV"], [900, 961, "CA"], [967, 968, "HI"], [969, 969, "GU"], [970, 979, "OR"], [980, 994, "WA"], [995, 999, "AK"],
];
// ZIPs that straddle the city line (Floral Park, New Hyde Park): the reader says.
const NYC_EDGE = new Set(["11001", "11040"]);
export function nycBoroughOfZip(zip) {
  const n = Number(zip);
  if (n >= 10001 && n <= 10282) return "MN";
  if (n >= 10301 && n <= 10314) return "SI";
  if (n >= 10451 && n <= 10475) return "BX";
  if (n >= 11201 && n <= 11256) return "BK";
  if (n === 11004 || n === 11005 || (n >= 11101 && n <= 11120) || (n >= 11351 && n <= 11385) || (n >= 11411 && n <= 11439) || (n >= 11690 && n <= 11697)) return "QN";
  return null;
}
export function placeFromZip(zip) {
  const z = String(zip ?? "").trim();
  if (!/^\d{5}$/.test(z)) return null;
  const p = Number(z.slice(0, 3));
  const st = ZIP3.find(([lo, hi]) => p >= lo && p <= hi)?.[2];
  if (!st) return null;
  const borough = nycBoroughOfZip(z);
  return { country: "US", state: st, city: borough ? "nyc" : NYC_EDGE.has(z) ? "unknown" : "other", borough };
}

export const PROVIDERS = {
  coned: { name: "Con Edison", boroughs: ["MN", "BX", "BK", "QN", "SI"] },
  kedny: { name: "National Grid (Brooklyn, Staten Island, parts of Queens)", boroughs: ["BK", "SI", "QN"] },
  kedli: { name: "National Grid Long Island (including the Rockaways)", boroughs: ["QN"] },
};

export const SUBWAY_LINES = ["1", "2", "3", "4", "5", "6", "7", "A", "C", "E", "B", "D", "F", "M", "G", "J", "Z", "L", "N", "Q", "R", "W", "GS", "FS", "H", "SI"];
const LINE_LABEL = { GS: "42 St Shuttle", FS: "Franklin Av Shuttle", H: "Rockaway Park Shuttle", SI: "Staten Island Railway" };
// Commuter rail lines, as "<railroad>:<GTFS route id>" (MTA's published route ids).
export const RAIL_LINES = {
  "LIRR:1": "LIRR Babylon Branch", "LIRR:2": "LIRR Hempstead Branch", "LIRR:3": "LIRR Oyster Bay Branch", "LIRR:4": "LIRR Ronkonkoma Branch", "LIRR:5": "LIRR Montauk Branch",
  "LIRR:6": "LIRR Long Beach Branch", "LIRR:7": "LIRR Far Rockaway Branch", "LIRR:8": "LIRR West Hempstead Branch", "LIRR:9": "LIRR Port Washington Branch", "LIRR:10": "LIRR Port Jefferson Branch",
  "LIRR:11": "LIRR Belmont Park", "LIRR:12": "LIRR City Terminal Zone (Penn, Grand Central, Atlantic, Jamaica)", "LIRR:13": "LIRR Greenport service",
  "MNR:1": "Metro-North Hudson Line", "MNR:2": "Metro-North Harlem Line", "MNR:3": "Metro-North New Haven Line", "MNR:4": "Metro-North New Canaan Branch", "MNR:5": "Metro-North Danbury Branch", "MNR:6": "Metro-North Waterbury Branch",
};
// MTA bus route codes: B, BX, M, Q, S (local and Select Bus Service "+"),
// express BM, BXM, QM, SIM, X. A code, like a ZIP, never free text.
export const BUS_RE = /^(B|BX|M|Q|S|BM|BXM|QM|SIM|X)\d{1,3}[A-Z]?\+?$/;
export const busCode = (s) => {
  const c = String(s ?? "").trim().toUpperCase().replace(/\s+/g, "").replace(/-?SBS$/, "+");
  return BUS_RE.test(c) ? c : null;
};
const routeLabel = (l) => (RAIL_LINES[l] ? RAIL_LINES[l] : BUS_RE.test(l) ? `the ${l} bus` : LINE_LABEL[l] ?? `the ${l}`);

// Product kinds a household can watch for recalls. Matching is by words in the
// recall's title and product names; it can only ever say "check your model".
export const PRODUCT_KINDS = {
  heaters: { label: "Space heaters", words: /\b(space heaters?|heaters?)\b/i },
  kitchen: { label: "Kitchen appliances", words: /\b(coffee makers?|french press|blenders?|air fryers?|toasters?|kettles?|pressure cookers?|slow cookers?|microwaves?|ranges?|ovens?|cooktops?|dishwashers?|refrigerators?)\b/i },
  baby: { label: "Baby gear (cribs, strollers, car seats)", words: /\b(cribs?|bassinets?|strollers?|car seats?|high chairs?|baby|infant|play yards?|bouncers?|swings?)\b/i },
  kids: { label: "Toys and kids' products", words: /\b(toys?|children'?s|kids'?|youth)\b/i },
  furniture: { label: "Dressers and furniture", words: /\b(dressers?|chests? of drawers|bookcases?|furniture|cabinets?|tables?|chairs?|beds?|bunk)\b/i },
  ebikes: { label: "E-bikes, scooters and batteries", words: /\b(e-?bikes?|electric bicycles?|scooters?|hoverboards?|lithium|batter(y|ies))\b/i },
  chargers: { label: "Chargers and power banks", words: /\b(chargers?|power banks?|charging|adapters?|extension cords?|power strips?)\b/i },
  helmets: { label: "Helmets and sports gear", words: /\b(helmets?|bicycles?|bikes?|treadmills?|exercise|fitness)\b/i },
  clothing: { label: "Children's sleepwear and clothing", words: /\b(sleepwear|pajamas?|hoodies?|garments?|clothing)\b/i },
  alarms: { label: "Smoke and CO alarms", words: /\b(smoke alarms?|smoke detectors?|carbon monoxide|co alarms?)\b/i },
};
// The major food allergens US and UK labels must declare. Recalls name them
// as "undeclared"; the reader's choices stay on the device.
export const ALLERGENS = { peanut: "Peanuts", treenut: "Tree nuts", milk: "Milk", egg: "Eggs", wheat: "Wheat or gluten", soy: "Soy", fish: "Fish", shellfish: "Shellfish", sesame: "Sesame" };
export const productKinds = (text) => Object.entries(PRODUCT_KINDS).filter(([, k]) => k.words.test(String(text ?? ""))).map(([id]) => id);

// ------------------------------------------------------------------ watch list

const opt = (value, label) => ({ value, label });
const AGES = [opt("0-4", "Under 5"), opt("5-12", "5–12"), opt("13-17", "13–17"), opt("18-24", "18–24"), opt("25-64", "25–64"), opt("65+", "65 and over")];

// The six cards. Nothing here asks for a name, a birth date, an address, an
// account number, income or free text: only choices from fixed lists.
export const CARDS = {
  places: { icon: "📍", title: "Our places", blurb: "Where you live and where you go, so local notices reach the right household.", enables: ["Weather alerts for your area", "Street events and closures in your district", "Things to do in your borough"] },
  people: { icon: "👪", title: "Our people", blurb: "Age bands and stages only. No names or birthdays.", enables: ["Kids' and seniors' activities", "Which events suit your household"] },
  things: { icon: "🧰", title: "Our things", blurb: "Kinds of products in your home, and food allergies to watch for. We match recalls by kind, never by your model or brand.", enables: ["Product recalls worth checking", "Food recalls for undeclared allergens"] },
  services: { icon: "🔌", title: "Our services", blurb: "Your utility companies and the subway, bus and train lines you use.", enables: ["Approved utility rate changes", "Subway, bus, LIRR and Metro-North alerts on your lines"] },
  plans: { icon: "🗓", title: "Our plans", blurb: "What's coming up for you, so related changes rank higher.", enables: ["Gas prices if you drive", "New York prices if you're budgeting", "More things to do if you're looking for outings"] },
  interests: { icon: "✨", title: "Our interests", blurb: "Activities you enjoy, for the Discover picks.", enables: ["Parks events and markets that fit"] },
};

export const FIELDS = {
  // Five digits, checked against fixed tables on this device; never sent anywhere.
  zip: { card: "places", label: "Your ZIP code", input: "zip", help: { text: "Stays on this device. It only tells us your state and, in New York City, your borough." } },
  state: { card: "places", label: "No ZIP? Your state", input: "select", options: Object.entries(STATES).map(([k, v]) => opt(k, v)), when: (w) => value(w, "zip") === "unknown" && ["unknown", "US"].includes(value(w, "country")) },
  country: { card: "places", label: "Outside the US? Your country", input: "select", options: Object.entries(COUNTRIES).sort((a, b) => (a[0] === "US" ? -1 : b[0] === "US" ? 1 : a[1].localeCompare(b[1]))).map(([k, v]) => opt(k, v)), when: (w) => value(w, "zip") === "unknown" },
  province: { card: "places", label: "Province or territory", input: "select", options: Object.entries(CA_PROVINCES).map(([k, v]) => opt(k, v)), when: (w) => value(w, "country") === "CA" },
  nation: { card: "places", label: "Which part of the UK", input: "select", options: Object.entries(UK_NATIONS).map(([k, v]) => opt(k, v)), when: (w) => value(w, "country") === "GB" },
  city: { card: "places", label: "Do you live in New York City?", options: [opt("nyc", "Yes, New York City"), opt("other", "No, somewhere else")], when: (w) => value(w, "zip") === "unknown" && ["unknown", "NY"].includes(value(w, "state")) && ["unknown", "US"].includes(value(w, "country")) },
  borough: { card: "places", label: "Borough", options: Object.entries(BOROUGHS).map(([k, v]) => opt(k, v.name)), when: (w) => value(w, "city") === "nyc" },
  cd: {
    card: "places",
    label: "Community district",
    help: { text: "Find yours on NYC Planning's community profiles", url: "https://communityprofiles.planning.nyc.gov/" },
    options: (w) => {
      const b = value(w, "borough");
      return BOROUGHS[b] ? Array.from({ length: BOROUGHS[b].cds }, (_, i) => opt(`${b}${String(i + 1).padStart(2, "0")}`, `${BOROUGHS[b].name} ${i + 1}`)) : [];
    },
    when: (w) => !!BOROUGHS[value(w, "borough")],
  },
  zone: { card: "places", label: "Part of Queens (for weather alerts)", options: [opt("NYZ176", "Northern Queens"), opt("NYZ178", "Southern Queens")], when: (w) => value(w, "borough") === "QN" },
  travel: { card: "places", label: "Boroughs you often go to", multi: true, options: Object.entries(BOROUGHS).map(([k, v]) => opt(k, v.name)), when: (w) => value(w, "city") === "nyc" },
  ages: { card: "people", label: "Who lives with you (ages)", multi: true, options: AGES },
  stages: { card: "people", label: "Stages", multi: true, options: [opt("preschool", "Preschool"), opt("school", "School (K–12)"), opt("college", "College"), opt("working", "Working"), opt("retired", "Retired")] },
  products: { card: "things", label: "Products in your home", multi: true, options: Object.entries(PRODUCT_KINDS).map(([k, v]) => opt(k, v.label)) },
  // Fixed choices only, kept on this device (and inside the lock, when it's on).
  allergens: { card: "things", label: "Food allergies to watch recalls for", multi: true, options: Object.entries(ALLERGENS).map(([k, v]) => opt(k, v)).concat([opt("none", "None of these")]) },
  electric: { card: "services", label: "Electricity company", options: [opt("coned", "Con Edison"), opt("pseg", "PSEG Long Island (Rockaways)"), opt("included", "Included in rent"), opt("none", "None")] },
  gas: { card: "services", label: "Gas company", options: [opt("coned", "Con Edison"), opt("kedny", "National Grid (Brooklyn, SI, Queens)"), opt("kedli", "National Grid Long Island (Rockaways)"), opt("included", "Included in rent"), opt("none", "No gas service")] },
  lines: { card: "services", label: "Subway lines you use", multi: true, options: SUBWAY_LINES.map((l) => opt(l, LINE_LABEL[l] ?? l)) },
  // Up to eight route codes such as B62, M15+ or SIM1C, checked against the pattern above.
  buses: { card: "services", label: "Bus routes you use", input: "codes", multi: true, max: 8, normalize: busCode, placeholder: "e.g. B62", help: { text: "Route codes only, like B62, M15+ or QM2. Stays on this device." } },
  rail: { card: "services", label: "LIRR and Metro-North lines you use", multi: true, options: Object.entries(RAIL_LINES).map(([k, v]) => opt(k, v)) },
  plans: { card: "plans", label: "Coming up", multi: true, options: [opt("drive", "We drive regularly"), opt("budget", "Watching the household budget"), opt("outings", "Looking for things to do"), opt("moving", "Moving within the city")] },
  interests: {
    card: "interests",
    label: "Activities you enjoy",
    multi: true,
    options: [opt("fitness", "Fitness"), opt("kids", "Kids' activities"), opt("arts", "Arts and crafts"), opt("nature", "Nature and gardening"), opt("history", "History and tours"), opt("sports", "Sports"), opt("volunteer", "Volunteering"), opt("learning", "Learning and workshops"), opt("markets", "Farmers' markets"), opt("seniors", "Seniors' programs")],
  },
};
export const optionsOf = (key, w) => (typeof FIELDS[key].options === "function" ? FIELDS[key].options(w) : FIELDS[key].options ?? []);
export const labelOf = (key, v, w) => {
  const list = optionsOf(key, w ?? { fields: { borough: { value: String(v).slice(0, 2) } } });
  return [v].flat().map((x) => list.find((o) => o.value === x)?.label ?? x).join(", ");
};

// "unknown" (never answered) is absence; "none" and "included" (not
// applicable) are real answers that stop questions without guessing.
export const emptyWatch = () => ({ version: 0, fields: {} });
export function value(w, key) {
  const f = w?.fields?.[key];
  return f ? f.value : "unknown";
}
export function setField(w, key, v, { now = Date.now(), provenance = "user_confirmed" } = {}) {
  if (!FIELDS[key]) throw new Error(`unknown field ${key}`);
  const vals = [v].flat().filter((x) => x != null && x !== "" && x !== "unknown").map((x) => (key === "zip" ? String(x).trim() : x));
  if (key === "zip") {
    if (vals.length && !placeFromZip(vals[0])) throw new Error("not a US ZIP code we recognize");
  } else if (FIELDS[key].input === "codes") {
    for (let i = 0; i < vals.length; i++) {
      const c = FIELDS[key].normalize(vals[i]);
      if (!c) throw new Error(`not a route code: ${vals[i]}`);
      vals[i] = c;
    }
    if (vals.length > FIELDS[key].max) throw new Error(`at most ${FIELDS[key].max}`);
  } else {
    const allowed = new Set(optionsOf(key, w).map((o) => o.value));
    if (vals.some((x) => !allowed.has(x))) throw new Error(`not an option for ${key}`);
  }
  const fields = { ...(w?.fields ?? {}) };
  if (!vals.length) delete fields[key];
  else {
    const at = new Date(now).toISOString();
    fields[key] = { value: FIELDS[key].multi ? [...new Set(vals)] : vals[0], provenance, confirmedAt: at, reconfirmBy: new Date(now + 365 * DAY).toISOString().slice(0, 10) };
  }
  // A change of place clears what depended on it. Places worked out from the
  // ZIP (or implied by a state or country) are marked as derived, not confirmed.
  const at = new Date(now).toISOString();
  const derive = (k, val) => {
    if (val == null || val === "unknown") delete fields[k];
    else fields[k] = { value: val, provenance: "derived", from: key, confirmedAt: at, reconfirmBy: new Date(now + 365 * DAY).toISOString().slice(0, 10) };
  };
  const NYC_KEYS = ["borough", "cd", "zone", "travel"];
  const clearNyc = () => NYC_KEYS.forEach((k) => delete fields[k]);
  if (key === "zip") {
    const prevB = w?.fields?.borough?.value;
    if (vals.length) {
      const p = placeFromZip(vals[0]);
      derive("country", p.country);
      derive("state", p.state);
      derive("city", p.city);
      if (p.city !== "nyc") clearNyc();
      else if (p.borough !== prevB) {
        clearNyc();
        derive("borough", p.borough);
      }
    } else for (const k of ["country", "state", "city", "borough"]) if (fields[k]?.from === "zip") delete fields[k];
  }
  if ((key === "state" || key === "zip") && vals.length) {
    delete fields.province;
    delete fields.nation;
  }
  if (key === "state" && vals.length) {
    delete fields.zip;
    derive("country", "US");
    if (vals[0] !== "NY") {
      derive("city", "other");
      clearNyc();
    } else if (fields.city?.from === "zip") delete fields.city;
  }
  if (key === "country") {
    if (vals[0] !== "CA") delete fields.province;
    if (vals[0] !== "GB") delete fields.nation;
  }
  if (key === "country" && vals.length) {
    delete fields.zip;
    if (vals[0] !== "US") {
      delete fields.state;
      derive("city", "other");
      clearNyc();
    }
  }
  if (key === "city" && vals.length) {
    if (vals[0] === "nyc") {
      if (fields.zip && placeFromZip(fields.zip.value)?.city !== "nyc") delete fields.zip;
      derive("state", "NY");
      derive("country", "US");
    } else if (fields.zip && placeFromZip(fields.zip.value)?.city === "nyc") delete fields.zip;
  }
  if (key === "city" && vals[0] !== "nyc") clearNyc();
  if (key === "borough") {
    if (fields.cd && !String(fields.cd.value).startsWith(vals[0])) delete fields.cd;
    if (vals[0] !== "QN") delete fields.zone;
    if (fields.zip && placeFromZip(fields.zip.value)?.borough !== vals[0]) delete fields.zip;
  }
  return { version: (w?.version ?? 0) + 1, fields };
}
export function loadWatch(storage = privateStorage) {
  try {
    const w = JSON.parse(storage?.getItem(WATCH_KEY) ?? "null");
    if (w && typeof w === "object" && w.fields && typeof w.fields === "object") return w;
  } catch {}
  return emptyWatch();
}
export const saveWatch = (w, storage = privateStorage) => {
  try {
    storage?.setItem(WATCH_KEY, JSON.stringify(w));
  } catch {}
};
// Delete everything this feature keeps on the device.
export function deleteAll(storage = privateStorage) {
  for (const k of KEYS) {
    try {
      storage?.removeItem(k);
    } catch {}
  }
}
export const exportWatch = (w) => JSON.stringify({ kind: "justvisualnews-family-watch-list", exported: new Date().toISOString(), watch: w }, null, 2);
export const answered = (w, card) => Object.keys(FIELDS).filter((k) => (!card || FIELDS[k].card === card) && value(w, k) !== "unknown");
const has = (w, key, v) => [value(w, key)].flat().includes(v);

// ------------------------------------------------------------------ coverage

export const COVERED = { nyc: "New York City" };
// Countries outside the US with a national edition, and what each watches.
export const COUNTRY_EDITIONS = {
  GB: "UK food allergy alerts and recalls (Food Standards Agency) and England flood warnings (Environment Agency)",
  CA: "Canadian food and product recalls (Health Canada, CFIA) and weather warnings by province (Environment and Climate Change Canada)",
};
// personal (a New York City borough), general (New York City, or nothing given
// yet), state (a US state: statewide alerts and national figures), national
// (the US, no state), unsupported (another country: no sources yet).
export function editionOf(w) {
  const city = value(w, "city");
  const country = value(w, "country");
  const st = value(w, "state");
  if (COUNTRY_EDITIONS[country]) return { kind: "country", label: `Your edition for ${COUNTRIES[country] ?? country}`, country };
  if (country !== "unknown" && country !== "US") return { kind: "unsupported", label: `Not covered yet in ${COUNTRIES[country] ?? country}`, country };
  if (city !== "nyc" && st !== "unknown") return { kind: "state", label: `Your edition for ${STATES[st]}`, state: st };
  if (city === "other" || (city === "unknown" && country === "US")) return { kind: "national", label: "United States edition" };
  if (city === "unknown" || value(w, "borough") === "unknown") return { kind: "general", label: "General New York City edition" };
  return { kind: "personal", label: `Your edition for ${BOROUGHS[value(w, "borough")].name}` };
}

// fresh / stale / degraded / review / paused / never, from each source's health.
export function sourceStatus(src, now = Date.now()) {
  const h = src.health ?? {};
  if (src.status === "paused" || h.state === "paused" || FLAGS.sourcesOff.includes(src.id)) return "paused";
  if (h.state === "review") return "review";
  if (!h.lastSuccess) return "never";
  const old = now - Date.parse(h.lastSuccess) > src.freshMinutes * 60000;
  if (h.state === "degraded" || h.failures > 0) return old ? "degraded" : "degraded_recent";
  return old ? "stale" : "fresh";
}
export const STATUS_TEXT = {
  fresh: "Up to date",
  degraded_recent: "Last check failed; earlier data is still recent",
  degraded: "Not working: showing older data",
  stale: "Out of date",
  review: "Paused for review (the source refused or blocked access)",
  paused: "Paused",
  never: "Not checked yet",
};
export const usable = (st) => st === "fresh" || st === "degraded_recent";

export function coverage(data, w, now = Date.now()) {
  const sources = (data?.sources ?? []).map((s) => ({ ...s, st: sourceStatus(s, now) }));
  const byDomain = {};
  for (const s of sources) (byDomain[s.domain] ??= []).push(s);
  const edition = editionOf(w);
  const country = edition.kind === "country" ? edition.country : "US";
  // Only sources that serve this edition's country count as gaps in it.
  const problems = sources.filter((s) => !usable(s.st) && s.st !== "paused" && (s.country ?? "US") === country);
  return { edition, sources, byDomain, problems, partial: problems.length > 0, pilot: data?.pilot ?? null, gaps: data?.pilot?.gaps ?? [] };
}

// ------------------------------------------------------------------ time

const fmtDay = new Intl.DateTimeFormat("en-US", { timeZone: TZ, weekday: "short", month: "short", day: "numeric" });
const fmtTime = new Intl.DateTimeFormat("en-US", { timeZone: TZ, hour: "numeric", minute: "2-digit" });
const ms = (iso) => (iso ? Date.parse(iso.length === 10 ? `${iso}T12:00:00-05:00` : iso) : NaN);
export function when(ev) {
  if (ev.dateKind === "ambiguous") return ev.facts?.season ? `${ev.facts.hours ? `${ev.facts.hours}, ` : ""}${ev.facts.season} (as listed; not an exact date)` : "Dates not given as exact dates";
  if (!ev.start) return "Date not given";
  if (ev.dateKind === "date" || ev.start.length === 10) return fmtDay.format(new Date(ms(ev.start)));
  const s = new Date(ev.start);
  const e = ev.end ? new Date(ev.end) : null;
  const sameDay = e && fmtDay.format(s) === fmtDay.format(e);
  return `${fmtDay.format(s)}, ${fmtTime.format(s)}${e ? `–${sameDay ? "" : `${fmtDay.format(e)}, `}${fmtTime.format(e)}` : ""} (New York time)`;
}
// Wall-clock time as the source wrote it (NWS offices use their own zone).
const fmtUtc = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
export function whenLocal(iso) {
  const m = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)/.exec(iso ?? "");
  return m ? `${fmtUtc.format(new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5])))} local time` : String(iso ?? "");
}
export const dayLabel = (iso) => fmtDay.format(new Date(ms(iso)));
const startsWithin = (ev, now, days) => Number.isFinite(ms(ev.start)) && ms(ev.start) - now < days * DAY;
const isOngoing = (ev, now) => Number.isFinite(ms(ev.start)) && ms(ev.start) <= now && (!ev.end || ms(ev.end) > now);
const isFuture = (ev, now) => Number.isFinite(ms(ev.start)) && ms(ev.start) > now;

// ------------------------------------------------------------------ rules
// Each rule: which source(s) it reads, which watch-list fields it needs, and a
// match that returns applicability with the matched field names. Wording comes
// only from the event's own fields and the reader's own choices.

export const APPLY = {
  confirmed_match: "Matches your household",
  possible_match: "May apply to you",
  insufficient_information: "Not enough to say",
  not_applicable: "Doesn't apply",
};
export const DESTINATIONS = {
  act: { icon: "❗", label: "Act", means: "A verified applicable deadline or check" },
  plan: { icon: "🗓", label: "Plan", means: "A relevant change coming up" },
  watch: { icon: "👀", label: "Watch", means: "A possible effect, waiting on evidence" },
  discover: { icon: "✨", label: "Discover", means: "An opportunity or activity" },
  fyi: { icon: "ℹ️", label: "FYI", means: "Useful context, nothing to do" },
};
const r = (applicability, matched, reason, extra = {}) => ({ applicability, matched, reason, ...extra });
const NO = (reason) => r("not_applicable", [], reason);
const boroughName = (b) => BOROUGHS[b]?.name ?? b;
const lineList = (ls) => ls.map(routeLabel).join(", ").replace(/, ([^,]*)$/, " and $1");

const INTEREST_WORDS = {
  fitness: /fitness|exercise|yoga|running|jogging|dance|shape up/i,
  kids: /best for kids|kids|children|family|teens/i,
  arts: /\bart|crafts|music|theater|film|performance/i,
  nature: /nature|garden|wildlife|birding|hiking|forest|urban park rangers/i,
  history: /history|tours|historic/i,
  sports: /sports|swimming|basketball|soccer|tennis|baseball|athletic/i,
  volunteer: /volunteer|it's my park|clean-up/i,
  learning: /education|workshops|classes|academics|science|lecture/i,
  markets: /farmers market|greenmarket|market/i,
  seniors: /seniors|older adults/i,
};
const interestHits = (w, text) => [value(w, "interests")].flat().filter((i) => INTEREST_WORDS[i]?.test(text));
const KIDS = ["0-4", "5-12", "13-17"];

export const RULES = {
  "weather@1": {
    domain: "services",
    sources: ["nws-nyc"],
    needs: ["borough"],
    match(ev, w) {
      const b = value(w, "borough");
      if (b === "unknown") return r("insufficient_information", [], "Add your borough to see which alerts cover you.", { missing: ["borough"] });
      const mine = value(w, "zone") !== "unknown" ? [value(w, "zone")] : BOROUGHS[b].zones;
      const hit = (ev.geo.zones ?? []).filter((z) => mine.includes(z));
      if (!hit.length) {
        const travel = [value(w, "travel")].flat().filter((t) => ev.geo.boroughs?.includes(t));
        return travel.length ? r("possible_match", ["travel"], `It covers ${travel.map(boroughName).join(" and ")}, where you often go.`) : NO(`It doesn't cover ${boroughName(b)}.`);
      }
      if (hit.length < mine.length) return r("possible_match", ["borough"], `It covers ${hit.map((z) => ZONE_NAMES[z]).join(" and ")}, not all of ${boroughName(b)}.`, { missing: ["zone"] });
      return r("confirmed_match", value(w, "zone") !== "unknown" ? ["borough", "zone"] : ["borough"], `It covers ${hit.map((z) => ZONE_NAMES[z]).join(" and ")}, where you live.`);
    },
    destination(ev, m, now) {
      if (m.applicability !== "confirmed_match") return "watch";
      if (/Severe|Extreme/.test(ev.facts.severity) || /Warning/i.test(ev.facts.event)) return "act";
      return isFuture(ev, now) ? "plan" : "fyi";
    },
    fact: (ev) => `The National Weather Service issued a ${ev.facts.event} for ${(ev.geo.zones ?? []).map((z) => ZONE_NAMES[z]).join(", ")}${ev.end ? `, until ${when({ ...ev, start: ev.end, end: null })}` : ""}.`,
    interpretation: (ev, m) => ({
      text: `${ev.facts.severity === "Unknown" ? "The" : `The NWS rates it ${ev.facts.severity.toLowerCase()}, and the`} conditions are ${ev.facts.certainty === "Unknown" ? "as described in the alert" : ev.facts.certainty.toLowerCase()}. ${m.applicability === "possible_match" ? "Whether it reaches you depends on exactly where you are." : "It covers your whole area, but conditions vary street by street."}`,
      uncertainty: "Weather forecasts change; the alert itself is the authority.",
    }),
    next: (ev) => ({ text: "Read the full alert and its instructions.", url: ev.url }),
  },

  // Outside New York City: severe and extreme alerts anywhere in the reader's
  // state. We know the state (from the ZIP or the reader), never the county, so
  // this is "may apply" at most, with the listed areas to check.
  "weather-state@1": {
    domain: "services",
    sources: ["nws-us"],
    needs: ["zip"],
    match(ev, w) {
      if (value(w, "city") === "nyc") return NO("Your New York City alerts cover where you live.");
      const st = value(w, "state");
      if (st === "unknown") return r("insufficient_information", [], "Add your ZIP code or state to see severe weather alerts.", { missing: ["zip"] });
      if (!(ev.geo.states ?? []).includes(st)) return NO(`It's not in ${STATES[st]}.`);
      return r("possible_match", value(w, "zip") !== "unknown" ? ["zip"] : ["state"], `It's for parts of ${STATES[st]}${value(w, "zip") !== "unknown" ? ", the state of your ZIP code" : ""}. Check whether your county is listed.`);
    },
    destination: (ev, m) => (m.applicability === "possible_match" ? "watch" : "fyi"),
    fact: (ev) => `The National Weather Service issued a ${ev.facts.event} for ${ev.facts.areas}${ev.end ? `, until ${whenLocal(ev.end)}` : ""}.`,
    interpretation: (ev) => ({
      text: `The NWS rates it ${String(ev.facts.severity).toLowerCase()}. It covers only the areas listed, which may or may not include yours.`,
      uncertainty: "We know your state, not your county; the alert itself is the authority.",
    }),
    next: (ev) => ({ text: "Open the alert and check whether your county is listed.", url: ev.url }),
  },

  "transit@1": {
    domain: "services",
    sources: ["mta-subway", "mta-bus", "mta-lirr", "mta-mnr"],
    needs: ["lines"],
    match(ev, w) {
      const field = ev.sid === "mta-bus" ? "buses" : ev.sid === "mta-subway" ? "lines" : "rail";
      const mine = ["lines", "buses", "rail"].flatMap((f) => [value(w, f)].flat().filter((l) => l !== "unknown").map((l) => [f, l]));
      if (!mine.length) return r("insufficient_information", [], "Add the lines you use to see their alerts.", { missing: [field] });
      const hit = (ev.geo.routes ?? []).filter((l) => mine.some(([, x]) => x === l));
      if (!hit.length) return value(w, field) === "unknown" ? r("insufficient_information", [], `Add the ${field === "buses" ? "bus routes" : field === "rail" ? "LIRR or Metro-North lines" : "subway lines"} you use to see these alerts.`, { missing: [field] }) : NO("Not on your lines.");
      return r("confirmed_match", [...new Set(mine.filter(([, x]) => hit.includes(x)).map(([f]) => f))], `It's on ${lineList(hit)}, which you use.`, { hit });
    },
    destination(ev, m, now) {
      if (ev.type === "disruption" && isOngoing(ev, now)) return "act";
      return isFuture(ev, now) ? "plan" : "fyi";
    },
    fact: (ev) => `${ev.title.replace(/\s*\n\s*/g, " ")} (${{ "mta-lirr": "LIRR", "mta-mnr": "Metro-North" }[ev.sid] ?? "MTA"}${ev.start ? `, ${when(ev)}` : ""}).`,
    interpretation: (ev) => ({
      text: ev.type === "disruption" ? "Trips on this line may take longer right now." : `Trips on this line ${ev.facts.periods > 1 ? `will run differently during ${ev.facts.periods} periods` : "will run differently while the work lasts"}.`,
      uncertainty: "The MTA updates service changes often; times can shift.",
    }),
    next: (ev, m, now) => ({ text: ev.type === "disruption" && isOngoing(ev, now) ? "Check the line before you leave." : "Check your trip before the dates above.", url: ev.url }),
  },

  "streets@1": {
    domain: "services",
    sources: ["nyc-permits"],
    needs: ["borough", "cd"],
    applies: (ev) => ev.type === "disruption" || !!ev.facts.closure,
    match(ev, w) {
      const b = value(w, "borough");
      const cd = value(w, "cd");
      if (b === "unknown") return r("insufficient_information", [], "Add your borough and community district to see street events near you.", { missing: ["borough", "cd"] });
      if (!ev.geo.boroughs.includes(b)) return NO(`It's not in ${boroughName(b)}.`);
      if (cd === "unknown") return r("possible_match", ["borough"], `It's in ${boroughName(b)}; your community district would tell us if it's near you.`, { missing: ["cd"] });
      // A neighbouring district is a different district: no match, however close.
      if (!ev.geo.cds.length) return r("possible_match", ["borough"], `It's in ${boroughName(b)}; the permit doesn't say which district.`);
      return ev.geo.cds.includes(cd) ? r("confirmed_match", ["borough", "cd"], `It's in your community district (${labelOf("cd", cd)}).`) : NO("It's in a different community district.");
    },
    destination: (ev, m, now) => (m.applicability === "confirmed_match" && startsWithin(ev, now, 7) ? "plan" : "fyi"),
    fact: (ev) => `A permit for “${ev.title}” (${ev.facts.eventType.toLowerCase()}) at ${ev.facts.location}, ${when(ev)}${ev.facts.closure ? `, with ${ev.facts.closure.toLowerCase()}` : ""}.`,
    interpretation: (ev) => ({ text: ev.facts.closure ? "Parking, deliveries and getting around those blocks may be harder while it's on." : "There may be crowds on those blocks while it's on.", uncertainty: "A district is large; this may not be on your street." }),
    next: () => ({ text: "Check the location before planning car trips or deliveries.", url: "https://data.cityofnewyork.us/City-Government/NYC-Permitted-Event-Information/tvpp-9vvx" }),
  },

  "outings@1": {
    domain: "community",
    sources: ["nyc-permits", "nyc-parks-events", "nys-markets"],
    needs: ["borough"],
    applies: (ev) => ev.type === "community_opportunity",
    match(ev, w) {
      const b = value(w, "borough");
      if (b === "unknown") return r("insufficient_information", [], "Add your borough to see things to do near you.", { missing: ["borough"] });
      const places = [b, ...[value(w, "travel")].flat()];
      const where = ev.geo.boroughs.find((x) => places.includes(x));
      if (!where) return NO(`It's not in ${boroughName(b)}.`);
      const text = `${ev.title} ${ev.facts.eventType ?? ""} ${(ev.facts.categories ?? []).join(" ")}`;
      const hits = interestHits(w, text);
      const kids = /best for kids|kids|children|family/i.test(text) && [value(w, "ages")].flat().some((a) => KIDS.includes(a));
      const seniors = /seniors/i.test(text) && has(w, "ages", "65+");
      const outings = has(w, "plans", "outings");
      if (!hits.length && !kids && !seniors && !outings) return NO("It doesn't match the interests you chose.");
      const matched = [where === b ? "borough" : "travel", ...(hits.length ? ["interests"] : []), ...(kids || seniors ? ["ages"] : []), ...(outings ? ["plans"] : [])];
      const why = [hits.length && `you like ${labelOf("interests", hits).toLowerCase()}`, kids && "it's listed as good for kids", seniors && "it's for seniors", !hits.length && outings && "you're looking for things to do"].filter(Boolean).join(", and ");
      // "Possible" on purpose: a listing is never proof of a place, a price or eligibility.
      return r("possible_match", matched, `It's in ${boroughName(where)}${why ? `, and ${why}` : ""}.`);
    },
    destination: () => "discover",
    fact: (ev) =>
      ev.sid === "nys-markets"
        ? `${ev.title}, ${ev.facts.place}: ${ev.facts.hours || "hours not listed"}${ev.facts.season ? `, ${ev.facts.season}` : ""} (NYS Agriculture and Markets).`
        : `“${ev.title}” at ${ev.facts.place ?? ev.facts.location}, ${when(ev)} (${ev.sid === "nyc-parks-events" ? "NYC Parks" : "NYC permit"}).`,
    interpretation: (ev) => ({
      text: ev.sid === "nys-markets" ? (ev.facts.snap ? "The market lists that it takes SNAP/EBT." : "A market near you, if it suits your week.") : ev.facts.registration ? "It may need registration, and places may be limited." : "Check the listing for cost and details.",
      uncertainty: ev.dateKind === "ambiguous" ? "The season is given in words, so exact dates aren't confirmed." : "Listings can change or be canceled.",
    }),
    next: (ev) => ({ text: ev.facts.registration ? "Check the registration page before you go." : "Check the listing before you go.", url: ev.facts.registration ?? ev.url }),
  },

  "rates@1": {
    domain: "costs",
    sources: ["psc-rates"],
    needs: ["electric", "gas"],
    match(ev, w) {
      const field = ev.facts.service === "gas" ? "gas" : "electric";
      const mine = value(w, field);
      if (mine === "unknown") return r("insufficient_information", [], `Add your ${field === "gas" ? "gas" : "electricity"} company to see if this is yours.`, { missing: [field] });
      if (mine === "none" || mine === "included") return NO(mine === "included" ? `Your ${field === "gas" ? "gas" : "electricity"} is included in rent.` : "You don't have this service.");
      if (mine !== ev.facts.provider) return NO(`It's a ${PROVIDERS[ev.facts.provider].name} change, not your company.`);
      // Company matches, but the change is company-wide and the plan is unknown:
      // never more than "possible", never a bill amount.
      return r("possible_match", [field], `${PROVIDERS[ev.facts.provider].name} is your ${field === "gas" ? "gas" : "electricity"} company.`, { missing: ["plan (not in the data)"] });
    },
    show: (ev, now) => ms(ev.start) > now - 365 * DAY,
    destination: (ev, m, now) => (m.applicability !== "possible_match" ? "fyi" : isFuture(ev, now) ? "plan" : now - ms(ev.start) < 60 * DAY ? "watch" : "fyi"),
    fact: (ev, now) => `The Public Service Commission approved a ${ev.facts.changePercent != null ? `${ev.facts.changePercent.replace(/^-/, "")}% ${Number(ev.facts.changePercent) < 0 ? "decrease" : "increase"}` : "change"} in ${PROVIDERS[ev.facts.provider].name} ${ev.facts.service} delivery revenue, ${isFuture(ev, now) ? "taking effect" : "in effect since"} ${dayLabel(ev.start)} (${ev.facts.case}).`,
    interpretation: () => ({ text: "Delivery is one part of a bill, and the percentage is for the company as a whole, so your own bill may change by more or less.", uncertainty: "We don't know your plan, so we can't say what your bill will do." }),
    next: (ev) => ({ text: "Compare the delivery charges on your next bills with earlier ones.", url: ev.url }),
  },

  "prices@1": {
    domain: "costs",
    sources: ["bls-nyc-gas", "bls-nyc-cpi", "eia-us-gas"],
    needs: ["plans"],
    match(ev, w) {
      const city = value(w, "city");
      const st = value(w, "state");
      const country = value(w, "country");
      if (country !== "unknown" && country !== "US") return NO("It's a US figure.");
      if (ev.sid === "eia-us-gas" && city === "nyc") return NO("Your edition uses the New York-area price.");
      if (ev.sid !== "eia-us-gas" && city !== "nyc" && (st !== "unknown" ? !METRO_STATES.includes(st) : city === "other")) return NO("It's a New York-area average.");
      const want = ev.sid === "bls-nyc-cpi" ? "budget" : "drive";
      if (has(w, "plans", want)) return r("possible_match", ["plans"], want === "drive" ? "You said you drive regularly." : "You said you're watching the household budget.");
      return r("insufficient_information", [], "Context for everyone in the New York area.", { missing: ["plans"] });
    },
    destination: () => "fyi",
    fact: (ev) =>
      ev.sid === "eia-us-gas"
        ? `Regular gasoline averaged $${ev.facts.value} a gallon across the US in the week of ${dayLabel(ev.facts.date)}${ev.facts.prevValue ? `, against $${ev.facts.prevValue} the week before` : ""} (EIA).`
        : ev.facts.kind === "price"
        ? `Regular gasoline averaged $${ev.facts.value} a gallon in the New York area in ${monthOf(ev.facts.date)}${ev.facts.prevValue ? `, against $${ev.facts.prevValue} the month before` : ""} (BLS).`
        : `New York-area consumer prices were ${ev.facts.yoyPct != null ? `${ev.facts.yoyPct.replace(/^-/, "")}% ${Number(ev.facts.yoyPct) < 0 ? "lower" : "higher"} than a year before` : "measured"} in ${monthOf(ev.facts.date)} (BLS).`,
    interpretation: (ev) => ({ text: ev.sid === "eia-us-gas" ? "This is a national average; prices in your state may be well above or below it." : ev.facts.kind === "price" ? "This is an area average; your station's price will differ." : "Prices for what your household buys may have moved more or less than this average.", uncertainty: "Area averages, not your own costs." }),
    next: (ev) => ({ text: "See the official series.", url: ev.url }),
  },

  // NWS forecast periods that name snow, ice, storms, heat, hard cold or strong
  // wind in the next three days, for the reader's zone.
  "forecast@1": {
    domain: "services",
    sources: ["nws-nyc-forecast"],
    needs: ["borough"],
    match(ev, w) {
      const b = value(w, "borough");
      if (b === "unknown") return r("insufficient_information", [], "Add your borough to see the forecast where you live.", { missing: ["borough"] });
      const mine = value(w, "zone") !== "unknown" ? [value(w, "zone")] : BOROUGHS[b].zones;
      if (!(ev.geo.zones ?? []).some((z) => mine.includes(z))) return NO(`It's the forecast for ${ZONE_NAMES[ev.geo.zones?.[0]] ?? "another area"}.`);
      return r("confirmed_match", value(w, "zone") !== "unknown" ? ["borough", "zone"] : ["borough"], `It's the forecast for ${ZONE_NAMES[ev.geo.zones[0]]}, where you live.`);
    },
    destination: (ev, m) => (m.applicability === "confirmed_match" ? "plan" : "fyi"),
    fact: (ev) => `NWS forecast for ${ZONE_NAMES[ev.geo.zones?.[0]] ?? "your area"}, ${ev.facts.period}: ${ev.facts.forecast}`,
    interpretation: (ev) => ({ text: `Worth planning around: ${ev.facts.notable.join(", ")}.`, uncertainty: "Forecasts a few days out often change; check again the day before." }),
    next: (ev) => ({ text: "Check the latest forecast before you plan the day.", url: ev.url }),
  },

  // UK: Food Standards Agency alerts, by nation; allergy alerts match the
  // reader's listed allergies only.
  "food-uk@1": {
    domain: "things",
    country: "GB",
    sources: ["fsa-alerts"],
    needs: ["allergens"],
    match(ev, w) {
      const nation = value(w, "nation");
      if (nation !== "unknown" && ev.geo.nations?.length && !ev.geo.nations.includes(nation)) return NO(`It isn't listed for ${UK_NATIONS[nation]}.`);
      const where = nation !== "unknown" ? ["nation"] : [];
      const mine = [value(w, "allergens")].flat().filter((a) => ALLERGENS[a]);
      const hit = (ev.facts.allergens ?? []).filter((a) => mine.includes(a));
      if (hit.length) return r("possible_match", ["allergens", ...where], `It's about ${labelOf("allergens", hit).toLowerCase()}, an allergy you listed.`, { hit });
      if (ev.facts.kind === "AA") return value(w, "allergens") === "unknown" ? r("insufficient_information", [], "Add any food allergies in your household to see allergy alerts.", { missing: ["allergens"] }) : NO("It's about an allergy you didn't list.");
      return r("possible_match", ["country", ...where], "It's a UK food recall that applies to everyone, not just people with allergies.");
    },
    destination: (ev, m) => (m.matched.includes("allergens") ? "act" : "watch"),
    fact: (ev) => `${ev.title} (Food Standards Agency, ${dayLabel(ev.start)}).`,
    interpretation: () => ({ text: "Only the products, pack sizes and dates in the notice are affected.", uncertainty: "Check the exact product details in the alert." }),
    next: (ev) => ({ text: "Check the alert's product details against what you have.", url: ev.url }),
  },

  // England: Environment Agency flood warnings. We know the country (and
  // nation), not the town, so this is "may apply", with the counties listed.
  "floods-uk@1": {
    domain: "services",
    country: "GB",
    sources: ["ea-floods"],
    needs: ["nation"],
    match(ev, w) {
      const nation = value(w, "nation");
      if (nation !== "unknown" && nation !== "GB-ENG") return NO("Environment Agency warnings are for England.");
      return r("possible_match", nation === "GB-ENG" ? ["nation"] : ["country"], `It's in ${ev.facts.county || "England"}. Check whether that's near you.`, nation === "unknown" ? { missing: ["nation"] } : {});
    },
    destination: (ev) => (ev.facts.level === 1 ? "act" : "watch"),
    fact: (ev) => `The Environment Agency issued a ${ev.facts.severity.toLowerCase()} for ${ev.facts.area} (${ev.facts.county}).`,
    interpretation: (ev) => ({ text: ev.facts.level === 1 ? "A severe flood warning means danger to life in that area." : "A flood warning means flooding is expected in that area.", uncertainty: "We don't know your town; the warning area map is the authority." }),
    next: (ev) => ({ text: "Open the warning area map and follow its advice if you're inside it.", url: ev.url }),
  },

  // Canada: Health Canada and CFIA recalls. Food by allergen or class, products by kind.
  "recalls-ca@1": {
    domain: "things",
    country: "CA",
    sources: ["hc-recalls"],
    needs: ["allergens", "products"],
    match(ev, w) {
      if (ev.facts.food) {
        const mine = [value(w, "allergens")].flat().filter((a) => ALLERGENS[a]);
        const hit = (ev.facts.allergens ?? []).filter((a) => mine.includes(a));
        if (hit.length) return r("possible_match", ["allergens"], `It's about ${labelOf("allergens", hit).toLowerCase()}, an allergy you listed.`, { hit });
        if ((ev.facts.allergens ?? []).length) return value(w, "allergens") === "unknown" ? r("insufficient_information", [], "Add any food allergies in your household to see allergen recalls.", { missing: ["allergens"] }) : NO("It's about an allergy you didn't list.");
        if (/Class 1/i.test(ev.facts.recallClass)) return r("possible_match", ["country"], "A Class 1 food recall (the most serious) in Canada.");
        return NO("Not a serious-class food recall or an allergy you listed.");
      }
      const mine = [value(w, "products")].flat().filter((p) => p !== "unknown");
      if (!mine.length) return r("insufficient_information", [], "Add the kinds of products in your home to see recalls worth checking.", { missing: ["products"] });
      const hit = (ev.facts.kinds ?? []).filter((k) => mine.includes(k));
      return hit.length ? r("possible_match", ["products"], `You listed ${labelOf("products", hit).toLowerCase()}.`) : NO("Not a kind of product you listed.");
    },
    destination: (ev, m) => (m.matched.includes("allergens") ? "act" : "watch"),
    fact: (ev) => `${ev.title} (Health Canada, ${dayLabel(ev.start)}${ev.facts.recallClass ? `, ${ev.facts.recallClass}` : ""}).`,
    interpretation: () => ({ text: "Only the brands, sizes and codes in the notice are recalled.", uncertainty: "Check your product against the notice before assuming anything." }),
    next: (ev) => ({ text: "Check your product against the recall notice.", url: ev.url }),
  },

  // Canada: ECCC warnings and watches in the reader's province.
  "weather-ca@1": {
    domain: "services",
    country: "CA",
    sources: ["eccc-alerts"],
    needs: ["province"],
    match(ev, w) {
      const pv = value(w, "province");
      if (pv === "unknown") return r("insufficient_information", [], "Add your province or territory to see weather warnings.", { missing: ["province"] });
      if (!(ev.geo.provinces ?? []).includes(pv)) return NO(`It's not in ${CA_PROVINCES[pv]}.`);
      return r("possible_match", ["province"], `It's for parts of ${CA_PROVINCES[pv]}. Check whether your area is listed.`);
    },
    destination: (ev, m) => (m.applicability === "possible_match" ? "watch" : "fyi"),
    fact: (ev) => `Environment Canada issued a ${ev.facts.event} for ${ev.facts.areas}${ev.facts.areaCount > 12 ? " and more areas" : ""}${ev.end ? `, until ${whenLocal(ev.end)}` : ""}.`,
    interpretation: () => ({ text: "It covers only the regions listed, which may or may not include yours.", uncertainty: "We know your province, not your town; the warning is the authority." }),
    next: (ev) => ({ text: "Open Environment Canada's warnings and check your region.", url: ev.url }),
  },

  // AirNow: New York City's forecast and reading in full; elsewhere, days at
  // "Unhealthy for Sensitive Groups" or worse anywhere in the reader's state.
  "air@1": {
    domain: "services",
    sources: ["airnow-aq"],
    needs: ["zip"],
    applies: (ev) => ev.facts.level >= 2,
    show: (ev, now) => ms(ev.start) >= now - 1.5 * DAY,
    match(ev, w) {
      const city = value(w, "city");
      const st = value(w, "state");
      const sensitive = [value(w, "ages")].flat().some((a) => ["0-4", "5-12", "65+"].includes(a));
      const who = sensitive ? ["ages"] : [];
      if (ev.geo.scope === "metro") {
        if (city === "nyc") return r("confirmed_match", ["borough", ...who].filter((f) => value(w, f) !== "unknown"), `It's for the New York City area, where you live${sensitive ? ", and your household includes children or someone 65 or older" : ""}.`);
        if (city === "unknown" && st === "unknown") return r("insufficient_information", [], "Add your ZIP code or state to see air quality where you live.", { missing: ["zip"] });
        return NO("It's for New York City.");
      }
      if (city === "nyc") return NO("Your edition uses the New York City forecast.");
      if (st === "unknown") return r("insufficient_information", [], "Add your ZIP code or state to see air quality where you live.", { missing: ["zip"] });
      if (!(ev.geo.states ?? []).includes(st)) return NO(`It's not in ${STATES[st]}.`);
      return r("possible_match", [value(w, "zip") !== "unknown" ? "zip" : "state", ...who], `It's for the ${ev.facts.area} area of ${STATES[st]}; check whether that's where you are.`);
    },
    destination(ev, m) {
      if (m.applicability === "confirmed_match" && (ev.facts.level >= 3 || m.matched.includes("ages"))) return "act";
      return m.applicability === "confirmed_match" ? "plan" : "watch";
    },
    fact: (ev) => `AirNow ${ev.facts.kind === "forecast" ? "forecasts" : "measured"} ${ev.facts.category.toLowerCase()} air for ${ev.facts.area} on ${dayLabel(ev.start)}${ev.facts.aqi ? ` (AQI ${ev.facts.aqi}, mostly ${ev.facts.pollutant})` : ` (mostly ${ev.facts.pollutant})`}${ev.facts.actionDay ? "; it's an air quality action day" : ""}.`,
    interpretation: (ev) => ({
      text: ev.facts.level >= 3 ? "Everyone may feel effects; children, older adults and people with heart or lung conditions more so." : "Children, older adults and people with heart or lung conditions may feel effects outdoors; most others won't.",
      uncertainty: ev.facts.kind === "forecast" ? "A forecast for a whole area; air varies by street and hour." : "Preliminary readings that may later be revised.",
    }),
    next: () => ({ text: "Check the hourly reading before long time outdoors, and follow the AirNow advice for your group.", url: "https://www.airnow.gov/" }),
  },

  // FDA food recalls. By state from the recall's own distribution text; an
  // allergen match is about the allergy, never "your food is recalled".
  "food@1": {
    domain: "things",
    sources: ["fda-food"],
    needs: ["allergens"],
    applies: (ev) => ev.status !== "ended",
    match(ev, w) {
      const country = value(w, "country");
      if (country !== "unknown" && country !== "US") return NO("It's a US recall.");
      const st = value(w, "state");
      const here = ev.geo.nationwide || (st !== "unknown" && (ev.geo.states ?? []).includes(st));
      if (st !== "unknown" && !here) return NO(`It wasn't distributed in ${STATES[st]}.`);
      const where = ev.geo.nationwide ? "It was distributed nationwide" : st !== "unknown" ? `It was distributed in ${STATES[st]}` : "We don't know your state yet";
      const mine = [value(w, "allergens")].flat().filter((a) => ALLERGENS[a]);
      const hit = (ev.facts.allergens ?? []).filter((a) => mine.includes(a));
      const placeField = st !== "unknown" ? [value(w, "zip") !== "unknown" ? "zip" : "state"] : [];
      if (hit.length) return r("possible_match", ["allergens", ...placeField], `${where}, and it's about ${labelOf("allergens", hit).toLowerCase()}, an allergy you listed.`, { missing: st === "unknown" ? ["zip"] : [], hit });
      const babies = ev.facts.baby && has(w, "ages", "0-4");
      if (babies) return r("possible_match", ["ages", ...placeField], `${where}, and it's a baby or toddler food; your household includes a child under 5.`, st === "unknown" ? { missing: ["zip"] } : {});
      if (/Class I$/.test(ev.facts.classification) && here && st !== "unknown") return r("possible_match", placeField, `${where}. The FDA rates it Class I, its most serious level.`);
      if (value(w, "allergens") === "unknown" && (ev.facts.allergens ?? []).length) return r("insufficient_information", [], "Add any food allergies in your household to see recalls for undeclared allergens.", { missing: ["allergens"] });
      return NO("It doesn't match your household's allergies or ages, and it isn't the FDA's most serious class.");
    },
    destination: (ev, m) => (m.matched.includes("allergens") && /Class I$/.test(ev.facts.classification) ? "act" : "watch"),
    fact: (ev) => `${ev.title} (FDA ${ev.facts.classification}, reported ${dayLabel(ev.start)}). Reason: ${ev.facts.reason}`,
    interpretation: () => ({ text: "Only the products, sizes and codes listed are recalled; the same food from other brands or lots is not.", uncertainty: "FDA reports can come weeks after a recall begins; the firm's notice has the exact codes." }),
    next: () => ({ text: "Check your kitchen for the brand and lot codes in the recall notice.", url: "https://www.fda.gov/safety/recalls-market-withdrawals-safety-alerts" }),
  },

  // BLS average prices for everyday groceries, US city average. Never a store
  // price: there is no free, licensed source of store-level prices.
  "groceries@1": {
    domain: "costs",
    sources: ["bls-us-groceries"],
    needs: ["plans"],
    match(ev, w) {
      const country = value(w, "country");
      if (country !== "unknown" && country !== "US") return NO("It's a US figure.");
      if (has(w, "plans", "budget")) return r("possible_match", ["plans"], "You said you're watching the household budget.");
      return r("insufficient_information", [], "Context for every US household.", { missing: ["plans"] });
    },
    destination: (ev, m) => (m.applicability === "possible_match" && Math.abs(Number(ev.facts.yoyPct ?? 0)) >= 10 ? "watch" : "fyi"),
    fact: (ev) => `${ev.title}: $${ev.facts.value} on average in US cities in ${monthOf(ev.facts.date)}${ev.facts.yoyPct != null ? `, ${ev.facts.yoyPct.replace(/^-/, "")}% ${Number(ev.facts.yoyPct) < 0 ? "lower" : "higher"} than a year before` : ""} (BLS).`,
    interpretation: () => ({ text: "This is a national average across city stores; what you pay depends on your store, brand and area.", uncertainty: "A US average, not your own grocery bill." }),
    next: (ev) => ({ text: "See the official series.", url: ev.url }),
  },

  "recalls@1": {
    domain: "things",
    sources: ["cpsc-recalls"],
    needs: ["products"],
    match(ev, w) {
      const mine = [value(w, "products")].flat().filter((p) => p !== "unknown");
      if (!mine.length) return r("insufficient_information", [], "Add the kinds of products in your home to see recalls worth checking.", { missing: ["products"] });
      const hit = (ev.facts.kinds ?? []).filter((k) => mine.includes(k));
      if (!hit.length) return NO("Not a kind of product you listed.");
      // Kind matched; brand, model and dates are unknown. "Check your model", never "recalled".
      return r("possible_match", ["products"], `You listed ${labelOf("products", hit).toLowerCase()}.`, { missing: ["brand, model and purchase date"] });
    },
    destination: () => "watch",
    fact: (ev) => `${ev.title} (CPSC, ${dayLabel(ev.start)}).${ev.facts.hazard ? ` Hazard: ${ev.facts.hazard}` : ""}`,
    interpretation: () => ({ text: "Only some brands and models are recalled. We can't tell from a product kind whether yours is one of them.", uncertainty: "Check your model before assuming anything." }),
    next: (ev) => ({ text: "Check your model against the recall notice.", url: ev.url }),
  },
};
// States in the New York–Newark–Jersey City metro area the BLS figures cover.
const METRO_STATES = ["NY", "NJ", "CT", "PA"];
const monthOf = (iso) => new Date(`${iso}T12:00:00Z`).toLocaleString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });

export const rulesFor = (sid) => Object.entries(RULES).filter(([id, rule]) => rule.sources.includes(sid) && FLAGS.domains[rule.domain] !== false && !FLAGS.rulesOff.includes(id));

// ------------------------------------------------------------------ evaluate

// Ranking only after the evidence gate. A prioritisation score, not a probability:
// profile match 35%, place/service specificity 25%, timing 20%, the reader's own priority 20%.
const SPECIFIC = { route: 1, district: 1, zone: 0.8, provider: 0.7, borough: 0.5, state: 0.4, metro: 0.2, national: 0.3 };
export function score(ins, ev, now) {
  const profile = ins.applicability === "confirmed_match" ? 1 : ins.applicability === "possible_match" ? 0.5 : 0;
  const spec = ev.geo.scope === "district" && !ins.matched.includes("cd") ? 0.5 : SPECIFIC[ev.geo.scope] ?? 0.2;
  const t = isOngoing(ev, now) ? 1 : startsWithin(ev, now, 2) ? 0.9 : startsWithin(ev, now, 7) ? 0.6 : isFuture(ev, now) ? 0.3 : 0.2;
  const prio = ins.matched.some((f) => ["interests", "plans", "products", "lines", "buses", "rail", "allergens", "ages"].includes(f)) ? 1 : 0;
  return Math.round((0.35 * profile + 0.25 * spec + 0.2 * t + 0.2 * prio) * 100) / 100;
}

export function insightFor(ruleId, ev, w, now, src) {
  const rule = RULES[ruleId];
  if (rule.applies && !rule.applies(ev)) return null;
  if (rule.show && !rule.show(ev, now)) return null;
  const m = rule.match(ev, w);
  const quality = src && !usable(sourceStatus(src, now)) ? "limited" : ["metro", "national"].includes(ev.geo.scope) || ev.dateKind === "ambiguous" ? "limited" : "supported";
  const ins = {
    id: `${ruleId}|${ev.key}|v${ev.v}`,
    rule: ruleId,
    domain: rule.domain,
    eventKey: ev.key,
    eventVersion: ev.v,
    vid: ev.vid,
    sid: ev.sid,
    profileVersion: w?.version ?? 0,
    applicability: m.applicability,
    matched: m.matched,
    missing: m.missing ?? [],
    destination: rule.destination(ev, m, now),
    fact: { text: rule.fact(ev, now), url: ev.url, source: src?.publisher ?? ev.sid, published: ev.published ?? null, evidence: [ev.vid] },
    match: { text: m.reason, fields: m.matched },
    interpretation: rule.interpretation(ev, m),
    next: rule.next(ev, m, now),
    window: { start: ev.start, end: ev.end, dateKind: ev.dateKind },
    evidenceQuality: quality,
    state: ev.state,
    changes: ev.changes ?? [],
    superseded: ev.v > 1 ? `${ruleId}|${ev.key}|v${ev.v - 1}` : null,
    expires: ev.end ?? null,
  };
  ins.score = score(ins, ev, now);
  return ins;
}

// Evaluate every event against the watch list. Returns all insights (for the
// timeline), the top five for the briefing (at most two per domain), what's
// new since the last visit, and the questions that would sharpen things.
export function evaluate({ data, watch = emptyWatch(), now = Date.now(), seen = null, hidden = {} } = {}) {
  const cov = coverage(data, watch, now);
  if (!FLAGS.enabled || cov.edition.kind === "unsupported") return { coverage: cov, insights: [], top: [], general: [], since: [], questions: [] };
  const srcById = Object.fromEntries((data?.sources ?? []).map((s) => [s.id, s]));
  const all = [];
  for (const [sid, events] of Object.entries(data?.events ?? {})) {
    if (FLAGS.sourcesOff.includes(sid)) continue;
    // A country edition runs only that country's rules; US editions never run them.
    const country = cov.edition.kind === "country" ? cov.edition.country : "US";
    for (const ev of events) for (const [ruleId] of rulesFor(sid).filter(([, rule]) => (rule.country ?? "US") === country)) {
      const ins = insightFor(ruleId, ev, watch, now, srcById[sid]);
      if (ins) all.push(ins);
    }
  }
  const relevant = all.filter((i) => ["confirmed_match", "possible_match"].includes(i.applicability) && !hidden[i.eventKey]);
  // Act items lead (a verified check that is due); then the score.
  relevant.sort((a, b) => (b.destination === "act") - (a.destination === "act") || b.score - a.score || String(a.window.start ?? "9").localeCompare(String(b.window.start ?? "9")));
  const top = [];
  const perDomain = {};
  for (const i of relevant) {
    if (top.length >= 5) break;
    if (i.state === "revalidate") continue;
    if ((perDomain[i.domain] ?? 0) >= 2) continue;
    perDomain[i.domain] = (perDomain[i.domain] ?? 0) + 1;
    top.push(i);
  }
  // General edition: the city-wide picture when there's no watch list yet.
  const general = cov.edition.kind === "general" ? generalPicks(data, now, srcById) : [];
  const since = seen ? relevant.filter((i) => (seen[i.eventKey] ?? 0) < i.eventVersion) : [];
  const missing = {};
  for (const i of all) for (const f of i.missing) if (FIELDS[f]) missing[f] = (missing[f] ?? 0) + 1;
  const questions = Object.entries(missing).sort((a, b) => b[1] - a[1]).map(([f]) => f).filter((f) => value(watch, f) === "unknown" && (!FIELDS[f].when || FIELDS[f].when(watch))).slice(0, 3);
  return { coverage: cov, insights: relevant, all, top, general, since, questions };
}

// No household details: the alerts covering the whole city, the newest rate
// cases and the area prices, labeled as a general edition.
function generalPicks(data, now, srcById) {
  const out = [];
  const nobody = emptyWatch();
  const cityWide = setField(nobody, "city", "nyc", { now });
  for (const sid of ["nws-nyc", "nws-nyc-forecast", "airnow-aq", "psc-rates", "bls-nyc-cpi", "bls-nyc-gas"]) {
    for (const ev of data?.events?.[sid] ?? []) {
      for (const [ruleId, rule] of rulesFor(sid)) {
        if (rule.show && !rule.show(ev, now)) continue;
        const ins = insightFor(ruleId, ev, cityWide, now, srcById[sid]);
        if (!ins) continue;
        out.push({ ...ins, applicability: "insufficient_information", destination: "fyi", match: { text: "General New York City edition: add your places and services to see what applies to you.", fields: [] } });
      }
    }
  }
  return out.slice(0, 5);
}

// ------------------------------------------------------------------ narrative
// Templates only (no AI in R1). Every sentence carries claims: a fact claim
// points at an event version id, a household claim at a watch-list field.
// verifyNarrative rejects any sentence whose evidence id isn't in the data or
// whose numbers aren't in that evidence, so a generator could be plugged in
// later and its output checked the same way.

export function narrative(result, { now = Date.now() } = {}) {
  const { top, coverage: cov } = result;
  const paras = [];
  if (cov.edition.kind === "unsupported") return { paragraphs: [{ text: `We don't have official sources for ${COUNTRIES[cov.edition.country] ?? "where you live"} yet, so we won't show a pretend local edition. The feed covers New York City in full, the rest of the US at state level, and national editions for the UK and Canada.`, claims: [] }], steps: [], source: "template" };
  if (!top.length) {
    const text = cov.partial
      ? `Some sources couldn't be checked (${cov.problems.map((s) => s.name).join(", ")}), so we can't say nothing changed for you.`
      : cov.edition.kind === "country"
        ? `Nothing in today's official updates for ${COUNTRIES[cov.edition.country]} matches your watch list. Here we watch ${COUNTRY_EDITIONS[cov.edition.country]}.`
      : cov.edition.kind === "general"
        ? "This is the general New York City edition. Add your ZIP code, or your state or country, to see what applies to your household."
        : cov.edition.kind === "state" || cov.edition.kind === "national"
        ? `Nothing in today's official updates for ${cov.edition.kind === "state" ? STATES[cov.edition.state] : "the US"} matches your watch list. Outside New York City we watch severe weather alerts by state, US gas prices and product recalls.`
        : "Nothing in today's official updates matches your watch list. That's a real answer, not a gap: every source below was checked.";
    paras.push({ text, claims: [] });
  } else {
    const lead = top[0];
    paras.push({ text: `${DESTINATIONS[lead.destination].label} first: ${lead.fact.text}`, claims: [{ kind: "fact", vid: lead.vid }] });
    paras.push({ text: lead.match.text, claims: lead.match.fields.map((f) => ({ kind: "household", field: f })) });
    for (const i of top.slice(1, 4)) paras.push({ text: `${DESTINATIONS[i.destination].label}: ${i.fact.text}`, claims: [{ kind: "fact", vid: i.vid }] });
    if (cov.partial) paras.push({ text: `Partial coverage: ${cov.problems.map((s) => s.name).join(", ")} couldn't be checked, so this list may be missing something.`, claims: [] });
  }
  const steps = [];
  for (const i of top.filter((x) => ["act", "plan", "watch"].includes(x.destination))) {
    if (steps.length < 3 && !steps.some((s) => s.text === i.next.text)) steps.push({ text: i.next.text, url: i.next.url, vid: i.vid });
  }
  return trimWords({ paragraphs: paras, steps, source: "template" }, 200);
}

function trimWords(narr, max) {
  let words = 0;
  const paragraphs = [];
  for (const p of narr.paragraphs) {
    const n = p.text.split(/\s+/).length;
    if (paragraphs.length && words + n > max) break;
    paragraphs.push(p);
    words += n;
  }
  return { ...narr, paragraphs };
}

const numbersIn = (s) => (String(s).match(/-?\d+(?:[.,]\d+)*/g) ?? []).map((n) => n.replace(/,/g, ""));
export function verifyNarrative(narr, data, watch) {
  const events = new Map(Object.values(data?.events ?? {}).flat().map((e) => [e.vid, e]));
  const problems = [];
  for (const p of narr?.paragraphs ?? []) {
    const facts = (p.claims ?? []).filter((c) => c.kind === "fact");
    for (const c of p.claims ?? []) {
      if (c.kind === "fact" && !events.has(c.vid)) problems.push(`unknown evidence ${c.vid}`);
      if (c.kind === "household" && value(watch, c.field) === "unknown") problems.push(`household claim about ${c.field}, which the reader never gave`);
      if (!["fact", "household"].includes(c.kind)) problems.push(`unknown claim kind ${c.kind}`);
    }
    // Every number in a sentence must come from its evidence (or the date wording).
    const own = (p.claims ?? []).filter((c) => c.kind === "household").flatMap((c) => numbersIn(`${labelOf(c.field, value(watch, c.field), watch)} ${[value(watch, c.field)].flat().join(" ")}`));
    const allowed = new Set(own.concat(facts.flatMap((c) => numbersIn(JSON.stringify(events.get(c.vid) ?? {})).concat(numbersIn(when(events.get(c.vid) ?? {})), numbersIn(dayLabel((events.get(c.vid) ?? {}).start ?? "2000-01-01")), numbersIn(whenLocal((events.get(c.vid) ?? {}).end))))));
    for (const n of numbersIn(p.text)) if (!allowed.has(n) && !allowed.has(n.replace(/^-/, ""))) problems.push(`number ${n} has no evidence`);
  }
  return { ok: problems.length === 0, problems };
}

// Accept a candidate (from a template, or one day a model) only if it verifies.
// One repair: drop the sentences that fail. If too little survives, use the template.
export function acceptNarrative(candidate, { result, data, watch, now }) {
  const v = verifyNarrative(candidate, data, watch);
  if (v.ok) return { ...candidate, fallback: false };
  const kept = { ...candidate, paragraphs: (candidate.paragraphs ?? []).filter((p) => verifyNarrative({ paragraphs: [p] }, data, watch).ok) };
  if (kept.paragraphs.length && kept.paragraphs.length >= (candidate.paragraphs ?? []).length / 2) return { ...kept, fallback: false, repaired: true, rejected: v.problems };
  return { ...narrative(result, { now }), fallback: true, rejected: v.problems };
}

// ------------------------------------------------------------------ timeline

// Dated items, soonest first; one row per event, with moved and canceled shown.
export function timeline(result, { now = Date.now() } = {}) {
  const byEvent = new Map();
  for (const i of result.insights) if (!byEvent.has(i.eventKey) || byEvent.get(i.eventKey).score < i.score) byEvent.set(i.eventKey, i);
  return [...byEvent.values()]
    .filter((i) => {
      const { start, end, dateKind } = i.window;
      if (dateKind === "ambiguous" || !start) return false;
      if (end) return ms(end) > now; // still to come, or on now
      return ms(start) > now - (dateKind === "exact" ? 2 * DAY : DAY); // open-ended: only if recent
    })
    .map((i) => {
      const moved = i.changes.find((c) => c.field === "start");
      return {
        ...i,
        status: i.state === "withdrawn" ? "canceled" : i.state === "revalidate" ? "unconfirmed" : "confirmed",
        statusText: i.state === "withdrawn" ? "Canceled by the source" : i.state === "revalidate" ? "No longer listed by the source; not confirmed canceled" : i.window.dateKind === "date" ? "Date confirmed (no time given)" : "Confirmed",
        moved: moved ? { from: moved.before, to: moved.after } : null,
        exactTime: i.window.dateKind === "exact",
      };
    })
    .sort((a, b) => ms(a.window.start) - ms(b.window.start));
}

// Calendar export for dated items only. Times go out in UTC from the offset the
// source gave, so daylight-saving changes keep their meaning. Items without a
// confirmed date are left out rather than given a made-up time.
const icsTime = (iso) => new Date(iso).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
const icsEsc = (s) => String(s).replace(/[\\;,]/g, (c) => `\\${c}`).replace(/\n/g, "\\n");
export function toIcs(items, { now = Date.now() } = {}) {
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//JustVisualNews//Family Intelligence Feed//EN", "CALSCALE:GREGORIAN"];
  for (const i of items) {
    if (i.window.dateKind === "ambiguous" || !i.window.start || i.status === "canceled") continue;
    lines.push("BEGIN:VEVENT", `UID:${i.vid}@justvisualnews.vercel.app`, `DTSTAMP:${icsTime(new Date(now).toISOString())}`);
    if (i.window.dateKind === "date" || i.window.start.length === 10) {
      const d = i.window.start.slice(0, 10).replace(/-/g, "");
      lines.push(`DTSTART;VALUE=DATE:${d}`);
    } else {
      lines.push(`DTSTART:${icsTime(i.window.start)}`);
      if (i.window.end) lines.push(`DTEND:${icsTime(i.window.end)}`);
    }
    lines.push(`SUMMARY:${icsEsc(i.fact.text.slice(0, 120))}`, `URL:${i.fact.url}`, `DESCRIPTION:${icsEsc(`Source: ${i.fact.source}`)}`, "END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return lines.join("\r\n") + "\r\n";
}

// ------------------------------------------------------------------ actions

export const FEEDBACK_REASONS = {
  "wrong-location": "Wrong location",
  "wrong-service": "Wrong service",
  outdated: "Outdated",
  duplicate: "Duplicate",
  "not-relevant": "Not relevant",
  unsupported: "Doesn't follow from the facts",
  other: "Something else",
};
// Feedback carries only the rule and the reason: never the watch list, never the event.
export const feedbackBody = (ins, reason) => ({ area: "family", rule: ins.rule, reason: FEEDBACK_REASONS[reason] ? reason : "other" });

// Dismissing hides one event. It never changes the watch list: only the reader can.
export const dismiss = (hidden, ins, now = Date.now()) => ({ ...hidden, [ins.eventKey]: new Date(now).toISOString() });

// Seen = event versions shown. A new version (a material change) counts as new again.
export const markSeen = (seen, insights) => ({ ...(seen ?? {}), ...Object.fromEntries(insights.map((i) => [i.eventKey, i.eventVersion])) });

// Sharing shares the public fact and its source, never the household match.
export function publicShare(ins, origin = "https://justvisualnews.vercel.app") {
  return { title: "From the Family Intelligence Feed", text: ins.fact.text, url: ins.fact.url || `${origin}/life.html#family` };
}
