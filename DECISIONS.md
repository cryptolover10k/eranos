# Eranos — decisions and conflicts

Phase 0–1, 20 Dec 2026. Upstream pinned for this phase:
`cognizant-ai-labs/agentic-web` commit `588a6b150af31d513a3a8df1be2349d51eabeb58`
(19 Dec 2026), cloned into `upstream-agentic-web/` and kept out of this repo
via `.gitignore`. The upstream README warns the repo changes frequently:
re-pull and re-run the checks at the start of every build phase, and record
the new commit here. Where `ERANOS_SPEC.md` and the live repo conflict, the
repo wins (spec §0).

## Conflicts and gaps found (repo wins)

1. **Runtime budgets are fixed, not the spec §6 values.** The reference
   runtime enforces, per visitor message: at most 4 partner calls, 1 per
   partner network, 24 agent calls, 90 s (checked when a call starts, consent
   time excluded), nesting at most 5 deep, and a 3-minute limit on a partner
   write window including the click (`references/linking.md`). Spec §6 asks
   for depth 2, ≤12 agent invocations, 60 s per message, 20 s per partner
   call and a 10-minute charity window. Those are not configurable in the
   copied runtime, and we must not edit `runtime/`. Decision: design to the
   runtime's real limits; keep `max_steps: 12` per agent (the examples'
   value); treat spec §6 as targets for our own code (e.g. our UI copy and
   server timeouts), and say so honestly in the README. A partner that
   accepts a connection and never answers leaves the chat waiting until
   reload — the Results screen needs its own "waiting" state and honest copy.
2. **Consent card is the runtime's UI.** It shows the partner label, host
   (no scheme) and the first 140 characters of the request; the partner
   receives the whole request, so requests must be kept under 140 characters
   by instruction, not by enforcement. "Always allow" skips the card for that
   host until the page is reloaded. Spec §9.2's custom permission dialog
   (Sends / Keeps here columns) cannot replace the runtime card without
   forking the runtime; `site.js` may wrap `engine.onConsent` for focus and
   labelling (the template does). Decision: style the runtime card with the
   Eranos tokens via `assistant.css` overrides; put the Sends/Keeps-here
   explanation in the page copy around the assistant and in the sentence
   builder note. Do not promise a custom dialog in submission copy.
3. **`write` actions run with no confirmation dialog.** Only `irreversible`
   actions ask first. The MVP spec §3.1 asks for writes to be shown; the
   skill documents this as a known gap. Decision: Eranos same-origin writes
   (`website_record_results`, `website_save_booking`,
   `website_save_records`) must be safe if a model calls them after reading
   partner text: validate shape, verify signatures before saving records,
   and never let them delete or overwrite silently. Charity
   `website_collect_records` is a bridge write, so it opens in the charity's
   window (both `write` and `irreversible` bridge actions do); keep spec
   §5.3's `write` marking, or upgrade to `irreversible` — decide in phase 2
   and record here. Either way the window limit is 3 minutes, not 10.
4. **Structured shift data has to cross through the model.** A partner
   network's answer returns as text (CRUSE-wrapped), not as structured JSON
   the Eranos page can check. Spec §3.2/§4.1 assume `website_check_shifts`
   receives the shifts a charity returned; in practice the front agent would
   transcribe them from the partner's answer, which risks invented or
   altered requirements — exactly what deterministic checking must avoid.
   Decision needed in phase 2 (record the choice here): either (a) the
   charity agent returns shifts in a strict machine-readable block and
   `website_record_results` validates every field against the charity's
   public `/api/shifts` before checking, or (b) after the consent card and
   partner answer, an Eranos read action fetches the charity's public shifts
   endpoint directly (public data, CORS `*`) and checks those, using the
   partner call for discovery/grounding. Option (b) is more honest and
   robust; it must be described accurately in the README (the agent asks the
   desk; the page verifies against the desk's public list).
5. **Booking codes and signed records must not pass through the model.**
   Spec §5.3 returns a booking ID from `website_sign_up` and envelopes from
   `website_collect_records` to the chat. The skill's pattern (harbor tours
   `book_departure`) keeps codes in `sly_data`: the bridge action declares
   `slyData: {writes: [...]}` and returns the value in `result.sly_data`,
   which the runtime strips before the model reads it, with
   `allow.to_upstream` on the calling agent. Decision: use `sly_data` for
   booking code and record envelopes; the model sees only "booked" /
   "records collected" summaries. Verify in phase 2 that envelopes fit the
   64 KB action-result limit.
6. **Default router without a visitor key needs a publisher-funded proxy.**
   The examples are BYOK-only (hosted Otari, `alibaba/qwen3.8-flash`).
   Spec §7's no-key default requires `llm_router.publisher_funded: true`
   pointing at a proxy we operate, holding a provider key server-side, with
   a hard spending cap, per-visitor limits, model allowlist and
   `max_tokens` set by the proxy (`references/bundle_and_hosting.md`,
   "Paying for visitors' model calls"). Anyone can call a public proxy.
   Decision needed from Francis: fund a capped proxy (and with whose key /
   Otari credits), or ship BYOK-first with Connect with Otari/OpenRouter and
   document the setup error honestly. Judges run one real model request with
   their own Otari key, so BYOK-first still passes Stage 1; a no-key demo
   is a Design/Impact plus, not a conformance requirement.
7. **Assistant mounts on one page.** The skill mounts the assistant on the
   page whose script the actions wrap; other pages link to it. Spec §9.3
   describes routed screens (`/`, `/results`, `/shift/:id`, …). Decision:
   build the volunteer site as one page with in-page views (hash routing)
   so the assistant, profile and results state live together; `/verify`
   stays a separate static page with no assistant. Charity sites mount the
   assistant on the Volunteer page; `/desk/` is staff-only, no assistant.
8. **Instruction and tool budgets are tight.** `build_network.mjs` warns
   above ~5,000 expanded instruction chars per agent; the template's
   grounding + partner + CRUSE rules already use ~3,550 on the front agent.
   The template test fails a model call over 16,000 chars of system prompt
   + tool definitions. `eranos_helper` (5 website tools + internal agent +
   4 partners) must be written to fit; keep action descriptions short.
9. **Official validation exists and is the judges' script.**
   `conformance/check_site.mjs` (Node 22+, Chrome/Chromium) is Stage 1.
   `--files-only` always reports FAIL (page check skipped) and
   `--scripted-only` skips the one real model request; neither is judging.
   The real request uses `CONFORMANCE_OTARI_API_KEY` from the environment.
   The check calls the site's actions with made-up values, irreversible
   ones included, so charity backends must be test/sample data at check
   time. Add `data-agent-check` marks if our chat markup differs from the
   reference layout. This script is item 1 of spec §13.
10. **Seed shift dates go stale.** Fixed seed dates (e.g. "Sat 9 Jan") will
    be in the past for judges in mid-January. Decision: seed shifts are
    generated relative to "today" (next Saturday etc.) by the charity
    server/seed script, still clearly fictional and labelled "Sample
    charity". Sample queries use relative dates too.
11. **Fonts and third-party scripts.** Spec §9.1 names Fraunces, DM Sans
    and DM Mono. The runtime guidance is: no third-party scripts, strict
    CSP, key readable by any script on the origin. Decision: self-host
    woff2 font files (as the examples do), no CDN, no analytics.
12. **Unknown-desk / denied-origin demo (spec §11 #7).** With a closed
    peer policy, a network can only call partners named in its `tools`;
    there is no runtime path to call an arbitrary denied origin from chat.
    The demo can show: an over-budget request (5th charity — UI blocks at
    4, runtime skips a 5th partner call), invalid network and cycle errors
    via `conformance/` fixtures loaded by a checker page, and the
    "Add a charity by its web address" flow refusing an origin that is not
    in `allowed_peers` until the visitor explicitly overrides the link
    locally. Describe each demo as what it actually is.
13. **`volunteer_profile` private context.** Spec §3.1 puts the profile in
    `sly_data` with no allow rule. Simpler and safer: the profile never
    enters `sly_data` at all; `website_check_shifts` reads it from
    Eranos-origin `localStorage` inside the action, and returns only
    verdicts. The conformance demo then shows the peer received only the
    request text. Record the final mechanism in phase 3.

## Hosting: Netlify (spec) vs Vercel + govmind.xyz (Francis's stack)

No deployment or account creation in this phase. Comparison:

| Need | Netlify (spec §2) | Vercel + govmind.xyz |
|---|---|---|
| 5 static origins | 5 Netlify sites; subdomains of a Netlify domain or custom DNS | 5 Vercel projects; `eranos.govmind.xyz` etc. on DNS Francis already controls |
| Same-origin functions | Netlify Functions per site | Vercel Functions per project |
| Charity data store | Netlify Blobs, built in, per site | Vercel Blob / KV / Postgres — extra product to enable per project, or one shared store with per-charity keys (weaker isolation story) |
| Headers (CORS `*` on public agent files, sandbox CSP, frameable bridge) | `_headers` file, exactly as the skill documents | `vercel.json` headers; must ensure no `X-Frame-Options` on `bridge/` and opener preserved for write windows |
| Secrets (signing key, staff passcode) | Env vars per site | Env vars per project |
| Familiarity | New account and workflow for Francis | Existing stack: Article 15, ShadowPass, Countersign, Exit Alarm already on Vercel/govmind.xyz |
| Desk template story | "Copy folder, deploy to Netlify" is the simplest 20-minute path for a real charity | Template would need Vercel instructions; still copy-in, slightly more setup |

**Recommendation:** build host-agnostic (static files + small same-origin
functions behind a thin storage adapter), deploy the five demo origins on
**Vercel + govmind.xyz** because Francis already owns that DNS and workflow
and the deadline is tight, and keep the desk-template README's primary path
as Netlify (Blobs) with a Vercel variant documented. The one real cost is
charity storage on Vercel: decide Blob vs KV vs a single Neon/Postgres with
per-charity rows before phase 2. If Francis prefers one vendor for template
and demo, Netlify for everything is defensible and matches the spec as
written. **Francis to confirm.**

## Budgets (spec §6, as constrained by the runtime)

- Composition depth: design 2 (Eranos → charity; charities call no peers).
  Runtime allows 5; our networks simply name no further partners.
- Partner calls: ≤4 per message, ≤1 per partner (runtime-enforced).
- Agent invocations: runtime cap 24 per message; `max_steps: 12` per agent.
- Time: runtime 90 s per message (consent/dialog time excluded); partner
  write window 3 minutes. No per-partner 20 s timeout exists in the
  runtime; our server functions should answer fast and the UI must show
  waiting states.
- Request text to a partner: under 140 characters, time window + skills
  only, no names/emails/phones/booking codes.

## Missing inputs / open questions

- `eranos-logo-files.zip` was **not supplied**; only the spec's tokens and
  screen descriptions. `brand/` is an empty stub. Do not redraw the logo.
  Francis to supply the zip (lockup reversed, icon) before UI polish.
- The design canvas (6 screens) was **not supplied**; §9 tokens/components
  are the only design source until Francis shares it.
- Hosting choice above, plus charity storage on Vercel if chosen.
- Publisher-funded router: fund a capped proxy, or BYOK-first? Whose Otari
  account/credits? (Free Otari credits were limited to the first 100
  Devpost registrants.)
- Devpost registration for Eranos (Francis), and the exact team/domain
  names for the five origins.
- Phase 2 design decision: structured shift data path (conflict 4).

## Decision 2026-12-20: hosting (Francis)

Francis chose **Vercel + govmind.xyz, build host-agnostic** over Netlify-everywhere.

- Five demo origins as Vercel projects on govmind.xyz subdomains
  (exact names to confirm before deploy; nothing deployed yet).
- Charity data behind a storage adapter interface with three implementations:
  local file store (dev/tests), Vercel KV/Upstash Redis (demo charities;
  atomic operations for sign-up idempotency and spot counts), and Netlify
  Blobs (desk-template's 20-minute path for real charities, with a Vercel
  variant documented).
- No deployment, account creation, or DNS change without Francis's go-ahead.

## Phase 2 resolutions (2026-12-20)

- **Conflict 4 resolved as designed:** public `GET /api/shifts` (CORS `*`,
  exactly the Volunteer-page data) is the structured source; the volunteer
  page fetches it after the consent-card agent call and checks requirements
  deterministically. Contract documented in `desk-template/README.md`.
- **Conflict 3 (collect effect):** spec §5.3 kept — `collect_records` is a
  `write` window (it releases records to whoever holds the code), exact
  volunteer origin only, confirms in-window. Sign-up is `irreversible`.
- **Bridge reads** (`list_open_shifts`, `get_desk_info`) use
  `callerOrigins: ["*"]` because they return exactly the public page data;
  writes are exact-origin (`volunteerOrigin` + local dev origin from config).
- **Storage:** one JSON state document per charity behind a `transact`
  adapter (atomic, may re-run on contention). File (dev/tests), Vercel
  KV/Upstash Lua CAS, Netlify Blobs etag CAS. KV/Blobs code-complete,
  **not tested against live services**.
- **Seed data:** weekday templates materialise to the next occurrence;
  re-seeds when no future open shifts remain, preserving bookings/records.
- **Local origins:** 127.0.0.2 is not routable in this VM and the checker
  rejects `*.localhost` over http, so Commons Garden dev origin is
  `localhost:8094` (distinct origin by port). Production subdomains are
  unaffected.

## Phase 3 resolutions (2026-12-20)

- **Conflict 13 final:** the profile never enters `sly_data`.
  `website_check_shifts` reads it from Eranos-origin localStorage inside the
  action and returns only verdicts. Front agent `allow` is
  from_downstream + to_upstream for `booking_code`/`signed_records` only —
  no `to_downstream`, so codes/records are never sent to a peer.
- **Saving sly_data:** the model cannot pass booking codes or envelopes to
  `website_save_booking`/`website_save_records` (it never sees them), so the
  page watches `engine.slyData` and saves them itself; records are verified
  before entering the passport. The actions remain as the model's signal and
  validate their (code-free) input.
- **BYOK-first shipped:** manifest router is hosted Otari with
  Connect with Otari/OpenRouter; no publisher-funded proxy (conflict 6 still
  Francis's decision). Without a key the page still works: direct checks
  fetch public `/api/shifts` after a page permission dialog, sign-up/collect
  link to the charity's own page. That is the spec's "page works if the
  assistant fails", not a demo mode.
- **partner_rules deviation:** build_network warns ours differs from the
  template. Deliberate: the template tells the agent to "give its code or
  order number"; Eranos booking codes must never pass through the model
  (conflict 5), so our rule says the opposite. One warning, accepted.
- **Dev variant:** committed `volunteer/` peers are the production
  govmind.xyz URLs. `scripts/build-dev.mjs` generates a loopback-peer copy
  in /tmp for local runs; the page itself picks dev charity origins on
  loopback hostnames. Production records will carry the production
  `charity_origin`; the passport verifier maps it to the dev origin locally.
- **First-visit profile** is an inline invitation, not a modal: a modal on
  load blocked the assistant (conformance P1 failed) — found by the judges'
  checker, fixed, re-passed.
- **Phase 2 bug found by phase 3 e2e:** charity write windows used `cfg`
  before destructuring it, so sign-up/collect windows rendered blank.
  Fixed in desk-template, charities regenerated (diff: windows.js only).
- Fonts self-hosted variable woff2 (Fraunces, DM Sans, DM Mono, OFL);
  Ed25519 fallback is vendored `@noble/ed25519` 2.2.3 (MIT) in
  `volunteer/vendor/`. Text lockup only; logo zip/canvas still not supplied.

## Phase 4 resolutions (2026-12-20)

- Origins confirmed by Francis and live: eranos.govmind.xyz +
  riverside-foodbank / paws-shelter / pagemates / commons-garden
  .govmind.xyz. DNS was already Vercel-managed with a wildcard;
  attaching domains changed no records.
- KV cannot be provisioned through the Vercel connector (no marketplace
  provisioning tool; only Neon installed). Interim ephemeral /tmp file
  store via ERANOS_STORE_FILE; Francis connects free Upstash KV per
  charity in the dashboard before judging. Adapter auto-selects KV when
  KV_REST_API_URL exists.
- Signing/staff secrets are Francis-pasted only; public key served from
  env (`ERANOS_SIGNING_PUBLIC_KEY`), key document 404s honestly until set.

## KV resolution (2026-12-20, later)

- Francis approved KV setup in his Chrome. Upstash's free plan allows
  **1 database per account**, so the four fictional demo charities share
  one free Upstash Redis (`riverside-foodbank-kv`, $0), connected to all
  four Vercel projects. Separation is by store key
  `eranos-desk:<slug>` (desk-template/lib/store.mjs); all four charity
  config slugs verified distinct. Real charities following the template
  use their own store (README says so).
- Interim `ERANOS_STORE_FILE` retired: the Vercel connector has no
  delete-env tool, so the var was blanked and retargeted to development
  only on all four projects (production no longer carries it; adapter
  selects KV whenever `KV_REST_API_URL` exists anyway). Deleting the
  leftover var in the dashboard is optional cosmetics for Francis.
- Live KV persistence + separation proven 2026-12-20 (BUILD_LOG). Two
  labelled fictional test bookings remain in KV (no staff passcode set
  yet, so no cleanup path): RFB-SH-A3CX and PAG-SH-ZPF4, name
  "KV TEST (fictional) - delete me". Francis can remove them from the
  staff desk once passcodes are set, or leave them labelled.
- Last-place atomicity on live KV not tested: it would fill a seed
  shift with test bookings. Proven locally (file store, 8 concurrent
  for 1 place); KV adapter uses Lua compare-and-set.
- Production signing keys + staff passcodes set by Francis 2026-12-20
  (browser-generated, pasted into Vercel Production env, never in
  chat/repo). All 4 key docs live, kid 2026-12; fingerprints in
  BUILD_LOG. Pair-match/signing proof awaits his staff sign-in.
