# Eranos — submission assets index

One place for everything the Devpost entry needs. I built Eranos solo
(team GovMind) for the Cognizant Open Agentic Web Challenge. The four
charities and the people in the screenshots are fictional and labelled
"Sample charity" everywhere they appear. Screenshots are real captures
of the running app with the real Eranos logo — no generated cover art.

## Live links

| What | Link |
|---|---|
| Volunteer site | https://eranos.govmind.xyz |
| Public verify page | https://eranos.govmind.xyz/verify |
| Riverside Food Bank (sample) | https://riverside-foodbank.govmind.xyz |
| Paws Shelter (sample) | https://paws-shelter.govmind.xyz |
| Pagemates (sample) | https://pagemates.govmind.xyz |
| Commons Garden (sample) | https://commons-garden.govmind.xyz |
| Source (MIT) | https://github.com/cryptolover10k/eranos |
| Evidence log | [BUILD_LOG.md](../BUILD_LOG.md) |
| Scenario feedback (26 Dec) | [docs/scenarios-2026-12-26.md](scenarios-2026-12-26.md) |

No-keys re-check of all five origins: `node scripts/verify-live.mjs`
(18 passed, 0 failed on 26 December 2026).

## Screenshot set (Devpost gallery order)

Fresh set, 26 December 2026, in `build-evidence/`. All six viewed and
kept: clean, real logo present (the consent card is cropped at the top,
so the sidebar logo is out of frame, but the card itself is fully
visible).

| # | File | Caption | What it proves |
|---|---|---|---|
| 1 | `build-evidence/devpost-2026-12-26-find-shifts.png` | "I'm free Sat morning, within 3 km, and I can help with cooking." | Sentence builder; the exact request that will be sent is shown on the page (49 chars, time + skills only); sample charities labelled fictional |
| 2 | `build-evidence/devpost-2026-12-26-consent-card.png` | Nothing is contacted without permission. | Runtime consent card shows the whole request before Riverside Food Bank is contacted; profile card says "Kept on this device only" |
| 3 | `build-evidence/devpost-2026-12-26-results.png` | Meets / Ask first, checked on the device. | Deterministic requirement verdicts per shift ticket, computed locally from structured data — not narrated by a model |
| 4 | `build-evidence/devpost-2026-12-26-shift-ticket.png` | One shift, checked against a profile the charity never sees. | Shift ticket with per-requirement checks and the signed-hours stamp the charity will issue |
| 5 | `build-evidence/devpost-2026-12-26-passport.png` | Every hour, stamped and provable. | Hours passport: signed record kept on the device, "Signature valid", share/export proof |
| 6 | `build-evidence/devpost-2026-12-26-verify-genuine.png` | Anyone can check a record — no account needed. | Public `/verify` page: genuine verdict against the charity's published key, fingerprint shown |

Older end-to-end evidence (20 December, 12 shots incl. sign-up window,
charity origin, tampered-record verdict and 360px phone layout) stays in
`build-evidence/01-*.png` … `12-*.png` with `e2e-summary.json`.

## Judge 90-second path

1. Open https://eranos.govmind.xyz — no login wall. The default search
   is next Saturday morning, cooking, three sample charities.
2. Read the request line under the sentence builder: time, distance and
   skills only. Your profile is not in it.
3. "Check directly, no assistant" (no API key needed) — or connect your
   own Otari/OpenRouter key in Settings and "Ask 3 charities", reading
   each consent card before approving.
4. On the tickets, compare **Meets** vs **Ask first**; open the
   "Saturday kitchen prep" ticket and toggle food hygiene level 2 in
   the profile to watch the verdict change.
5. Open the Conformance view for the seven built-in demos, including
   tampered-record and revoked-key cases.
6. Check a charity directly:
   https://riverside-foodbank.govmind.xyz/api/shifts and its signing
   key at
   https://riverside-foodbank.govmind.xyz/.well-known/eranos-signing-key.json
   — then verify a record at https://eranos.govmind.xyz/verify.

## Evidence snapshot (26 December 2026)

- Desk unit tests 13/13, volunteer unit tests 24/24 (badge 37/37).
- Scenario batch 58/58 (`node scripts/scenarios.mjs`), including the
  pins that the default Saturday-morning window returns shifts at every
  charity on any weekday (aged seed state) and at visitor timezone
  offsets UTC-8..+14, and that the distance slot filters on-device.
- Judges' `conformance/check_site.mjs`: 21/21 published-file checks
  PASS against the live site (20 Dec); scripted-model Result: PASS
  locally on the same files (25 checks incl. P1/P3/P5/P6, 26 Dec).
  A live page-level run from outside my build network is still owed.
- Lighthouse mobile (volunteer home, local, headless Chrome):
  Performance 69–72, Accessibility 100, Best practices 100, SEO 100,
  CLS 0 (was 0.723). 360px: 0px overflow, Conformance table included.
- Live signing loop already proven 20 Dec (record `RFB-R-RM3B`,
  genuine; tampered hours not genuine) — see BUILD_LOG.md.

## Remaining for January

- [ ] Decide publisher-funded proxy vs BYOK-first for the public demo
      (open decision, DECISIONS.md). BYOK-first is live today.
- [ ] One real-model run (Otari key) + live page-level conformance
      (P1–P6) against the live site from outside my build network.
- [ ] Demo video under 2 minutes in my own voice (the rules ask for the
      entrant explaining; safest reading), real screen recording, no
      links in the description.
- [ ] Fill the Devpost entry from this index; submit by
      **8 January 2027**. Deadline **11 January 2027, 17:00 Lagos**.
- [ ] Optional: vector logo originals if I supply the zip (current
      assets are crops from my brand sheet); first real charity on the
      desk template.
