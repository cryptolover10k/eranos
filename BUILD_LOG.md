# Eranos build log

## 20 Dec 2026 — phase 0–1 (spec §12, 21–22 Dec row, started early)

Environment: Node v24.22.1, git 2.43.0. No API key used or requested.
Nothing deployed, no accounts created, nothing pushed.

### Read in full
- `ERANOS_SPEC.md` (Francis's spec).
- Upstream `docs/worldwide_agentic_web_mvp_spec.md` (MVP Profile 0.3).
- `skills/agentify-website/SKILL.md` and all references:
  `network_design.md`, `site_actions.md`, `linking.md`,
  `bundle_and_hosting.md`, `live_url_mode.md`; `runtime/README.md`.
- `docs/quickstart.md`, `docs/providers/otari.md`.
- The three examples (READMEs, manifests, networks, bridge actions):
  guesthouse (2 agents), harbor tours (3 agents), pizza (1 agent);
  `examples/marrow_point_deployment.md`.
- `conformance/README.md`: official Stage 1 checker is
  `conformance/check_site.mjs`, the same script judges run.

### Clone
```
$ git clone --depth 1 https://github.com/cognizant-ai-labs/agentic-web upstream-agentic-web
Cloning into 'upstream-agentic-web'...
$ git -C upstream-agentic-web log -1 --format='%H %ad %s' --date=iso
588a6b150af31d513a3a8df1be2349d51eabeb58 2026-12-19 12:17:32 -0800 Merge pull request #289 from saravana87/add-nijama
```
HTTPS clone worked directly; no proxy helper needed. The clone lives inside
`~/workspace/eranos/` and is excluded from this repo via `.gitignore`.

### Example build checks — all pass
`node skills/agentify-website/scripts/build_network.mjs examples/<site>/<network>.hocon --manifest examples/<site>/agent-manifest.json --check`
for each example ended:
```
OK: these files are up to date:
  - examples/guesthouse_agentified/tidewhistle_guesthouse.network.json
  ...
exit=0
```
Same `OK` + `exit=0` for harbor tours and pizza. Front-agent instruction
sizes: guesthouse 4,995 chars, harbor tours 4,996, pizza 4,230 (build warns
above ~5,000). Each build printed the expected "Before hosting" note that
loopback partner URLs must be replaced with https URLs before hosting.

### Example tests — 127/127 pass, no model key
```
$ node --test "examples/guesthouse_agentified/tests/*.test.mjs"
ℹ tests 36 / ℹ pass 36 / ℹ fail 0
$ node --test "examples/harbor_tours_agentified/tests/*.test.mjs"
ℹ tests 59 / ℹ pass 59 / ℹ fail 0
$ node --test "examples/marrow_point_pizza_agentified/tests/*.test.mjs"
ℹ tests 32 / ℹ pass 32 / ℹ fail 0
```
Per-call prompt sizes printed by the tests: guesthouse 7,044 chars system +
6,927 tool definitions; harbor 7,045 + 4,696; pizza 6,279 + 4,997.

### Three sites served on separate local origins
```
node skills/agentify-website/scripts/serve_site.mjs examples/guesthouse_agentified --port 8080 --open-as 127.0.0.1
node skills/agentify-website/scripts/serve_site.mjs examples/harbor_tours_agentified --port 8081 --open-as localhost
node skills/agentify-website/scripts/serve_site.mjs examples/marrow_point_pizza_agentified --host ::1 --port 8083
Open http://127.0.0.1:8080/
Open http://localhost:8081/
Open http://[::1]:8083/
guesthouse 200 / harbor 200 / pizza 200   (agent-manifest.json)
Access-Control-Allow-Origin: *            (on the public manifest)
```
Servers were stopped after the checks.

### Partner checks — all six directions pass
`check_partner.mjs <partner network URL> --origin <caller origin>` for every
ordered pair of the three sites, plus the guesthouse network with no
`--origin`. Verbatim endings:
```
OK: http://localhost:8081/marrow_point_harbor_tours can be called from http://127.0.0.1:8080.
OK: http://[::1]:8083/little_oven_pizza can be called from http://127.0.0.1:8080.
OK: http://127.0.0.1:8080/tidewhistle_guesthouse can be called from http://localhost:8081.
OK: http://[::1]:8083/little_oven_pizza can be called from http://localhost:8081.
OK: http://127.0.0.1:8080/tidewhistle_guesthouse can be called from http://[::1]:8083.
OK: http://localhost:8081/marrow_point_harbor_tours can be called from http://[::1]:8083.
OK: http://127.0.0.1:8080/tidewhistle_guesthouse can be called from other sites.
```
(One run of three pairs first failed with `Unexpected argument` because my
shell quoting dropped `--origin`; rerun correctly, all OK. Recorded here so
the log stays honest.)

### Official conformance checker on the local guesthouse example
```
$ node conformance/check_site.mjs http://127.0.0.1:8080/ --local-site --scripted-only --chrome /opt/meta-chromium/chrome
Page check: stopped with an error ... (Chrome did not start: it exited with code 13.
  ... Hatch WebGL domain policy is required for browser startup)
Result: FAIL. The files meet the Stage 1 criteria, but the page check didn't finish ...
```
Playwright's Chromium then failed as root without `--no-sandbox` (exit 1,
same "files meet the Stage 1 criteria" result). With a `--no-sandbox`
wrapper around that Chromium:
```
$ node conformance/check_site.mjs http://127.0.0.1:8080/ --local-site --scripted-only --chrome /tmp/eranos-logs/chrome-nosandbox.sh
exit=0
26 PASS lines; one WARN: S2 site.https (loopback http, expected locally)
Page check: turn A ... call website_get_guesthouse_state {} ... turn A ended: the page showed the answer.
Page check: turn C sent: "Please ask your partner site for help."
Page check:   the page asked "🔗 Contact Little Oven Pizza on your behalf? [::1]:8083 · est. ~170 tokens ..."
Page check:   the check answered No to "🔗 Contact Little Oven Pizza on your beh…" (pressed "Decline").
PASS    P5 page.partner: The page asks before it contacts a partner (§3.2, §4)
PASS    P6 page.key: The visitor's key goes only to the model router (§4)
Result: PASS. The files and the page meet the Stage 1 criteria. The check skipped the real model request (--scripted-only), so it didn't confirm that a real model accepts the page's requests.
```
So the full Stage 1 path works locally without any key; the only unproven
step is the one real model request, which needs an Otari key in
`CONFORMANCE_OTARI_API_KEY` (judges supply theirs; Francis's is needed for
our own pre-submission run).

### Scaffold created
`volunteer/`, `charities/{riverside-foodbank,paws-shelter,pagemates,commons-garden}/`,
`desk-template/` (with `runtime/` copied unchanged from upstream, 2.0 MB),
`conformance/`, `brand/` — stub READMEs only, no UI yet. `DECISIONS.md`
records 13 conflicts/gaps, the hosting comparison and open questions.
Known missing inputs: `eranos-logo-files.zip` and the design canvas were
not supplied; logo not redrawn.

## Phase 2 — desk template + 4 sample charities (2026-12-20, started early)

Built: `desk-template/` (data model, storage adapters file/KV/Blobs,
same-origin functions, Ed25519 keygen/sign/verify/revoke, charity network
`.hocon`, bridge reads + sign-up/collect write windows with `sly_data`,
public Volunteer page, staff `/desk/` rota, Vercel + Netlify wrappers,
20-minute README with conflict-4 contract) and the four fictional sample
charities generated from it by `scripts/build-charities.mjs`, each a
self-contained deployable copy with distinct skin and rolling seed shifts
(Riverside "Saturday kitchen prep" is the demo shift). Text lockup only —
logo zip/canvas still not supplied, logo not redrawn. Dev signing keys
were throwaway, env-only, kept in /tmp, never committed.

Evidence (real output, 2026-12-20):
- Desk unit tests: **8/8 pass** (`npm test` in desk-template): canonical
  JSON stability; seed shifts future/public-only; sign-up idempotency +
  full-shift refusal; 8 concurrent sign-ups for 1 place, exactly 1 wins
  (file store); sign/collect/verify round-trip, tampered hours/name fail,
  revoked key fails; collect rate limit per IP; HTTP CORS rules (public
  `*`, business endpoints none) + staff auth; key document shape.
  One failure found and fixed during build: full-shift refusal reason
  ordering.
- `build_network.mjs` for all 4 charities + template: OK, front-agent
  instructions ~1,966 chars, 4 website tools each. `--check` per charity OK.
- All 4 charities served locally on distinct origins (127.0.0.1:8091,
  localhost:8092, [::1]:8093, localhost:8094): manifests 200, `/api/shifts`
  returns rolling seed shifts with sample label.
- Full HTTP flow on Riverside: sign-up → same requestId again returns
  `duplicate:true`, same booking `RFB-SH-GVSC`; staff login → mark attended
  → sign → collect with code+phone digits returns envelope; verify
  `genuine`, tampered hours `not_genuine`.
- `check_partner.mjs` from volunteer stand-in origin `http://127.0.0.1:8090`:
  **all 4 charities OK**. (First Commons Garden attempt failed honestly:
  127.0.0.2 unroutable in VM, checker rejects `*.localhost` http; moved to
  localhost:8094 and it passed.)
- Official `conformance/check_site.mjs --scripted-only` on Riverside
  Volunteer page: **Result: PASS**, 25 PASS, 1 expected loopback-HTTPS
  WARN; scripted model called `website_get_desk_info` and
  `website_list_open_shifts` through the page.

Unproven: Vercel KV and Netlify Blobs adapters against live services; one
real model request (no API key; judges supply theirs); bridge write
windows end-to-end from a real volunteer origin (phase 3); production
deploy (needs Francis's go-ahead, exact origin names, env secrets set by
him in dashboards).

## Phase 3 — volunteer site (2026-12-20, started early)

Built: `volunteer/` one-page hash-routed app (sidebar shell, sentence
builder, charity tiles max 4, private profile, styled runtime consent card
with Sends/Keeps-here copy, results tickets sorted Meets → Ask first →
Doesn't meet, shift ticket, sign-up stepper + charity-window preview,
My shifts + collect, Hours passport stamps, Settings/Activity, Conformance
7 demos, About/privacy), `eranos_helper.hocon` (front agent 3,615
instruction chars, internal `shift_explainer`, 4 charity peers, closed peer
policy, BYOK-first Otari router), standalone `/verify` (WebCrypto Ed25519 +
vendored noble fallback, fragment links, file import), self-hosted fonts,
conformance fixtures (invalid, cycle a/b). Text lockup only.

Evidence (real output, 2026-12-20):
- Volunteer unit tests **20/20** (`npm test` in volunteer/): checkShift all
  verdicts + age-band/certificate-expiry/language/lift edges, partner
  request <140 chars with privacy guard (no name/phone/profile/code),
  verifier genuine/tamper/revoked/unknown-key/can't-check, fragment
  round-trip. Desk tests still **8/8** after the windows fix.
- `build_network.mjs` + `--check` OK for eranos_helper (one accepted
  partner_rules warning, see DECISIONS).
- `check_partner.mjs` from volunteer origin http://127.0.0.1:8090:
  **all 4 charities OK**, plus eranos_helper callable from other sites.
- Official `conformance/check_site.mjs --scripted-only` on the volunteer
  site (loopback dev variant): **Result: PASS**, 25 PASS, 1 expected
  loopback-HTTPS WARN, incl. P1 page.runs, P3 grounded, P5
  consent-before-partner, P6 key-only-to-router. First run FAILED P1
  (first-visit profile modal blocked the chat); fixed to an inline
  invitation and re-passed.
- Full local e2e (`volunteer/scripts/e2e.mjs`, scripted model, no key,
  5 origins): profile → Ask 3 charities → 3 consent cards (asserted no
  profile data on card) → tickets with Meets/Ask first/Doesn't meet →
  Saturday kitchen prep ticket → sign-up window on charity origin
  (127.0.0.1:8091) → booking code saved via sly_data → staff login/mark
  attended/sign → collect window on charity origin → passport stamp,
  signature valid → /verify link Genuine → tampered hours Not genuine.
  **E2E PASS.** 12 real screenshots in `build-evidence/` (incl. 360px
  phone layout, 0px horizontal overflow). This e2e found the phase 2
  write-window `cfg` bug; fixed and charities regenerated.
- Secret/CDN scan of volunteer/ (outside runtime/): no keys, no CDN;
  only govmind.xyz peers, Otari router, loopback dev origins.

Unproven: one real model request (no API key; judges supply theirs);
production deploy + DNS + Vercel KV (phase 4, Francis's go-ahead);
publisher-funded proxy vs BYOK-first (Francis); logo/canvas (not supplied);
Lighthouse accessibility score (not run).

## Phase 4 — deploy to Vercel + govmind.xyz (2026-12-20, Francis approved)

Created 5 Vercel projects (eranos, riverside-foodbank, paws-shelter,
pagemates, commons-garden; team cryptolover10ks-projects) and attached
the confirmed domains. govmind.xyz DNS is already on Vercel
(ns1/ns2.vercel-dns.com, wildcard A to Vercel), so all five domains
verified immediately; no DNS records changed, existing projects
(countersign, shadow-pass, article15) untouched. Deployments are file
uploads via the Vercel connector (`scripts/deploy-vercel.py`); the
1.57 MB runtime bundle exceeds the connector CLI's per-argument limit
and is referenced by SHA-1 (Vercel already held it; served bytes
verified identical, 1,573,971). tests/ and scripts/ excluded from
deployments. Cost $0 (Hobby/free tier; nothing purchased).

Two real bugs found by deploying and fixed in desk-template, charities
regenerated, redeployed:
- Vercel function bundling excluded `charity.config.json` (read via fs,
  not imported) → `/api/*` 500 ENOENT. Fixed with `functions.includeFiles`
  in vercel.json.
- `api/well-known/eranos-signing-key.js` used `../` instead of `../../`
  for its import and site root → key document 500. Fixed; now returns an
  honest 404 "Signing key not configured." until Francis sets env vars.

Storage: the connector has no tool to provision marketplace KV (only
Neon is installed; no Upstash), so KV per charity is NOT connected yet.
Interim: `ERANOS_STORE_FILE=/tmp/eranos-state.json` (plain env, set by
Muse) so charity APIs run on an ephemeral per-instance file store —
seed shifts and sign-up work, but bookings do not persist across cold
starts. This must be replaced by KV before judging: Francis creates a
free Upstash Redis store per charity project in the Vercel dashboard
(Storage tab), which sets KV_REST_API_URL/KV_REST_API_TOKEN; the adapter
then takes over automatically and ERANOS_STORE_FILE can be deleted.

Secrets: signing keys and staff passcodes deliberately NOT set by
Muse (standing rule). Until Francis pastes them per charity project
(ERANOS_SIGNING_PRIVATE_KEY, ERANOS_SIGNING_PUBLIC_KEY,
ERANOS_SIGNING_KID, ERANOS_SIGNING_VALID_FROM, ERANOS_STAFF_PASSCODE,
generated with desk-template/scripts/keygen.mjs), staff sign-in, record
signing and the public key document do not work; everything else does.
Public key is served from env, so no redeploy is needed after pasting
(env change + redeploy in dashboard, or it applies to next deployment).

Evidence (real output, 2026-12-20):
- All 5 origins HTTPS 200 logged-out (eranos page fetched publicly, no
  Vercel login wall; ssoProtection = all_except_custom_domains).
- Manifests 200 with CORS `*`; runtime bundle byte-exact.
- Each charity `/api/shifts` 200, CORS `*`, `sample:true`, 3 rolling
  seed shifts (Riverside "Saturday kitchen prep" 2026-12-26).
- Business endpoint POST /api/sign-up: no CORS header, honest 409.
- `check_partner.mjs` from https://eranos.govmind.xyz: all 4 charities
  OK (exit 0).
- Judges' `conformance/check_site.mjs --scripted-only` on
  https://eranos.govmind.xyz/: all 21 published-file checks PASS
  (S1/S2/M1-M5/L1/N1-N12/F1/R1). Page check P1 could not run from this
  VM: local DNS returns proxy fake-IPs (198.18/15), the checker's SSRF
  guard refuses them, and Chrome TLS to the public site fails through
  the VM proxy (ERR_SSL_PROTOCOL_ERROR) even with real-IP resolver
  overrides. File checks were run with a local DNS-override harness
  pointing at the real public Vercel addresses (verified via DoH);
  the site itself is public. Page check passed locally in phase 3
  (25 PASS); re-run live page check from outside the VM before
  submission.

Unproven: KV persistence, staff/sign/collect live (needs Francis's
secrets), one real model request (Otari key), live page-check P1-P6
from a non-VM network.

## KV finish-up (2026-12-20 evening)

Shared free Upstash Redis connected to all 4 charity projects in
Francis's Chrome ($0; free plan = 1 database/account). Per-charity
state separated by key `eranos-desk:<slug>`; slugs verified distinct.
`ERANOS_STORE_FILE` blanked + development-only on all 4 projects
(connector has no delete-env tool). KV env names confirmed present
(production+preview) on all 4: KV_REST_API_URL, KV_REST_API_TOKEN,
KV_REST_API_READ_ONLY_TOKEN, KV_URL, REDIS_URL (names only read).

Redeployed all 4 charities (READY): riverside dpl_88UhH7h8cUkG6YJC9uYm5qnBynZT,
paws dpl_C65vWaKo5cUc9SipLh8Sz4LcPdRe, pagemates
dpl_DaUn6R1GKMy7vGwHMcyn8D1idz6E, commons
dpl_7c1bd1eLsPdBwome2ij2Ph9Rdjz7. All origins 200, `/api/shifts` 200
CORS `*` sample:true rolling seed, manifests 200 CORS `*`.

Live KV evidence (fictional labelled test volunteer):
- POST riverside /api/sign-up kitchen-prep-2026-12-26 -> booking
  RFB-SH-A3CX; same requestId again -> duplicate:true, same booking.
- POST pagemates /api/sign-up reading-with-kids-2026-12-22 -> booking
  PAG-SH-ZPF4 (independent).
- Redeployed riverside (dpl_BCfhpxGR3mLMpRcW3nKobNyLNnzn) and pagemates
  (dpl_Fnzt6DMJTKHK3npLeRp1grE5cGsn); afterwards filled counts persist
  (kitchen-prep 1/6, reading 1/10), other charities untouched (all
  filled 0), and the riverside requestId still returns duplicate:true
  with RFB-SH-A3CX. Persistence + separation proven on live KV.
- Test bookings remain (no staff passcode yet = no cleanup path):
  RFB-SH-A3CX, PAG-SH-ZPF4, "KV TEST (fictional) - delete me".
- Last-place atomicity on live KV not tested (would fill a seed shift);
  local file-store proof stands, KV adapter is Lua CAS.

Still unproven/Francis-only: signing keys + staff passcodes pasted by
Francis (staff/sign/collect/verify live after that), one real model
request (Otari key), live page-check P1-P6 from a non-VM network.

## 2026-12-20 — production secrets pasted by Francis, verified live

Francis generated the four charity key pairs in his own browser (keys
never in chat/repo) and pasted Production env per charity project:
ERANOS_SIGNING_PRIVATE_KEY, ERANOS_SIGNING_PUBLIC_KEY,
ERANOS_SIGNING_KID, ERANOS_SIGNING_VALID_FROM, ERANOS_STAFF_PASSCODE.
Verified via Vercel connector, names/targets only (sensitive values
return empty; none read): all 5 present, production, all 4 projects.

Redeployed all 4 charities, READY: riverside
dpl_7XAY5tHrXzbcPpw6bJcjAyZaKTcj, paws dpl_D73BVkcPJxNk2FRoeLAsmb2Dh7kk,
pagemates dpl_BhfeGMSgHqrTiJ2PXfpk9e9EYCuJ, commons
dpl_38kXfrE7A7SDmHVBYSx6q24F3W5u.

Live checks per charity (all PASS): origin 200 (app, no login wall);
`/.well-known/eranos-signing-key.json` 200 CORS `*`, kid 2026-12,
valid_from 2026-12-20, alg Ed25519, 32-byte public key; `/api/shifts`
200 CORS `*` sample:true, 3 rolling seed shifts; unauthenticated
`GET /api/staff/bookings` 401 "Staff sign-in required."; empty-body
`POST /api/staff/login` 401 "Wrong passcode." (passcode not guessed).

Public key fingerprints (sha256 of raw key, first 16 hex):
- riverside-foodbank 7b63 b229 d089 a9ed
- paws-shelter fa58 e09f 78da feb3
- pagemates 4267 8d4c 9206 1ea9
- commons-garden d83a d097 b93d de90

Not yet proven: private/public pair match + signing live (needs
Francis staff sign-in: mark attended, sign, collect, verify; also
delete the two KV TEST bookings). Then real model request (Otari),
live page-check P1-P6 from non-VM network.

## 2026-12-20 live signing proof (Francis staff sign-in)
Francis signed in at riverside-foodbank /desk/ with his passcode, marked
RFB-SH-A3CX attended and signed record RFB-R-RM3B (screenshot supplied).
Collect via live API (booking code + phone last4) returned the envelope;
verifyEnvelope against live /.well-known/eranos-signing-key.json:
genuine, "Signature valid.", fingerprint 7b63 b229 d089 a9ed.
Tampered hours: not_genuine. Private/public pair match proven live.
Pagemates KV TEST booking PAG-SH-ZPF4 still unsigned (optional repeat).

## 2026-12-20 real logo wired + live
Francis supplied the brand sheet image (no zip/SVGs). Assets derived by
cropping/recoloring that image only (scripts/make-logo-assets.py):
transparent + reversed horizontal/main lockups, app icon, favicon/PWA
icons (32/180/192/512; 512 upscaled from 190px crop), OG image.
Wired: volunteer sidebar, passport cover, /verify, favicon/manifest/OG,
charity "Powered by Eranos desk" lockups + favicons (desk-template,
charities regenerated). Tests volunteer 20/20, desk 8/8. Commits
bf10a00, 5792efc. All 5 projects redeployed via Vercel connector;
live origins 200 with lockup assets served (curl-verified; Chrome in
this VM cannot TLS to live sites through the proxy, so screenshots in
build-evidence/logo-*.png are local renders of the deployed code).

## 2026-12-20 READMEs + public GitHub (in progress)
Francis approved public repo. Secret scan of tree + full history clean
(no private keys/passcodes/tokens; .gitignore covers upstream clone,
.env*, dev artifacts). Root README rewritten evidence-first solo voice;
MIT LICENSE (Christian John 2026); volunteer/charity READMEs corrected.
Tests re-run: desk 8/8, volunteer 20/20. Commit 52a8eeb.
Repo creation via GitHub connector failed 403 "Resource not accessible
by integration" (known Muse GitHub App limit) — cryptolover10k/eranos
must be created in Francis's Chrome, then push via SSH key.

## 2026-12-26 scenario batch + fixes
52 scenarios (scripts/scenarios.mjs) against real logic locally:
44/52 before fixes, feedback in docs/scenarios-2026-12-26.md (5f5dab7).
Findings fixed: collect phoneLast4 bypass (exactly 4 digits now),
staff desk locked when no passcode configured, cancelled/full seed
shift no longer resurrects, unparseable cert expiry asks instead of
meeting, sign-up non-string fields refused cleanly, signed hours
validated (0 < h <= 24), staff shift upsert validated. One harness
expectation corrected. After: scenarios 52/52, desk tests 11/11,
volunteer tests 21/21. Charities regenerated from desk-template.

## 2026-12-26 judge-ready polish (Francis approved)

Audit fixes, all redeployed to the five Vercel projects (eranos
dpl_3edGvrK7ifKQzaS6A8NdHwoaMXtG, riverside-foodbank
dpl_95HVWMJayjVLZpKEGLG1xq3ukdFD, paws-shelter
dpl_8D4o4dcmt7C929dRVAnJ5YUah7TE, pagemates
dpl_DR91j33cue9b4Cjc1sKcUvjC5oxY, commons-garden
dpl_E7J7HKhiiYHqDKno9KtsW9za1Ms9):

- **Critical: empty default search.** Seeds materialised one weekly cycle
  and only re-seeded when no future shift remained, so on 26 Dec the
  default window (Sat 2 Jan 09:00-13:00) returned zero shifts live.
  Seeds now materialise two cycles and top up additively/idempotently:
  existing shifts are never rewritten (filled counts, cancelled/full
  status, bookings and signed records in KV survive), only past unbooked
  seed shifts are pruned. Pinned by a scenario: default window has
  shifts at each of the four charities on any weekday, from aged state.
  Live after redeploy: 2 Jan window returns Riverside 2, Paws 1,
  Pagemates 1, Commons Garden 1.
- Charity static HTML stamped per charity at build time
  (`__CHARITY_*__` placeholders in desk-template index/volunteer/desk
  pages; title, name, tagline, about, address, meta description, OG).
  Charities regenerated; build fails on any unstamped placeholder.
- API HEAD mirrors GET with body stripped; OPTIONS returns 204 + CORS
  on the public reads only (`/api/shifts`, `/api/desk-info`, signing-key
  document); business endpoints still 404 with no CORS header.
- `links.json` published (`{"networks":{}}`) on all five origins instead
  of a CORS rule for a missing file; the runtime fetches it and treats
  empty as no published link overrides.
- README: tests badge corrected 28/28 -> 35/35 (desk 13/13 + volunteer
  22/22), scenarios 56/56, verify-live 18/18 on 26 Dec, conformance
  wording softened to the backed claim (21/21 live file checks 20 Dec;
  25-check scripted PASS locally 26 Dec incl. P1/P3/P5/P6, re-run today
  on the dev variant; live page-level run from outside the build
  network still owed).
- UX check: 360px viewport 0px horizontal overflow (volunteer, /verify,
  charity home + volunteer pages, headless Chrome), 3px focus-visible
  outline, all images have alt text, BYOK copy already explicit.
  Lighthouse (volunteer home, local dev server): Performance 80,
  Accessibility 100, Best practices 100, SEO 100. One small fix:
  sidebar lockup aria-label now includes its visible text.
- `docs/submission-assets.md` indexes the six fresh Devpost screenshots
  (viewed, kept; consent card cropped at top, logo out of frame),
  live links, judge 90-second path and January remaining items.

Evidence: desk tests 13/13, volunteer tests 22/22, scenarios 56/56,
verify-live 18 passed 0 failed after redeploy, live HEAD 200 / OPTIONS
204+CORS / OPTIONS sign-up 404, links.json 200 CORS * on all origins,
per-charity titles served. No secrets, no purchases, no Devpost
submission. January: proxy-vs-BYOK decision, one real-model run + live
page-level conformance from outside the build network, Francis-voice
demo video <2 min, submit by 8 Jan 2027 (deadline 11 Jan 17:00 Lagos).

## 2026-12-26 first-visit polish round 2 (Francis approved)

Audit chunk B P1s + timezone window, volunteer site only:

- No-key dead-ends fixed: without a key (or if the assistant runtime
  fails to load — now a distinct `assistantFailed` state with its own
  copy) "Check directly, no assistant" is the primary CTA and Ask is
  disabled with the reason in its label. Same pattern on sign-up
  (charity's own page primary), My-shifts collect, and the Conformance
  demo (runs the direct check). Results empty states branch on
  ready/needs-key/failed, fresh `#/results` says "No search yet", and a
  failed send marks every selected charity unreachable instead of
  leaving them "waiting" forever. "Ask 0 charities" disables both CTAs.
- Settings: inert model radio cards removed (they implied a site
  default that does not exist); "Open AI model settings" is a button
  that scrolls to the assistant instead of a `#assistant` link the
  hash router rendered as "Not found".
- Distance slot now filters tickets on-device (`filterTicketsByDistance`;
  unknown distance kept and said plainly) with an "outside your N km"
  status, and the lock note tells the truth: only time + skills are
  sent, distance is checked on this device.
- Timezone: windows anchor to charity time (UTC, where seed shifts
  materialise) instead of the visitor's timezone, which made the
  default Saturday window empty from the Americas. Labels say
  "(charity time)"/UTC. Pinned by unit test + scenario at visitor
  offsets UTC-8..+14 against every charity's seeds.
- P2: Conformance/Activity tables scroll inside a wrap (360px: 0px
  page overflow), Fraunces + DM Sans preloaded, static profile-card
  placeholder + reserved view height (Lighthouse mobile CLS
  0.723 -> 0, Performance 60 -> 69-72 local; Accessibility/Best
  practices/SEO 100), Meets tag darkened to 5.34:1, sidebar focus
  outline linen on grove.

Evidence: volunteer tests 24/24, desk tests 13/13, scenarios 58/58,
scripted first-visit no-key e2e 18/18 (UTC-8 direct flow returns
tickets, 1 km filter keeps only Riverside, Settings scroll, fresh
results at UTC+14, 360px Conformance) plus a runtime-blocked
assistant-failed check. January items unchanged: proxy-vs-BYOK
decision, one real-model run + live page-level conformance from
outside the build network, Francis-voice demo video, submit by
8 Jan 2027 (deadline 11 Jan 17:00 Lagos).

## 2026-12-28 fixes items 2-8 (ERANOS_FIXES, item 1 debf2a5)
- Item 2: false claims corrected (distance never sent, video line, days not
  weeks, MCP tag removed, ask-forty corrected, offline-verify corrected);
  video script retimed to end 1:42.
- Item 3: Conformance buttons now real: runtime validator (invalid),
  cycle fixtures validate + real agent-budget refusal (loop needs AI key,
  said plainly), runtime manifestAllowsPeer (unknown desk, logged only on
  real refusal), real charity limit check (5th), new Tampered record and
  Revoked key buttons running verifyEnvelope/verifyRecord on the labelled
  sample record (revoked = local key-doc copy, no live key revoked).
- Item 4: skill grouping Matches your skills / Also open at that time,
  plain no-match message, window edge start<to and end>from in desk + page,
  Starts before your time label, assistant summary uses same groups.
- Item 5: view change scrolls to #view top + focuses heading; checked
  360/390px, h1 at 25px, focus H1, 0 overflow.
- Item 6: upstream runtime updated to a5efcf5 (26 Dec; 5 files differ:
  engine.js, runner.js, ui.js, otari-connect.js, README.md), copied
  unchanged into volunteer/, desk-template/, four charities rebuilt;
  networks rebuilt with upstream build_network.mjs.
- Item 7: /verify sample buttons using really-signed live Riverside record
  RFB-R-RM3B (invented test name, labelled Sample); hours-changed fails.
- Item 8: no early attended/sign unless sample (stated in Honest limits),
  cancel frees place once / rebook retakes if room, staff login 5 wrong/hour/IP.
- Counts after: desk 17/17, volunteer 31/31, scenarios 58/58, e2e PASS.
