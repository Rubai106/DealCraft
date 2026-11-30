# Security & privacy

All items below are covered by the regression suite (`npm test`, 1109
assertions, PASS — the count grows as coverage is added).

## Billing

- **Billing is enforced, not voluntary.** A job cannot become ACTIVE
  until the ৳10 record fee is paid (CaaS, PENDING → VERIFIED via OTP) or
  the hirer has an ACTIVE ৳70/month subscription — otherwise the second
  confirmation returns **402**. The gate is **not** on record creation:
  `POST /api/jobs` never checks billing; it fires at the second
  confirmation (`routes/jobs.js` hirer-confirm, `routes/worker.js`
  worker confirm).
- **Billing is idempotent and ownership-checked.** A second CaaS charge
  for the same job returns the existing charge; verifying a charge that
  belongs to another hirer is 403. `POST /api/billing/subscribe` returns
  the existing subscription instead of a duplicate row;
  `POST /api/billing/unsubscribe` cancels it;
  `GET /api/billing/status` reports record fee / subscription fee / paid
  and unpaid job counts.
- MT SMS costs **2.00 BDT per message, charged to the subscriber**
  (portal fact) — a worker receiving SMS may also incur carrier charges.
  A local ACTIVE subscription is not proof of auto-renewal; it is
  reconciled against AppLink subscription callbacks.

## OTP, sessions, phones

- **OTP abuse is capped.** Verify: 5 failed attempts per phone+purpose
  per 15 minutes, then 429. Send: 5 sends per phone+purpose per 15
  minutes, then 429. Only Bangladesh mobiles are accepted
  (`01[3-9]XXXXXXXX`, `+880` accepted).
- **Sessions expire** 7 days after login; expired tokens are rejected
  (401).
- **Phones are normalised identically** at OTP request and verify (+880
  and 01 forms are the same number), and the user row is created only
  after a successful verification.
- **Live OTP transactions survive restarts.** `otpTransactionId` is
  persisted in SQLite (`OtpTransaction`), not an in-memory Map.
- **No OTP value in any response body — except in test mode.** In every
  user-reachable build (demo, shared, production) no API response ever
  carries an OTP value: `POST /api/auth/request-otp` and
  `POST /api/worker/:token/request-otp` return `{ ok, via }` only,
  `POST /api/billing/caas` returns `{ chargeId, status }` only, and
  `POST /api/demo/seed` carries no `sandboxOtps` key. The codes are
  returned only when the server runs with `TEST_MODE=true` (exact
  match, default off), a test-only flag the regression suite sets so it
  can drive the demo end-to-end. Never enable it on a shared, demo or
  production server. Live mode never returns a code either way.

## AppLink log

`GET /api/applink/log` returns only entries tagged with the
authenticated user's own phone; entries with no owner stay server-side
only. It masks full phone numbers (`017******001`) and redacts tokens,
OTPs and codes, including worker tokens embedded in SMS text.

## FairScope, ChangeLock, disputes

- **FairScope cannot be silently skipped.** Creation is refused while any
  term is unresolved; a term counts as skipped only when the hirer tapped
  "Skip this term" on that one term. The UI never bulk-assigns skips.
- **ChangeLock:** the proposer cannot accept/reject their own proposal
  (403); "clarify" writes `CLARIFICATION` + a `CHANGE_CLARIFIED` event,
  not a fresh proposal. Accepting runs in one SQLite transaction, and the
  revised price must stay positive (checked at propose and at accept).
- **Disputes are resolved mutually, not by one side:** the hirer proposes
  a resolution (`POST /api/disputes/:id/resolve-proposal`), the worker
  accepts or rejects it (`POST /api/disputes/:id/resolve-response`); the
  job returns to ACTIVE only after the worker accepts, and stays DISPUTED
  on rejection. The old hirer-only `/resolve` endpoint is removed.
  DealCraft gives no verdict.

## WorkPassport & location privacy

- **WorkPassport is worker-owned.** Only the worker (via their job token)
  can publish a job and choose what it discloses; the hirer gets 403.
  The public identifier is a random profile id — no phone number in the
  public URL, API or page — and completion time is the actual close time.
- **Location privacy:** `ARRIVED_ON_SITE` stores a timestamp and status
  only. Location is shared only while the job is active, deleted when
  it closes; the permanent record stores arrival events without
  coordinates. Distances
  are labelled straight-line, never road routing. The trail (last 50
  points) and latest point are deleted on close or dispute.

## Photos

Magic-byte validation (PNG/JPEG/GIF/WebP), random filenames, max 10 per
job, served only to the job's parties — not a public directory.
Retention/deletion is a planned production pass (see
[status.md](status.md)).

## Fingerprints

The SHA-256 fingerprint hashes scope, price, deadline, FairScope
answers, explicitly skipped terms and milestones; changing any answer
changes the fingerprint. Older stored fingerprints remain readable as
stored. It is an integrity check, not blockchain or legal proof.

## Demo endpoints & personal data

- `POST /api/demo/seed` and `POST /api/demo/reset` return 404 unless
  `DEMO_MODE=true`, and 404 always in production
  (`NODE_ENV=production`); they also need the
  `DEALCRAFT_DEMO_TOKEN` (`x-demo-token` header) when one is configured.
- **Personal data is out of the public repo.**
  `APPLINK-APP-CREATION.md` and the docs carry redacted placeholders;
  the full sheet lives in the gitignored
  `APPLINK-APP-CREATION.local.md`.
- The word "escrow" appears in the product only in negations ("does no
  escrow"). The three forbidden phrases from the brief appear nowhere in
  the product code, UI or docs.

## Known limits

- Sandbox AppLink by default: no real SMS/OTP is sent until live
  credentials are configured (see [applink.md](applink.md)). Nothing in
  the UI or these docs claims a simulated call was live.
- Google Fonts / Three.js CDN are blocked in the sandbox; the UI falls
  back to system fonts and a CSS/SVG dotted map. The dotted Bangladesh
  map in the app is generated in JS from an approximate border polygon.
- `POST /api/demo/seed` clears all tables (including sessions) —
  re-login after seeding.
- Photo uploads are stored on local disk (`uploads/`); move to object
  storage before production. There is no automatic photo
  retention/deletion yet — planned for the production sprint.


## Final polish 2026-11-29 — privacy and link lifecycle

- **Public verification never carries a phone number.** `GET /api/verify`
  returns only the safe summary: match, current-or-superseded, status,
  chain validity, version facts, and `currentFingerprint`. No actor
  strings, no events.
- **`GET /api/verify-pack` is party-only.** It returns the full event
  history (event actors are `hirer:<phone>` / `worker:<phone>` and are part
  of each event hash, so they cannot be redacted without breaking the
  chain). It answers only the hirer, the worker's session, or the worker's
  per-job link token. A known fingerprint with no credential is a 401 with
  no job information; an unknown fingerprint stays `{match:false}`. A
  stranger checks a pack by uploading the ResolvePack JSON on the verify
  page; the browser recomputes the chain and sends nothing.
- **Live-trip links are bearer URLs with a lifecycle.** One active link per
  sharing session. Worker stop, job close and an opened dispute revoke every
  link for the job (`TripShare.revoked_at`); a revoked or ended link is 410
  and reveals nothing about the job; an unknown token is 404. Re-sharing
  after a stop mints a fresh token — an old link never works again. A link
  cannot be minted for a CLOSED or DISPUTED job. Anyone who holds an
  active link can see the trip: the UI says so.
- **No verification badge.** The "Phone verified" badge and every
  `phoneVerified` flag were removed: a worker row exists before the worker
  has confirmed anything by OTP, so the claim was not backed by state (and
  badges are out of scope by product rule).
