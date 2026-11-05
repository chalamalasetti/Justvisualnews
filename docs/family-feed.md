# Family Intelligence Feed (New York City in full, the rest of the US by state, UK and Canada editions)

`/life.html#family`, the "🧭 Family feed" tab of For My Life. It watches official public sources, connects what changed to the household's own watch list, and explains what deserves attention.

Every update goes to one destination (**Act**, **Plan**, **Watch**, **Discover**, **FYI**) and every insight keeps four parts apart: **Published fact** (what the source says, linked and dated), **Household match** (which detail the reader gave makes it relevant), **Interpretation** (the plausible consequence and its uncertainty) and **Next step**.

## Pilot geography

New York City, the five boroughs. Places are canonical ids: borough (`MN BX BK QN SI`), community district (`BK06`), NWS forecast zone (`NYZ072`…, Queens has two). Anyone choosing "Somewhere else" gets a plain "not covered yet", never a pretend local edition. With no watch list, the page shows a labeled general New York City edition.

## ZIP code, state or country

The Our places card starts with a ZIP code. It is checked on the device against fixed tables in `family-lib.js` (`placeFromZip`): the first three digits give the state (USPS prefixes), and a New York City ZIP gives its borough. Nothing is looked up online and the ZIP never leaves the device. ZIPs that cross the city line (11001, 11040) ask whether the reader lives in the city. Military mail prefixes are not places. Places worked out this way are marked `provenance: "derived"` and the reader can change them.

No ZIP? The reader picks a state, or a country outside the US. Editions:

| Given | Edition | What it watches |
|---|---|---|
| A New York City ZIP or borough | personal | everything below |
| New York City, no borough; or nothing yet | general | citywide alerts, rate cases, area prices |
| A ZIP or state outside the city | state | NWS severe and extreme alerts for the state (`nws-us`, always "may apply": we know the state, not the county), AirNow days at "Unhealthy for Sensitive Groups" or worse in the state, FDA food recalls sold in the state, the US gas price (`eia-us-gas`), US grocery averages, recalls; New York, New Jersey, Connecticut and Pennsylvania also get the New York-area figures |
| The US, no state | national | US gas price, grocery averages, recalls |
| The UK (optionally which nation) | country | FSA allergy alerts and food recalls (by nation), England flood warnings (Environment Agency, "may apply", counties listed) |
| Canada (optionally which province) | country | Health Canada and CFIA recalls (allergen, Class 1 and product kind), Environment Canada warnings and watches by province |
| Another country | not covered yet | nothing: no sources yet |

A country edition runs only that country's rules (`rule.country`); US editions never run them, and a broken UK or Canadian source never marks a US edition as partial (`source.country`).

## How it maps to the spec

The spec assumes a database, accounts and a job queue. This site is a static build (every 30 minutes) with a few Vercel functions and Upstash Redis, so the feed is built local-first, like the rest of For My Life:

| Spec piece | Here |
|---|---|
| Source registry (admin) | `SOURCES` in `scripts/family.mjs`: publisher, kind, adapter, geography, cadence, poll and freshness windows, terms URL, permitted uses, attribution, retention, owner, status. Edits are reviewed pull requests; the git log is the audit trail. `status: "paused"` (or `FAMILY_PAUSE=id1,id2` in the build environment) stops fetching and keeps the evidence. |
| Admin preview | `node scripts/family.mjs --preview <source id>` fetches one source and prints its health and first records, writing nothing. |
| Adapters | `nws`, `nwsStates`, `nwsForecast`, `gtfsAlerts`, `airnow`, `openfda`, `permits`, `psc`, `fred`, `fredMany`, `parks`, `markets`, `cpsc`, `fsaAlerts`, `eaFloods`, `hcRecalls`, `ecccAlerts`: each builds its request and normalizes the response into typed records. Only named fields are copied, so contact names, phone numbers and anything injected never get in. |
| Safe fetch | `scripts/safe-fetch.mjs`: https only, host allowlist from the registry, DNS checked against private, loopback, link-local and metadata ranges, redirects followed by hand and re-checked, timeouts, size and content-type limits, bounded retries with backoff and jitter honouring Retry-After, no retries on 401/403/451 (the source goes to review). Conditional requests with the stored ETag / Last-Modified; a 304 is a successful check. |
| Evidence, versions, changes | `scripts/family-change.mjs`: a material hash over typed fields only (formatting noise never makes a version), content-derived version ids (idempotent), before/after values for changed fields, NWS lineage through `references`, revalidation instead of invented cancellations, and deletion only where the source's contract says so (GTFS-realtime full dataset, the NWS active list). A capped fetch never counts missing rows. |
| Durable state | The previous `data/family.json` from the live site is the state; it is written atomically. A Redis lease (`family:lease`, `SET NX EX 600`) stops overlapping builds from writing diverging versions. A source that fails or suddenly drops by more than 80% keeps its last good events and is marked degraded. |
| Household profile | `localStorage` `familyWatch`: six cards (places, people, things, services, plans, interests), choices from fixed lists only (plus a ZIP code and up to eight bus route codes, each checked against a fixed pattern), each with provenance, confirmation time and a reconfirm date. `familySeen`, `familyHidden`, `familySaved` hold visit, hidden and saved state. Export and delete are on the Watch list view. Nothing is sent to any server. |
| Matching and rules | `public/family-lib.js`: `weather@1`, `weather-state@1`, `forecast@1`, `air@1`, `transit@1` (subway, bus, LIRR, Metro-North), `streets@1`, `outings@1`, `rates@1`, `prices@1`, `groceries@1`, `recalls@1`, `food@1`; UK `food-uk@1`, `floods-uk@1`; Canada `recalls-ca@1`, `weather-ca@1`. Applicability is `confirmed_match`, `possible_match`, `insufficient_information` or `not_applicable`; evidence quality (`supported` / `limited`) is separate. Ranking is the spec's 35/25/20/20 score after the evidence gate, Act first, at most five insights and two per domain. |
| Narrative | Templates only (no AI in R1). Every sentence carries claims (an event version id or a watch-list field); `verifyNarrative` rejects unknown ids, household claims the reader never made and numbers not in the evidence; `acceptNarrative` repairs once, then falls back to the template. |
| Timeline | Dated items only, in New York time, with moved and canceled shown; dates given only in words (a market season) never become exact reminders. `.ics` export uses UTC from the source's offset, so DST boundaries keep their meaning. |
| Feedback | `POST /api/feedback {area: "family", rule, reason}` with the spec's reasons, counted per day under `feedback:family:<date>`. Hiding an update never changes the watch list. |
| Kill switches | `FLAGS` in `family-lib.js`: per domain, per rule, per source; `generated` and `notifications` stay off in R1. |

## Source catalog (all free, keyless, public)

| Source | Endpoint | Domain | Rights | Limits |
|---|---|---|---|---|
| NWS active alerts for the city's zones | `api.weather.gov/alerts/active?zone=NYZ072,…` | services | US government, public domain | Zone level; Queens split north/south |
| MTA subway and SIR alerts (GTFS-rt JSON) | `api-endpoint.mta.info/…/camsys%2Fsubway-alerts.json` | services | MTA developer terms, attribution | Lines only; bus not included yet |
| NYC permitted events and street closures | NYC Open Data `tvpp-9vvx` | services, community | NYC Open Data terms | Next 10 days; community district as on the permit |
| PSC approved delivery rate changes | data.ny.gov `ddrw-g9a6` | costs | data.ny.gov terms | Company-wide revenue change, not a plan or bill; PSEG LI not covered |
| BLS gasoline price, New York area | FRED `APUS12A74714` | costs | public, credit BLS and FRED | Monthly area average |
| BLS consumer prices, New York area | FRED `CUURA101SA0` | costs | public, credit BLS and FRED | Monthly area average |
| NYC Parks events, next 14 days | NYC Open Data `w3wp-dpdi` (+ borough boundaries `gthc-hcne`) | community | NYC Open Data terms | Borough from park id or coordinates |
| NYS farmers' markets | data.ny.gov `qq4h-8p86` | community | data.ny.gov terms | Seasons in words, never exact reminders |
| NWS severe and extreme alerts, all states | `api.weather.gov/alerts/active?severity=Extreme,Severe` | services | US government, public domain | State from the alert's zone and county codes; marine-only alerts dropped |
| EIA gasoline price, US | FRED `GASREGW` | costs | public, credit EIA and FRED | Weekly national average |
| CPSC recalls, last 60 days | `saferproducts.gov/RestWebServices/Recall` | things | US government, public domain | Matched by product kind only: "check your model" |
| NWS zone forecasts, six city zones | `api.weather.gov/zones/forecast/NYZ072/forecast` … | services | US government, public domain | Only periods in the next 3 days naming snow, ice, storms, heavy rain, heat, hard cold or strong wind |
| MTA bus alerts (GTFS-rt JSON) | `…/camsys%2Fbus-alerts.json` | services | MTA developer terms, attribution | By route code; the reader types codes like B62 or M15+, checked against a fixed pattern |
| LIRR and Metro-North alerts | `…/camsys%2Flirr-alerts.json`, `…/camsys%2Fmnr-alerts.json` | services | MTA developer terms, attribution | By branch or line, using the railroads' GTFS route ids |
| AirNow forecasts and readings | `files.airnowtech.org/airnow/today/reportingarea.dat` | services | US government (EPA), public domain; preliminary data | New York City Region in full; elsewhere only USG or worse, by state |
| FDA food recalls (openFDA enforcement), 60 days | `api.fda.gov/food/enforcement.json` | things | CC0; keyless limit 1,000 requests a day (we make about two) | States read from the distribution text; reports lag recalls by weeks |
| BLS average grocery prices, US | FRED `APU0000708111` (eggs), `APU0000709112` (milk), `APU0000702111` (bread), `APU0000706111` (chicken), `APU0000703112` (beef), `APU0000711211` (bananas) | costs | public, credit BLS and FRED | US city average, monthly; never a store price |
| UK Food Standards Agency alerts | `data.food.gov.uk/food-alerts/id` | things (UK) | Open Government Licence v3.0 | By nation; an update replaces its alert |
| Environment Agency flood warnings (England) | `environment.data.gov.uk/flood-monitoring/id/floods?min-severity=2` | services (UK) | Open Government Licence v3.0 | Warnings and severe warnings only; county, not town |
| Health Canada / CFIA recalls | `recalls-rappels.canada.ca/…/HCRSAMOpenData.json` (about 16 MB, conditional requests) | things (Canada) | Open Government Licence – Canada | Food and consumer products, last 45 days |
| Environment Canada warnings and watches | `api.weather.gc.ca/collections/weather-alerts/items` | services (Canada) | ECCC Data Servers End-use Licence | Grouped per alert and province, regions listed |

Checked and left out (November 2026 search by city, region and country): USDA FSIS meat and poultry recalls (the API answers automated requests with "Access Denied"), Notify NYC (its RSS feed is empty and the other URL errors), CDC Health Alert Network (the managed RSS feed has no items), Con Edison and PSEG Long Island outage maps (no published API or reuse terms), 511NY (needs a registered key), NYC DOT construction closures `i6b5-j7bu` (works, but thousands of rows by block with no community district: needs district placement first), EPA drinking water violations for the NYC system (works, but lags by months, so not an advisory feed), NYC DOE and NYS school closures (no feed), library programs (no feeds; see below), store-level grocery prices (no free licence). Earlier: the NYC Parks RSS feed and Brooklyn Public Library (automated-access challenges, not bypassed), NYPL (no feed), NYC 311 (needs a registered key), BLS New York-area electricity and gas price series (stop at December 2024), NYC DOE school calendars (no machine-readable feed), NHTSA vehicle recalls (per-vehicle lookups would send the reader's car to a third party).

## Runbook

- **A source shows "Not working" on Coverage.** Run `node scripts/family.mjs --preview <id>`. Network or 5xx errors clear themselves on the next build. `review` means access was refused or blocked: check the source's terms and URL before changing anything. A `drift` error means the record count collapsed; check the source's format, fix the adapter and its fixture.
- **Pause a source.** Set `status: "paused"` in the registry (or `FAMILY_PAUSE` in Vercel). Its evidence stays; Coverage shows it as paused.
- **Roll back.** Remove the `writeFamily` call from `scripts/aggregate.mjs` or set `FLAGS.enabled = false`; the rest of the site is untouched.
- **Live check.** CI runs `node scripts/family.mjs` against the real sources on every pull request (informational).

## Tests

`test/family.test.mjs` covers FI01–FI30 from the spec with the fixtures in `test/fixtures/family` (real formats; synthetic rows are marked FIXTURE). FI21/FI22 hold by design: there is no server-side household to leak or delete, and deleting clears everything on the device.
