# For My Life: what the news means for your household (R1 + R2 + R3)

`/life.html`, linked from the home page card and from "🏠 What does this mean for me?" on briefing cards about fuel, energy, prices or rates.

## How it fits this site

The spec assumes a relational database, accounts and a job queue. This site is a static build with a few Vercel functions and Upstash Redis, so R1 is built local-first instead:

| Spec piece | Here |
|---|---|
| Profile, consent, export, delete | `localStorage` key `household` (plus `lifeSeen`, `lifeHidden`, `lifeActions`, `lifeWatch`). Never sent to the server. Optional six-digit PIN lock encrypts all of it (docs/private-vault.md). Profile tab has download (encrypted backup when locked) and delete. No accounts. The only thing that leaves the device is an encrypted shared household, if the reader turns it on (see R3). |
| Source registry, evidence | `SOURCES` in `scripts/household.mjs`; written to `public/data/household.json` on every build (every 30 min). Each figure has an evidence id `ev_<source>_<date>`. |
| Event clustering | Reuses the briefing's clustering (`scripts/briefing.mjs`): one event per story, however many outlets. News only flags a topic; numbers come from official data. |
| Rules, calculations | `public/life-lib.js`: versioned rules `fuel@1`, `energy@1`, `groceries@1`, `rates@1`; formulas `fuel@1`, `power@1`, `heat@1`, `grocery@1`, `savings@1` using exact scaled-integer decimals and ranges. |
| Narrative + verifier | Fixed templates (no AI, no paid service). `verifyNarrative()` rejects unknown sources and numbers the rules didn't print, and drops that paragraph. |
| Feedback | `POST /api/feedback {area: "life", domain, rule, reason}`, counted per day in Redis under `feedback:life:<date>`. No profile data. |
| Flags | `FLAGS = { r2: true, r3: true }` in `life-lib.js`. Turning `r2` off hides the work, housing, education and currency rules and news links. Turning `r3` off hides the Plan and History tabs, read-aloud and sharing. |

## Sources (free, keyless, public US government data via FRED)

EIA weekly gasoline and diesel, EIA WTI crude, BLS average electricity and piped-gas prices, BLS CPI and food-at-home index, the Fed's target rate, Freddie Mac's 30-year mortgage rate. Freshness windows are in the registry (`freshDays`); a stale figure is shown with its date and blocks new money estimates. A failed fetch keeps the last figure with its original retrieval time.

## R2: family and work

- `work@1`: BLS payroll jobs for the reader's field (11 industries plus all employers) and the unemployment rate. Industry-wide only; never a statement about the reader's own job (AT21). Work news is filtered to the reader's field.
- `housing@1`: BLS rent index (renters), Case-Shiller national home prices (owners, no home-value prediction), BLS household insurance index.
- `education@1`: the BLS "tuition, other school fees and childcare" index (FRED does not carry the separate college and day care series), shown when the household has children or college-age members. Education policy news is marked "not verified" and the next step says to check status and eligibility at studentaid.gov or the school (AT05).
- `currency@1`: Federal Reserve H.10 daily rates (INR, EUR, GBP, CAD, AUD, MXN, CNY) against a week earlier, with no advice to buy or sell. This shows for readers in any country.
- Followed topics: the Watchlist shows each watched topic's figures and related news, marked NEW since the last visit.
- Notifications: watched topic names (never the profile) go to `api/push.js` as `life`. The first run only sets a baseline. After that, readers get one digest per new set of figures, deduplicated by a Redis `SET NX` claim key, within quiet hours and the daily cap. The alert says only which topic updated.

## R3: plan, history, read-aloud, shared household

**No personal details, ever** (Venkat's rule): the site never asks for or stores names, birth dates, email, phone, address, account details, SSN or anything else that identifies a person. There are no free-text boxes. Dates are a fixed type plus a date; bills are a type, a month, an amount and optional usage.

| Piece | How |
|---|---|
| Plan tab: dates | `lifeDates` (`{id, kind, date}` only). Shows the reader's dates plus Fed decisions and the jobs report for the next 4 months, with a tip per type. Downloads as `.ics`. `life-plan.js` |
| Plan tab: bills | `lifeBills` (`{kind, month, amount, usage?}`; one per kind and month). Compares the latest bill with the one before, the per-unit cost when usage is given, and the official series over the same months. Never adds bills into a total. |
| History tab | `lifeHistory`: one line per topic per day the briefing was opened, kept 180 days, on this device only. Shows only days where something changed. |
| Read aloud | Browser speech (`speechSynthesis`), free. English reads the verified briefing text. Nine other languages (es, hi, te, ta, bn, fr, pt, de, zh) read fixed hand-written phrases from `life-voice.js`. If the device has no voice for the language, it says so instead of reading in the wrong voice. |
| Shared household | `life-share.js` + `api/household.js`. The browser encrypts the household (answers, dates, bills, saved steps, watched topics) with AES-GCM and a random key. The key exists only in the link's `#fragment`, which browsers don't send to servers, so Redis holds ciphertext we can't read under a random 22-character id (`hh:<id>`), with a hash of a random write token. Updates carry a version: on a clash the newer shared copy wins and the reader is told. Joining shows what the link holds before anything changes. "Stop sharing for everyone" deletes it at once; "Leave on this device" just stops syncing; copies expire 90 days after the last change. "Delete everything" also deletes the shared copy. AT15: without the token nobody can change or delete it. |

## Known coverage gaps

- US only. Other countries get a stated "not connected yet" message and no US numbers.
- National or city-average figures only: no local pump prices or provider tariffs, so fuel and energy are always "Evidence: limited" and money amounts are scenarios.
- No savings-rate series: the savings scenario uses the reader's own rate change.
- Gold: there is no free official gold price series (FRED dropped LBMA gold), so gold is a stated gap and never a value claim (AT22).
- Childcare and college tuition are only available as one combined index, not separately.
- Farming and "other" fields have no monthly jobs series, so they get the national picture.
- Read-aloud in other languages is a short fixed summary (topic, direction, whether it applies) with no numbers, because we don't machine-translate. Whether it speaks depends on the device having a voice for that language.
- Official dates are the 2026 Fed meetings and the usual first-Friday jobs report; 2027 Fed dates need adding when they're published (`FED_DECISIONS` in `life-plan.js`).

## Tests

`test/life-r3.test.mjs` covers the calendar, bills, history, read-aloud and sharing (including AT15). `test/life.test.mjs` covers the spec's AT01–AT09, AT11, AT13, AT14, AT19–AT23 with synthetic profiles and figures. CI's "Live household figures check" step fetches the real series.
