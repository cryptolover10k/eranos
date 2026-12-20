<p align="center">
  <img src="brand/main-lockup-tagline.png" alt="Eranos — Give an hour. Keep the proof." width="640">
</p>

<p align="center">
  <img alt="Live" src="https://img.shields.io/badge/live-eranos.govmind.xyz-1E3B30">
  <img alt="Tests" src="https://img.shields.io/badge/tests-28%2F28%20passing-1E3B30">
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
   the charity's published key — genuine, not genuine, or can't check.
   Change one character of the hours and verification fails.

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
  verifies offline against it.
- **Charities keep their own desk.** The
  [desk template](desk-template/) is a copy-in folder: a charity adds it
  to its own site in about 20 minutes, keeps its own bookings and keys,
  and becomes callable by any agent on the open agentic web — not just
  Eranos.
- **It works without the assistant.** Every view has a direct path:
  public shift lists after a page permission dialog, sign-up/collect links
  to the charity's own page, and a standalone `/verify`.

## Measured evidence

Real output from 20 December 2026; full log in [BUILD_LOG.md](BUILD_LOG.md).

| Check | Result |
|---|---|
| Desk unit tests (`desk-template`, `npm test`) | **8/8 pass** — sign-up idempotency, full-shift refusal, 8 concurrent sign-ups for 1 place → exactly 1 wins, sign/collect/verify, tamper fails, revoked key fails, collect rate limit, CORS/auth |
| Volunteer unit tests (`volunteer`, `npm test`) | **20/20 pass** — requirement verdicts and edges, partner-request privacy guard (<140 chars, no profile fields), verifier genuine/tamper/revoked/unknown-key |
| `check_partner.mjs` from the live volunteer origin | **4/4 charities OK** |
| Judges' `conformance/check_site.mjs` on the live site | **21/21 published-file checks PASS**; scripted-model run **Result: PASS** (25 checks) locally |
| Live KV persistence | Sign-up → repeat request returns same booking; counts persist across redeploy; charities' data separated by per-charity keys |
| Live signing loop | Staff signed record `RFB-R-RM3B` at Riverside; collected via API; verified **genuine** against the live public key; tampered hours **not genuine** |
| Front-agent instructions | 3,615 characters, under the runtime's ~5,000 warn threshold |

![Verify genuine](build-evidence/10-verify-genuine.png)

## Honest limits

- **The four charities are fictional.** They are labelled samples with
  rolling seed shifts, built so the full loop can be judged. No real
  charity uses Eranos yet.
- **A signed record proves the charity signed it, not that the hours
  happened.** The volunteer name is self-typed at sign-up. The signature
  makes records tamper-evident and attributable, not incorruptible.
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
cd desk-template && npm test    # 8/8
cd ../volunteer && npm test     # 20/20
```

## Team

I built Eranos solo, as team **GovMind**, for the Cognizant Open Agentic
Web Challenge. MIT licensed — see [LICENSE](LICENSE). Everyone brings
something to the table.
