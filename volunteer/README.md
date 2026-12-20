# Eranos volunteer site

Give an hour. Keep the proof. Live at https://eranos.govmind.xyz —
see the [root README](../README.md) for the full story and evidence.

Static site, separate origin. Find shifts (sentence builder, charity tiles,
runtime consent card per charity), private on-device profile, deterministic
requirement checks, sign-up via each charity's own window, My shifts, Hours
passport with stamps, public `/verify` page, Settings/Activity, Conformance
page. Sample charities are fictional and labelled.

## How it works

- `eranos_helper.hocon` is the source of truth for `eranos_helper.network.json`
  (front agent + internal `shift_explainer`, 4 charity peers, closed peer
  policy). Rebuild with the upstream `build_network.mjs`; never hand-edit
  `runtime/`, `bridge/` or `*.network.json`.
- Partner requests are time window + skills only, under 140 characters,
  built by code (`lib/request.mjs`). The profile never enters `sly_data`;
  `website_check_shifts` reads it from Eranos-origin localStorage and
  returns only verdicts (`lib/check.mjs`, unit-tested).
- After a charity answers, the page fetches its public `/api/shifts` and
  checks those structured shifts — never model-transcribed text
  (DECISIONS conflict 4).
- Booking codes and signed records return as `sly_data`; no model sees them.
  The page saves them (records verified before saving, `lib/verify.mjs`).
- BYOK-first: Connect with Otari/OpenRouter in the assistant settings.
  No publisher-funded proxy is configured yet (Francis's decision).
- Every view works without the assistant: direct checks fetch public shift
  lists after a page permission dialog; sign-up/collect link to the
  charity's own page; `/verify` is standalone.
- Fonts are self-hosted woff2 (Fraunces, DM Sans, DM Mono; OFL licences in
  `fonts/`). The vendored Ed25519 fallback is `@noble/ed25519` (MIT, in
  `vendor/`). Logo assets are crops from the brand sheet I supplied (see ../brand/).

## Local development

    npm test                                   # checkShift, requests, verifier
    node scripts/build-dev.mjs                 # loopback-peer variant in /tmp
    node scripts/dev-server.mjs --port 8090 --root /tmp/eranos-volunteer-dev

Charity dev origins: riverside 127.0.0.1:8091, paws localhost:8092,
pagemates [::1]:8093, commons localhost:8094 (phase 2 dev servers).
Production peer URLs in the `.hocon`/manifest are the govmind.xyz
subdomains; the site is live at https://eranos.govmind.xyz.
