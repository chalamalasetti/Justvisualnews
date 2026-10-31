# For My Life: what the news means for your household (R1)

`/life.html`, linked from the home page card and from "🏠 What does this mean for me?" on briefing cards about fuel, energy, prices or rates.

## How it fits this site

The spec assumes a relational database, accounts and a job queue. This site is a static build with a few Vercel functions and Upstash Redis, so R1 is built local-first instead:

| Spec piece | Here |
|---|---|
| Profile, consent, export, delete | `localStorage` key `household` (plus `lifeSeen`, `lifeHidden`, `lifeActions`, `lifeWatch`). Never sent to the server. Profile tab has download and delete. No accounts, so no cross-household access is possible (AT15/AT16 don't arise). |
| Source registry, evidence | `SOURCES` in `scripts/household.mjs`; written to `public/data/household.json` on every build (every 30 min). Each figure has an evidence id `ev_<source>_<date>`. |
| Event clustering | Reuses the briefing's clustering (`scripts/briefing.mjs`): one event per story, however many outlets. News only flags a topic; numbers come from official data. |
| Rules, calculations | `public/life-lib.js`: versioned rules `fuel@1`, `energy@1`, `groceries@1`, `rates@1`; formulas `fuel@1`, `power@1`, `heat@1`, `grocery@1`, `savings@1` using exact scaled-integer decimals and ranges. |
| Narrative + verifier | Fixed templates (no AI, no paid service). `verifyNarrative()` rejects unknown sources and numbers the rules didn't print, and drops that paragraph. |
| Feedback | `POST /api/feedback {area: "life", domain, rule, reason}`, counted per day in Redis under `feedback:life:<date>`. No profile data. |
| Flags | `FLAGS = { r2: false, r3: false }` in `life-lib.js`. Work and ages are collected (minimal profile) but drive nothing until R2. |

## Sources (free, keyless, public US government data via FRED)

EIA weekly gasoline and diesel, EIA WTI crude, BLS average electricity and piped-gas prices, BLS CPI and food-at-home index, the Fed's target rate, Freddie Mac's 30-year mortgage rate. Freshness windows are in the registry (`freshDays`); a stale figure is shown with its date and blocks new money estimates. A failed fetch keeps the last figure with its original retrieval time.

## Known coverage gaps

- US only. Other countries get a stated "not connected yet" message and no US numbers.
- National or city-average figures only: no local pump prices or provider tariffs, so fuel and energy are always "Evidence: limited" and money amounts are scenarios.
- No savings-rate series: the savings scenario uses the reader's own rate change.
- R2 (education, work, housing, gold/currency, notifications) and R3 (shared households, history, multilingual) are not built.

## Tests

`test/life.test.mjs` covers the spec's AT01–AT04, AT06–AT09, AT11, AT13, AT14, AT19, AT20 and AT23 with synthetic profiles and figures. CI's "Live household figures check" step fetches the real series.
