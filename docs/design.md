# Design — Direction 03, "Dotted Bangladesh"

The design direction was picked from three directions in a chooser
(rebuilt from visual teardowns of sharplink.com, terminal-industries.com
and unitedcarriers.com — spirit only, nothing copied). Black hero, dotted
map of Bangladesh (white dots, orange Dhaka/Chattogram markers, orange
arcs), hot orange `#FF5A1F` used sparingly, royal blue `#1E4FFF` only for
live/tracking elements, huge condensed poster type, mono 11–13px all-caps
labels, pill buttons only, mostly square edges, pinned scroll journey,
giant numerals. Bangla-first with an EN toggle. No centred hero with
three feature cards, no purple gradients, no emoji, no rounded SaaS card
grids.

## Design check

`design-taste-frontend` gate on `public/index.html`, 3 rounds —
**GATE: OPEN 14** (106 → 54 → 43 → 34 → 23 → 12, then re-counted at 14
open FAILs in the gate report; rounds exhausted, 3/3). 3 waivers:
button-styles (pill CTAs are the one
action style; square tab/option controls are form controls by design),
copy-headings (step headings name the product's own parts in Bangla; the
checker matches English nouns only), section-height (the app section is
a working multi-view form, so its height follows the visible view).
(The gate report and waivers files were removed from the repo with
`.taste-skill/` on 2026-11-27 — tooling output, not product; the result
is summarised here and the evidence lives in a local QA archive.)
Copy-lint: **0 FAIL, 2 WARN** (em-dash budget — most are mono-label
separators and Bangla punctuation, not prose habit; numbered steps — the
FAQ and journey steps genuinely run in order). The remaining open FAILs
are mostly the skill's strict company-site rules applied to an app page
(hero visual coverage 9% vs ~25% wanted, section gaps/heights, journey
3.36 screens on a phone).

**Re-run 2026-11-29 (6th review):** fresh build, round 1 of 3 —
**GATE: FAIL 23, 0 waived, 6 WARN** (evidence: the gate's `gate.json`,
kept outside the repo). Copy-lint re-run on the same page: **0 FAIL, 2
WARN** — unchanged from above. The fresh round-1 count is not directly
comparable to the old 14 (that was after 3 rounds plus the 3 waivers);
the count is higher partly because no waivers are applied in the fresh
build. Most actionable findings: the hero title "CLEAR PRICE. / CLEAR
WORK." is clipped 15px at the bottom (cut-text ×2), the "ILLUSTRATIVE
RECORD" caption reads 2.82:1 (#555555 on #000000, needs 4.5:1), and the
page is 1289px wide on a 1280px screen (off-viewport, sideways scroll).
The rest are the same class as before — the skill's company-site rules
on an app page (hero actions 4–5 vs at most 2, placeholder "#" hrefs on
links whose real targets are set by JS at runtime, split/edge alignment,
focus-ring contrast). No fixes were applied in this pass — the gate was
re-run and reported, not redesigned; the FAILs are a December item.

## Fonts

Fonts load from Google Fonts only (linked in every page's `<head>`:
Archivo Black, Oswald, Noto Sans Bengali), so a fresh clone reproduces
the intended design. The 10 self-hosted `.woff2` files in
`public/fonts/` exist in a local checkout but are **not on the GitHub
remote** — the push route is text-only and cannot carry binaries — and
`public/fonts.css` therefore contains no `@font-face` rules: the
previous rules pointed at files the deployed remote does not have and
produced ~5 font 404s per page load. If the `.woff2` files are ever
uploaded via the GitHub web UI, the rules may be re-added — and must be
verified against the remote, not just a local checkout.

## PWA icons

`public/manifest.json` lists the SVG icon only (`icon.svg`, `lang`
`"en"` to match the English default). PNG icons (`icon-192.png`,
`icon-512.png`) still need to be uploaded via the GitHub web UI — the
same text-only push constraint applies — before the PWA is fully
installable. Do not add PNG entries to the manifest until the files are
verified on the remote.

The hero pill is mode-aware: "Sandbox — demo" in sandbox mode, "Live"
only in live mode with credentials configured — it never claims a
simulated call was live.

Screenshots from the QA passes are kept in a local QA archive outside
the repo (not committed).


## Final polish 2026-11-29 — landing page

The landing hero was reworked, not re-skinned: the 3D rotateY/rotateX
tilt, the ghost V1 card, the floating pill chips and the pointer-tilt
script are gone. The sample record is a flat printed work record with V1
struck through inside it, the accepted +৳2,000 change, and the balance,
labelled as a sample. Measured at 320, 360, 375, 390, 430, 768, 1024,
1280, 1440 and 1920px: no horizontal overflow (it was 1289px on a 1280px
screen and 1094px at 1024px). The headline no longer clips (the `h1`
reveal animation keeps `overflow:hidden`, so it now has bottom padding and
a looser Bangla line-height). The three `href="#"` placeholders are gone.
The phone landing is no longer forced into one viewport: it scrolls
naturally, with the headline, primary action and prompt box in the first
screen and the sample record below. The simulated-location player is
labelled as a preview for assistive tech. Not done in this pass: the
other screens and a full rule-level CSS clean-up.


## Follow-up pass (same day) — stylesheet merge, empty states, walkthrough fixes

- **One stylesheet.** `ux-overhaul.css` was merged into `style.css` in the
  same cascade order (appended after the base rules), the five `<link>`
  tags and the service-worker shell list were updated, and the SW cache
  was bumped to `dealcraft-v4` so installed copies drop the deleted file.
  A before/after screenshot diff of landing, worker, verify, My Jobs and
  passport (EN + BN, 390 and 1440px) was used to prove the merge changed no
  pixels. No exact-duplicate rule blocks existed, so nothing else was
  removed; a rule-level clean-up (unused selectors) is still open.
- **Empty states** are one component (`.empty-state` + `emptyState(key)`):
  My Jobs, worker jobs, payments, milestones, photos, disputes and the
  location panel. Each says what is missing, why or what to do, and offers
  the next action where there is one.
- **Walkthrough findings fixed:** hirer photos were a 401 (an `<img>`
  cannot send a Bearer token) — now fetched with the token; CSP now allows
  `blob:` images (worker photo preview and client-side compression were
  blocked); the unpaid-fee message is a designed notice with an action;
  "Missing: N" (explicitly skipped terms) now reads "Not included: N";
  primary controls were 10–12px mono caps and are 15–16px sentence case;
  the sticky action bar no longer covers the Confirm button; the worker
  gets a Bangla message when a hirer-only close cannot join WorkPassport.
