# Private lock (six-digit PIN vault)

The household workspace on `life.html` (For My Life and its Family feed) can be
locked with a six-digit PIN. It is optional. Reading the news never needs it.
This implements the private vault part (sections 6 to 12, tests V01 to V25) of the
"Quality, Unified Household Experience, and Private Vault" specification of
2026-10-31. Content-quality, navigation and onboarding work from that spec is not
part of this release.

> Locks your private details in this browser. A six-digit PIN has limited
> protection against offline guessing. Anyone controlling this device or
> malicious code running on this site could compromise unlocked information.

## Files

| File | What it does |
|---|---|
| `public/private-storage.js` | `privateStorage`: plain localStorage without the lock, the vault when unlocked, `VaultLocked` otherwise. List of private keys. No imports, so public pages stay light. |
| `public/vault-crypto.js` | PIN rules, Argon2id, HKDF, AES-256-GCM wrap/unwrap and payload encryption, recovery keys. Pure. |
| `public/vault-core.js` | Lock controller and repository: set-up and migration, unlock, lock, recovery, change PIN, backups, erase, attempt delays, tab messages, stale-write merging. Memory backend for tests. |
| `public/vault-idb.js` | IndexedDB backend (`jvn-private` / `vault`): compare-and-set writes in single transactions. |
| `public/vault-ui.js` | Lock screen, set-up dialog, recovery key, settings, lifecycle (inactivity, tab hidden, page hide). |
| `public/life-gate.js` | Entry point of `life.html`: opens the vault first and only then loads `life.js` and `family-ui.js`. |
| `public/vendor/noble-hashes/` | Argon2id from @noble/hashes 2.0.1 (audited, MIT). |
| `test/vault.test.mjs` | Node tests (crypto, migration, integrity, tabs, delays, backups, sharing gate, CSP). |
| `scripts/vault-check.mjs` | Real-browser check in Chromium with IndexedDB, BroadcastChannel, the page CSP and a network log. |

## Storage inventory

Inside the encrypted payload when the lock is on (and plain localStorage when it is off):
`household`, `lifeSeen`, `lifeHidden`, `lifeActions`, `lifeWatch`, `lifeDates`,
`lifeBills`, `lifeHistory`, `lifeShare` (share link secrets), `lifeVoiceLang`,
`lifeIntroDone`, `familyWatch` (includes ZIP, borough, providers), `familySeen`,
`familyHidden`, `familySaved`.

Outside the lock, nothing personal:

| Where | Key | Holds |
|---|---|---|
| IndexedDB `jvn-private` | `header` | format, schema, random vault id, random installation id, times, `state`, header version, `recoveryConfirmed`, the PIN wrap (Argon2id parameters, salt, nonce, ciphertext) and the recovery wrap (salt, nonce, ciphertext) |
| IndexedDB `jvn-private` | `payload` | write number, schema, time, nonce, ciphertext |
| localStorage | `vault` | the vault id (tells every page a lock exists, so nothing falls back to plaintext) |
| localStorage | `vaultSchema` | storage schema barrier |
| localStorage | `vaultAttempts` | failed-try count and wait-until time |
| localStorage | `vaultTimeout` | auto-lock minutes (1, 5 or 15) |
| localStorage | `installId` | random browser-installation id, bookkeeping only |
| localStorage | `vaultOfferDismissed` | "Not now" on the set-up banner |

Shown to the person before set-up as staying outside the lock, because the public
news pages use them without a PIN: Following (`follows`), My places (`myPlaces`),
the Local page ZIP (`zip`), notification choices (`briefingPush`) and, when the
person turned on notifications, the For My Life topic names already on our push
server (like "fuel", never answers). Locking those too needs a site-wide unlock
and is a follow-up.

## Cryptography

- Data key: random 256-bit AES-GCM key, imported non-extractable. Raw bytes exist
  only while being wrapped, then are zeroed.
- Payload: AES-256-GCM, fresh random 96-bit nonce on every write, 128-bit tag.
  Authenticated data: `jvn-vault|<vault id>|payload|<format>|<schema>|<write number>`,
  so a changed byte, another vault's data, or an old version replayed under a
  new number all fail.
- PIN wrap: Argon2id (RFC 9106, v0x13) m = 19,456 KiB, t = 2, p = 1, 32-byte output,
  16-byte random salt. This is the OWASP minimum for Argon2id. The parameters are
  stored with the wrap, so they can be raised later. Implementation: @noble/hashes
  (audited, pure JS), checked against the RFC 9106 test vector in the tests.
- Recovery wrap: 160-bit random recovery key, shown once as 32 Crockford base32
  characters, through HKDF-SHA256 with its own salt. Never stored.
- Backups: the household encrypted under the data key (purpose `backup`) plus the
  recovery wrap. They open with the recovery key, never with the PIN alone.

### Benchmark

Argon2id with the settings above (pure JavaScript):

| Machine | Time per PIN guess |
|---|---|
| Linux server, Node 22, one core | about 0.67 s |
| Headless Chromium on the same machine | about 1 s per unlock (whole unlock) |

Not measured: low-end phones. Pure-JS Argon2 is 2 to 10 times slower than native
code, so expect a few seconds on an old phone; the UI says "Unlocking…" and keeps
responding (the async version yields). If real phones are too slow, the fallback
is to lower `t` to 1 with more memory (m = 47,104 KiB), the other OWASP setting.

### What the PIN can't do

A six-digit PIN has 1,000,000 values. With a copy of the IndexedDB files, an
attacker using native Argon2id code on many cores can try them all in hours to
days. The browser's wrong-PIN delays (30 s after 5, 5 min after 10, doubling to
an hour) only slow casual guessing on the page and are stored next to the vault,
so they can be bypassed. The vault is never wiped after wrong tries. Stronger
options (a passkey / platform authenticator, a long passphrase, or a server that
counts attempts) would each need their own design and are not offered.

## Threat model in short

Protects against: someone opening the page on a shared or borrowed browser,
casual snooping, the household being readable in browser storage dumps, backups
or devtools without the PIN, tampered or swapped data being shown as real.

Does not protect against: malware or extensions on the device, someone who has
the device and time for offline guessing, malicious code served from this site
(an XSS while unlocked could read everything and capture the PIN), screenshots,
or traces the browser keeps in memory after locking (JavaScript can't erase them;
locking reloads the page, which is the strongest step a page has).

Script isolation: `life.html` has its own Content-Security-Policy (vercel.json):
scripts only from this site plus the two inline scripts by hash, `connect-src
'self'`, no objects, no framing, `Referrer-Policy: no-referrer`. A test fails if
an inline script changes without updating the hash.

## Lifecycle

- Every load of `life.html` starts locked. The household code isn't loaded until
  the vault opens.
- Locks after 1, 5 (default) or 15 minutes without use (compared by clock time,
  so throttled background timers can't extend it), when the tab is hidden, on
  page hide or freeze, on "Lock now" (header and settings) and when another tab
  locks. Locking clears the private page, stops read-aloud and reloads.
- While the recovery key is on screen right after set-up, switching apps (to
  save it in a password manager) doesn't lock; inactivity still does, at 15 min.
- Tabs talk over BroadcastChannel `jvn-vault` with only `lock`, `deleted`,
  `saved` (a write number), `created` and `header`. Unlocking one tab doesn't
  unlock others.
- Writes: debounced 250 ms, then one compare-and-set transaction. If another tab
  wrote first, its changes to other keys are merged in and the write retried. A
  refused write (out of space) keeps the last good version and shows a banner.
  Nothing is ever written in plain while the lock is on.

## Migration (turning the lock on)

1. Read every private key from localStorage into memory.
2. Encrypt as write 1 with the header in `staging` state, in one transaction.
3. Read it back, decrypt and compare every key.
4. Set `vaultSchema` and the `vault` marker (the switch).
5. Remove the plain keys from localStorage and sessionStorage, then audit.
6. Mark the header `active`. Only then does the page say the details are locked.

Interrupted before step 4: the next load discards the staging copy; the plain
copy is still the real one and nothing claimed protection. Interrupted after
step 4: the next load finishes steps 5 and 6. Tabs still running the code from
before this release can't see the barrier, so any plain household key they write
afterwards is folded into the vault (if unlocked) or removed (if locked), with a
banner asking to reload other tabs. Future schema versions are blocked by
`vaultSchema`.

## Recovery, backups, erasing

- No account, email or IP based recovery. Forgot PIN: recovery key plus a new
  PIN, or erase and start again.
- Recovery key: shown once after set-up, confirmed by typing its last group.
  Settings can make a new one (needs the current PIN).
- Encrypted backup: Profile → Private lock → Encrypted backup. Restore it in any
  browser with its recovery key: on the lock screen, in settings, or when the
  vault went missing. Restoring previews counts after decryption, then adds what's
  missing (by record id) or replaces.
- Browser data cleared: the page says the locked household isn't there any more
  and offers backup restore or a fresh start.
- Erase: removes the IndexedDB vault, any plain leftovers, the marker and the
  delay counter in every open tab. It does not delete a shared copy on the server.

## Sharing

The existing share link (`#join=id.token.key`, PR #55) is one capability that can
read and change the shared copy; the server checks the edit token on every write
(test AT15). There is no server-enforced view-only role, so for locked households
new share links are paused rather than offering a permission switch that wouldn't
hold. Existing links keep working until "Stop sharing for everyone". Set-up asks
explicitly whether to keep or stop an existing link, and the settings and share
card say plainly that the PIN doesn't stop it.

## No IP identity

Nothing uses the IP address. Each browser profile gets its own random vault id
and installation id; neither unlocks anything. Two devices behind one IP share
nothing, and changing networks doesn't matter because the vault never uses the
network.

## Test results (2026-10-31)

- `npm test`: 278 tests pass, including 29 in `test/vault.test.mjs`.
- `node scripts/vault-check.mjs`: 33 of 33 checks pass in headless Chromium
  (Playwright 1.63), including the network log (no PIN, recovery key or household
  detail in any request, all requests same-origin) and zero CSP violations.

Browser matrix: only Chromium has been run. Safari (iOS and macOS) and Firefox
need a manual pass before calling them supported: IndexedDB in private windows,
BroadcastChannel (Safari 15.4+), `visibilitychange` on iOS app switching, and
Argon2id speed on older phones.

| Spec test | Where |
|---|---|
| V01, V02 | vault.test.mjs, vault-check.mjs |
| V03, V04, V05, V06, V07 | both |
| V08, V09 | vault-check.mjs (real storage and network log); V08 also in vault.test.mjs |
| V10, V11, V12, V13, V14 | vault.test.mjs |
| V15 | both |
| V16, V17 | vault.test.mjs (no network, separate ids), vault-check.mjs (two profiles) |
| V18 | vault.test.mjs ("missing" state and restore) |
| V19 | export only from unlocked settings; restore previews only after decryption |
| V20, V21 | both |
| V22 | both |
| V23 | locked page shows no personalisation; public data pipelines are untouched |
| V24 | both |
| V25 | vault-check.mjs (labels, focus, keyboard unlock); screen-reader pass still manual |
