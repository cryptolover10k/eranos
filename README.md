<p align="center">
  <img src="brand/main-lockup-tagline.png" alt="Eranos — Give an hour. Keep the proof." width="640">
</p>

<p align="center">
  <img alt="Live" src="https://img.shields.io/badge/live-eranos.govmind.xyz-1E3B30">
  <img alt="Tests" src="https://img.shields.io/badge/tests-48%2F48%20passing-1E3B30">
  <img alt="Conformance" src="https://img.shields.io/badge/conformance-21%2F21%20file%20checks-1E3B30">
  <img alt="License" src="https://img.shields.io/badge/license-MIT-D2603A">
</p>

**I built Eranos so a volunteer can find a shift across independent
charities without handing their private profile to any of them — and so
every hour they give comes back as a signed record anyone can verify.**

Eranos is a volunteering network for the open agentic web, built for the
[Cognizant Open Agentic Web Challenge](https://cognizant-agenticweb.devpost.com/).
There is no central platform holding everyone's data. Each charity runs a
small **volunteer desk** on its own website. A volunteer's agent asks those
desks for open shifts — with the volunteer's permission, every time — and
checks each shift's requirements against a private profile that never
leaves the volunteer's device.

> **In plain English:** you tell Eranos when you're free and what you can
> do. It asks each charity's website, in front of you, "any open shifts?"
> It then tells you honestly which shifts you qualify for. You sign up on
> the charity's own site. After the shift, the charity signs a record of
> your hours that you keep — and a school or employer can check it's real
> on a public page, no account needed.

### What only Eranos does

- **Requirement verdicts are computed, not narrated.** A partner agent
  answers in text; I never check "18+ and food hygiene level 2" against
  words a model transcribed. After consent, the page fetches the
  charity's public structured `/api/shifts` and deterministic code
  (`volunteer/lib/check.mjs`) returns **Meets / Ask first / Doesn't
  meet**. The internal `shift_explainer` agent can explain a verdict; it
  cannot change one.
- **The private profile never travels.** Age, training and constraints
  stay in Eranos-origin `localStorage` — not sent to charities, not in
  `sly_data`, not shown to any model. The partner request is built by
  code, is under 140 characters, and contains only a time window and
  skills. A unit test asserts no profile field can enter it.
- **Hours proof the volunteer owns.** Records are Ed25519-signed by the
  charity, collected as private context no model sees, and verifiable by
  anyone against the charity's published key — no platform account, no
  Eranos server in the verification path.
- **Every charity is a peer, not a listing.** Each desk publishes its own
  agent network on its own origin. Any agent on the open agentic web can
  ask it for shifts, not just Eranos — and the
  [desk template](desk-template/) lets a real charity join in about
  20 minutes with its own bookings and keys.

### What the evidence shows

Each finding links to its data or the check that re-reads it.

1. **The full loop works live, across five origins.** Sign up on the
   charity's origin, staff sign record `RFB-R-RM3B`, collect it, verify
   **genuine** against the live public key; tamper the hours and it
   verifies **not genuine**. [BUILD_LOG.md](BUILD_LOG.md)
2. **Consent shows the whole request.** In the end-to-end run, all three
   consent cards were asserted to contain no profile data before any
   charity was contacted. `volunteer/scripts/e2e.mjs`,
   [build-evidence/](build-evidence/)
3. **The last place cannot be sold twice.** Eight concurrent sign-ups
   for one place produce exactly one booking; repeating a sign-up
   request returns the same booking instead of a second one. Desk tests
   17/17, and idempotency plus persistence re-proven on live KV across a
   redeploy.
4. **Revoked and tampered records fail.** Verification covers genuine,
   tampered, revoked-key and unknown-key cases in unit tests (volunteer
   31/31) and in the site's own Conformance demos.
5. **The judges' checker passes — with one run still owed.**
   `conformance/check_site.mjs`: 21/21 published-file checks PASS against
   the live site on 20 December; on 26 December the same files, run
   locally with the scripted model, gave **Result: PASS** (25 checks,
   including P1 page.runs, P3 grounded, P5 consent-before-partner and
   P6 key-only-to-router). A page-level run against the live site from
   outside my build network is still owed before submission (see Honest
   limits). `check_partner.mjs` from the live volunteer origin:
   4/4 charities OK.
6. **Every live claim re-checks with no keys.**
   `node scripts/verify-live.mjs` re-reads all five origins — homes,
   manifests, labelled sample shift lists, signing-key documents —
   18 passed, 0 failed on 26 December 2026.

### Every open-agentic-web feature it uses

| Platform feature | What Eranos does with it | Where |
|---|---|---|
| **Agent networks as data** (`.hocon` → built network JSON) | Volunteer helper network with a front agent and an internal `shift_explainer`; one desk network per charity | `volunteer/eranos_helper.hocon`, `charities/*/*_desk.hocon` |
| **Peer calls by URL, closed peer list** | The helper may call only the four charity desks, at most 4 partner calls per message, 1 per partner | `eranos_helper.hocon` |
| **Consent before peer contact** | Runtime consent card shows the exact <140-character request before any charity is contacted | Find shifts flow, e2e evidence |
| **Visitor's own LLM/key (BYOK)** | Assistant runs on the visitor's Otari/OpenRouter key; the site host pays nothing and the key goes only to the chosen router | Settings; conformance P6 |
| **`sly_data` private context** | Booking codes and signed records return through `sly_data`; no model ever sees them, and the profile never enters it | `eranos_helper.hocon` |
| **Bridge reads** | `list_open_shifts` / `get_desk_info` shared read actions on each charity origin | desk template `site-actions.js` |
| **Exact-origin write windows** | Sign-up (irreversible) and collect open in a window on the charity's own origin, confirming in-window; unknown outcomes are never auto-retried | charity bridge windows |
| **Discovery files** | `agent-manifest.json` and network files published per origin with CORS `*` | all five origins |
| **Conformance tooling** | Built and checked with upstream `build_network.mjs`, `check_partner.mjs`, `conformance/check_site.mjs`; runtime copied unchanged | [BUILD_LOG.md](BUILD_LOG.md) |

### For the judges

| Judged on | Where to see it |
|---|---|
| **Technological implementation** | Five live origins, peer agent networks, consent-gated calls, `sly_data` booking codes/records, deterministic checks on structured public data, Ed25519 signing with revocation, idempotent sign-up under concurrency. Tests 48/48 + 58/58 scenarios; conformance 21/21 file checks live (20 Dec), 25-check scripted PASS locally (26 Dec), live page-level run from outside my network still owed |
| **Design** | Sentence builder, consent card with Sends/Keeps-here copy, shift tickets with perforated stubs sorted by verdict, Hours passport stamps, staff rota board — every view also works without the assistant |
| **Potential impact** | The [desk template](desk-template/) is the community tool: any charity adds an agent-callable desk to its own site in ~20 minutes and keeps its own data and keys. Signed hours records are verifiable by schools/employers with no account |
| **Quality of the idea** | Volunteering without a central platform holding everyone's profile, and proof of hours the volunteer owns — consent, privacy and verification are the product, not features bolted on |


## Live now

| Site | What it is |
|---|---|
| [eranos.govmind.xyz](https://eranos.govmind.xyz) | The volunteer site: find shifts, Hours passport, Settings/Activity, Conformance demos |
| [eranos.govmind.xyz/verify](https://eranos.govmind.xyz/verify) | Public verification page for signed hours records |
| [riverside-foodbank.govmind.xyz](https://riverside-foodbank.govmind.xyz) | Sample charity desk (fictional, labelled) |
| [paws-shelter.govmind.xyz](https://paws-shelter.govmind.xyz) | Sample charity desk (fictional, labelled) |
| [pagemates.govmind.xyz](https://pagemates.govmind.xyz) | Sample charity desk (fictional, labelled) |
| [commons-garden.govmind.xyz](https://commons-garden.govmind.xyz) | Sample charity desk (fictional, labelled) |

The four charities are fictional samples I created so judges can run the
whole loop end to end. Every page says "Sample charity", and their shifts
are rolling seed data. The software they run — the
[desk template](desk-template/) — is the real, reusable part.

![Find shifts](build-evidence/02-find-shifts.png)

## How it works

1. **Ask, with permission.** The volunteer picks up to four charities and a
   time window. Before any charity is contacted, the runtime consent card
   shows exactly what will be sent: a request under 140 characters with
   only the time window and skills. No name, no phone, no profile.
2. **Check requirements in code, not prose.** A partner agent's answer is
   text, so I never check requirements against words a model transcribed.
   After consent, the page fetches the charity's public, structured
   `GET /api/shifts` list and runs a deterministic check
   (`volunteer/lib/check.mjs`) against the volunteer's on-device profile.
   Every shift gets a verdict: **Meets**, **Ask first**, or **Doesn't
   meet**, with the reason. An internal agent can explain a verdict; it
   cannot change one.
3. **Sign up on the charity's own origin.** Sign-up and record collection
   open in a window on the charity's site, where the volunteer types their
   own details. Booking codes and signed records return as private context
   (`sly_data`) — no model ever sees them.
4. **Signed hours.** After a shift, charity staff mark the volunteer
   attended and sign an hours record with the charity's Ed25519 key. The
   private key lives only in the charity's host environment variables; the
   public key is published at `/.well-known/eranos-signing-key.json`.
5. **Verify anywhere.** The volunteer keeps records in an Hours passport
   and can share a `/verify` link. Anyone can check the signature against
   the signing website's published key. The signature proves which
   website signed; the reader must trust that website. Known desks verify
   genuine by name and host; an unknown website with a valid signature is
   amber, never presented as the claimed charity. Change one character
   of the hours and verification fails.

![Results with verdicts](build-evidence/04-results.png)
![Hours passport](build-evidence/09-passport.png)

## Why I built it this way

- **The profile stays home.** Age, training, availability and constraints
  live in Eranos-origin `localStorage`. They are never sent to a charity,
  never put in `sly_data`, and never shown to a model. Charities learn
  who you are only when you choose to sign up on their site.
- **Requirements are data, not marketing copy.** "18+ and food hygiene
  level 2" travels as structured fields and is checked by code, so a
  volunteer is never told they qualify by a model paraphrasing a webpage.
- **Proof the volunteer owns.** A signed record does not depend on a
  platform account staying alive. The charity's key is public; the record
  verifies against that published key.
- **Charities keep their own desk.** The
  [desk template](desk-template/) is a copy-in folder: a charity adds it
  to its own site in about 20 minutes, keeps its own bookings and keys,
  and becomes callable by any agent on the open agentic web — not just
  Eranos.
- **It works without the assistant.** Every view has a direct path:
  public shift lists after a page permission dialog, sign-up/collect links
  to the charity's own page, and a standalone `/verify`.

## Measured evidence

Real output from 20–26 December 2026; full log in [BUILD_LOG.md](BUILD_LOG.md).

| Check | Result |
|---|---|
| Desk unit tests (`desk-template`, `npm test`) | **17/17 pass** — sign-up idempotency, full-shift refusal, 8 concurrent sign-ups for 1 place → exactly 1 wins, sign/collect/verify, tamper fails, revoked key fails, collect rate limit, CORS/auth, additive two-cycle seed top-up, HEAD/OPTIONS on public reads |
| Volunteer unit tests (`volunteer`, `npm test`) | **31/31 pass** — requirement verdicts and edges, partner-request privacy guard (<140 chars, no profile fields), verifier genuine/tamper/revoked/unknown-key/impostor-amber, default Saturday-morning window (UTC-anchored) on every weekday and at visitor offsets UTC-8..+14, on-device distance filter |
| Scenario batch (`node scripts/scenarios.mjs`, 26 Dec) | **58/58 pass** — 52/52 after fixing 7 findings from a 44/52 first run ([docs/scenarios-2026-12-26.md](docs/scenarios-2026-12-26.md)), plus 6 polish pins: default window has shifts at each charity on any weekday (aged state) and at visitor timezone offsets UTC-8..+14, seed top-up preserves bookings/records, HEAD/OPTIONS, per-charity stamped static HTML, on-device distance filter |
| `check_partner.mjs` from the live volunteer origin | **4/4 charities OK** |
| Judges' `conformance/check_site.mjs` | **21/21 published-file checks PASS** against the live site (20 Dec); scripted-model **Result: PASS** (25 checks, incl. P1/P3/P5/P6) locally on the same files (26 Dec); live page-level run from outside my build network still owed |
| Live KV persistence | Sign-up → repeat request returns same booking; counts persist across redeploy; charities' data separated by per-charity keys |
| Live signing loop | Staff signed record `RFB-R-RM3B` at Riverside; collected via API; verified **genuine** against the live public key; tampered hours **not genuine** |
| Front-agent instructions | 3,615 characters, under the runtime's ~5,000 warn threshold |
| Lighthouse mobile (volunteer home, local dev server, headless Chrome, 26 Dec) | Performance 69–72, Accessibility 100, Best practices 100, SEO 100, CLS 0 (was 0.723 before font preload + reserved space); 360px viewport: 0px horizontal overflow on volunteer home and Conformance (table scrolls inside its wrap), 3px focus-visible outline, every image has alt text |

![Verify genuine](build-evidence/10-verify-genuine.png)

## Honest limits

- **The four charities are fictional.** They are labelled samples with
  rolling seed shifts, built so the full loop can be judged. No real
  charity uses Eranos yet.
- **A signed record proves which website signed it, not that the hours
  happened.** The reader must trust that website really belongs to the
  charity. Eranos knows its four sample desks and names them; a valid
  signature from any other website is shown amber — "Eranos does not know
  this website" — never as the claimed charity, and is not added to the
  passport as a normal stamp. The volunteer name is self-typed at
  sign-up. The signature makes records tamper-evident and attributable,
  not incorruptible.
- **BYOK-first.** The assistant runs on the visitor's own router key
  (Connect with Otari/OpenRouter). I have not funded a no-key proxy yet;
  that is a deliberate, still-open decision, documented in
  [DECISIONS.md](DECISIONS.md).
- **One real-model run is still pending.** Conformance so far is the
  scripted model plus all published-file checks live. The page-level
  checks passed locally and still need a re-run against the live site
  from outside my build network.
- **Demo storage is shared.** The four sample charities share one free
  Upstash Redis database (the free plan allows one per account), separated
  by per-charity keys. The desk template tells real charities to use
  their own store — and they should.
- **Sample desks can sign early.** On the four fictional sample desks,
  staff may mark attended and sign before a shift ends, so judges can
  run the whole loop in one sitting. A real desk (sample off) refuses
  until the shift has ended.
- **Logo assets are crops** from the brand sheet I supplied, not vector
  originals; the largest PWA icon is slightly soft.

## 90-second judge check

1. Open [eranos.govmind.xyz](https://eranos.govmind.xyz) — no login wall.
2. Set a profile (age, skills, availability), pick Riverside Food Bank,
   and search Saturday. Read the consent card before approving: it shows
   the whole request, and your profile is not in it.
3. Look at the tickets: the "Saturday kitchen prep" verdict depends on
   your profile — try it with and without food hygiene level 2.
4. Open the Conformance view for the seven built-in demos, including
   tampered-record and revoked-key cases.
5. Check a charity directly:
   [riverside-foodbank.govmind.xyz/api/shifts](https://riverside-foodbank.govmind.xyz/api/shifts)
   and its
   [signing key](https://riverside-foodbank.govmind.xyz/.well-known/eranos-signing-key.json).

No API key is needed for the direct paths; connect your own Otari or
OpenRouter key in Settings to run the assistant.

## Architecture

```mermaid
flowchart LR
  V["Volunteer browser<br/>private profile in localStorage"] -->|"consent card:<br/>time + skills, <140 chars"| A["eranos_helper agent<br/>visitor's own LLM key"]
  A -->|"peer call by URL"| C1["Charity desk agent<br/>(own origin)"]
  V -->|"after consent: GET /api/shifts<br/>deterministic checkShift"| C1
  V -->|"sign-up / collect window<br/>on charity origin"| C1
  C1 -->|"booking code + signed record<br/>via sly_data, no model"| V
  C1 --> K["/.well-known/<br/>eranos-signing-key.json"]
  V --> P["Hours passport"]
  P -->|"share /verify link"| E["School / employer<br/>no account needed"]
  E -->|"check signature"| K
```

Trust boundaries: the profile never leaves the volunteer origin; the
model never sees booking codes, signed records or the profile; charity
private keys never leave host environment variables; business endpoints
send no CORS header, while public shift lists and key documents are
CORS `*` by design. Collect is rate-limited (5 attempts/hour/IP);
sign-up is idempotent on `requestId` with atomic spot counts, so the
last place cannot be taken twice.

## FAQ

**Is there a central Eranos database of volunteers?** No. Profiles live
on each volunteer's device; bookings live with each charity.

**What does a charity need to join?** A website and about 20 minutes:
copy the [desk template](desk-template/), set its config, generate its
signing key, deploy. Netlify and Vercel paths are both supported.

**What if the assistant or a model fails?** Every view has a direct
path: public shift lists after a page permission dialog, sign-up and
collect links to the charity's own page, standalone `/verify`.

**What does a signed record actually prove?** That the charity's key
signed those hours for that (self-typed) name, and that the record has
not changed since. It does not prove the hours happened — see Honest
limits.

**Who pays for model calls?** The visitor, with their own Otari or
OpenRouter key (BYOK-first). A funded no-key proxy is an open decision
in [DECISIONS.md](DECISIONS.md).

## Roadmap

- One real-model conformance run and live page-level checks from
  outside my build network.
- Decide publisher-funded proxy vs BYOK-first for the public demo.
- First real charity on the desk template; submit its site to the
  upstream contributed-sites list.
- Vector logo originals when I supply the zip; current assets are
  brand-sheet crops.


## Repository map

| Path | What it is |
|---|---|
| [`volunteer/`](volunteer/) | The volunteer site: one-page app, `eranos_helper.hocon` network, `/verify`, conformance demos |
| [`desk-template/`](desk-template/) | **The reusable charity desk** — copy this into a charity site ([20-minute guide](desk-template/README.md)) |
| [`charities/`](charities/) | The four fictional sample charities, generated from the desk template |
| [`brand/`](brand/) | Logo assets derived from my brand sheet |
| [`build-evidence/`](build-evidence/) | Real screenshots and end-to-end evidence |
| [`DECISIONS.md`](DECISIONS.md) | Every conflict I found between my spec and the upstream runtime, and how I resolved it |
| [`BUILD_LOG.md`](BUILD_LOG.md) | Dated build log with command output |

The browser runtime in `runtime/` folders is copied unchanged from the
upstream [agentify-website skill](https://github.com/cognizant-ai-labs/agentic-web);
I never hand-edit it, `bridge/`, or generated `*.network.json` files —
networks change in `.hocon` and are rebuilt with `build_network.mjs`.

## Run the tests

```bash
cd desk-template && npm test    # 17/17
cd ../volunteer && npm test     # 31/31
node ../scripts/scenarios.mjs   # 58 scenarios, local
node ../scripts/verify-live.mjs # 18 live checks, no keys
```

## Team

I built Eranos solo, as team **GovMind**, for the Cognizant Open Agentic
Web Challenge. MIT licensed — see [LICENSE](LICENSE). Everyone brings
something to the table.
