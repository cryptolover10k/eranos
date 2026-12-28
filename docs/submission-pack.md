# Eranos — Devpost submission pack

Paste-ready fields for the Cognizant Open Agentic Web Challenge entry.
Prepared 28 December 2026; numbers verified against the repo and live
sites that day (`node scripts/verify-live.mjs`: 18 passed, 0 failed).
I built Eranos solo (team GovMind). Nothing here is submitted yet —
final submit is my approval, target **8 January 2027**, deadline
**11 January 2027, 17:00 Lagos**.

## Project name

Eranos — Give an hour. Keep the proof.

## Tagline

Options:

1. **Give an hour. Keep the proof.** *(recommended — it is the brand
   line on the logo sheet, and both halves are literally what the
   product does)*
2. Volunteering where your profile never leaves your device, and every
   hour comes back signed.
3. Ask four charities at once. Share almost nothing. Keep signed proof
   of every hour.

## Story (Devpost sections, paste as-is)

### Inspiration

Volunteering platforms ask for everything up front — your name, phone,
age, certificates — before you have even seen a shift. And when you
do give an hour, the proof of it lives in someone else's database, if
it exists at all. I wanted the opposite shape: ask charities what is
open while sharing almost nothing, and walk away with proof of your
hours that you own and anyone can check. The open agentic web makes
that shape possible, because every charity can run its own agent desk
on its own origin and answer for itself.

### What it does

Eranos is a volunteering network of five live sites. On
[eranos.govmind.xyz](https://eranos.govmind.xyz) I build a sentence —
"I'm free Saturday morning, within 3 km, and I can help with cooking"
— and the page shows me the exact request it will send: time and skills only, under 140 characters. My profile (age, certificates,
availability) stays in my browser and is never sent to a charity.

With my permission on each consent card, my assistant asks up to four
charity desks at once. Each charity is a separate origin running its
own agent network. The answers come back as shift tickets, and the
verdict on each ticket — **Meets**, **Ask first**, or **Doesn't
meet** — is computed by deterministic code on my device against the
charity's public structured shift list, never narrated by a model.

Signing up happens in a window on the charity's own origin, so my
name and phone go to that charity and nowhere else. After the shift,
staff mark me attended and sign my hours record with the charity's
Ed25519 key. The signed record returns privately, lands in my Hours
passport, and anyone — a school, an employer — can check it on the
public [/verify](https://eranos.govmind.xyz/verify) page with no
account. Change one character and verification fails.

Every charity desk comes from a reusable template in the repo: a real
charity can put up its own desk, with its own signing key, in about
20 minutes.

### How I built it

Five static sites with same-origin functions, deployed on Vercel:
the volunteer site plus four sample charities, each on its own
govmind.xyz origin. Agent networks are data-only HOCON compiled with
the upstream `build_network.mjs`; the browser runtime is copied
unchanged from the agentic-web reference. Partner calls are
consent-gated, capped at four per message and one per charity, and
booking codes and signed records travel through `sly_data`, never
through the model. Requirement checks run on the charity's public
`/api/shifts` JSON after consent, so no verdict ever depends on
model-transcribed text. Sign-up is idempotent on a request ID with
atomic spot counts; collect is rate-limited; signing is canonical-JSON
Ed25519 with key publication and revocation. The assistant is
BYOK-first: it runs on the visitor's own Otari or OpenRouter key, and
every page also works with no assistant at all.

### Challenges I ran into

Partner answers return as model text, not structured JSON — so I
moved the requirement check onto the charity's public shift list,
fetched after consent, and kept the model to explaining verdicts the
code already reached. The consent card is runtime UI, so the
Sends/Keeps-here explanation lives in page copy around it. A scenario
batch I ran on 26 December found seven real bugs before judges could,
including a collect phone-check bypass and a staff desk that stayed
unlocked when no passcode was configured; all seven are fixed,
regression-pinned, and written up honestly in
[docs/scenarios-2026-12-26.md](scenarios-2026-12-26.md). A judge-ready
pass then caught the default search returning empty on some dates —
fixed with two-cycle rolling seeds that preserve real bookings.

### Accomplishments that I'm proud of

- The full loop is proven live, not mocked: sign up on a charity
  origin, staff sign the record, collect it, verify **genuine**;
  tamper with the hours and it verifies **not genuine**.
- Evidence, all re-runnable: desk tests 17/17, volunteer tests 31/31,
  scenario batch 58/58, `node scripts/verify-live.mjs` 18/18 across
  all five origins, `check_partner` 4/4, and the judges'
  `conformance/check_site.mjs` at 21/21 published-file checks against
  the live site, with a 25-check scripted-model PASS locally.
- Lighthouse mobile: Accessibility, Best Practices and SEO at 100,
  CLS 0, no horizontal overflow at 360px.
- The desk template is a community tool, not just my demo: 20-minute
  setup, own signing key, own store.

### What I learned

Consent and privacy are easier to keep when the architecture refuses
to move data in the first place: a profile that never leaves the
device cannot leak from a peer. I also learned to distrust any
verdict a model merely narrates — if a check matters, run it in code
on structured data and let the model explain. And a scenario batch
against my own product found in one afternoon what days of building
had not.

### What's next for Eranos

One real-model conformance run against the live site, a first real
charity on the desk template, and vector logo originals. Longer term:
more desks to choose from — each search still asks at most four at
once, which is the runtime budget I built around.

## Built with (tags)

javascript, html, css, vercel, upstash-redis, ed25519, webcrypto,
agent-networks, hocon, mozilla-otari, openrouter

## Links

- Live site: https://eranos.govmind.xyz
- Verify page: https://eranos.govmind.xyz/verify
- Sample charities: https://riverside-foodbank.govmind.xyz ·
  https://paws-shelter.govmind.xyz · https://pagemates.govmind.xyz ·
  https://commons-garden.govmind.xyz
- Source (MIT): https://github.com/cryptolover10k/eranos

## Screenshots (gallery order, from docs/submission-assets.md)

1. `build-evidence/devpost-2026-12-26-find-shifts.png` — "I'm free
   Sat morning, within 3 km, and I can help with cooking."
2. `build-evidence/devpost-2026-12-26-consent-card.png` — Nothing is
   contacted without permission.
3. `build-evidence/devpost-2026-12-26-results.png` — Meets / Ask
   first, checked on the device.
4. `build-evidence/devpost-2026-12-26-shift-ticket.png` — One shift,
   checked against a profile the charity never sees.
5. `build-evidence/devpost-2026-12-26-passport.png` — Every hour,
   stamped and provable.
6. `build-evidence/devpost-2026-12-26-verify-genuine.png` — Anyone
   can check a record — no account needed.

## Honest limits (keep in the entry)

- The four charities, their people and shifts are fictional samples,
  labelled "Sample charity" everywhere. No real charity is on Eranos
  yet; the desk template is how one joins.
- The four demo charities share one free Upstash Redis database
  (one free database per account), separated by per-charity keys.
  The template tells real charities to use their own store.
- The assistant is BYOK-first: visitors bring an Otari/OpenRouter
  key, or use the no-assistant direct check. A publisher-funded
  no-key proxy is undecided.
- One real-model run is still pending (Otari credit); conformance so
  far is the judges' file checks live plus a scripted-model PASS
  locally, and a live page-level run from outside my build network
  is still owed.
- Sample desks can sign early (mark attended/sign before a shift ends)
  so judges can run the loop in one sitting; a real desk refuses until
  the shift has ended.
- Logo assets are crops from my brand sheet, not vector originals;
  the largest PWA icon is slightly soft.

## Demo video — my voice, under 2 minutes

Rules say the video must include the entrant explaining the project
(not AI generated); office hours said a voiceover tool is fine. I am
recording my own voice — it satisfies both readings. One take,
screen recording of the live site, zoom into the area of interest in
each scene while I talk about it, ease back out between scenes.
About 235 words, roughly 1:42 at a natural pace (aim 1:40–1:45; rule is less than 2:00).

| Time | Shot (zoom target) | I say |
|---|---|---|
| 0:00–0:10 | eranos.govmind.xyz home, zoom to logo + sentence builder | "I'm Christian John. This is Eranos. Give an hour, keep the proof. It finds volunteering shifts without handing your profile to anyone." |
| 0:10–0:28 | Sentence builder slots, zoom to the request line under it | "I say when I'm free, how far I'll go, and what I can do. This line is the exact request that gets sent: time and skills. How far I'll go, my age, my certificates and my phone all stay on this device." |
| 0:28–0:43 | Click Ask, consent card appears, zoom to card text | "Before any charity is contacted, a consent card shows exactly what will be sent, and to whom. Nothing moves without my permission." |
| 0:43–1:01 | Results tickets, zoom to Meets / Ask first verdicts | "Four charities answer from their own websites. Code on my device checks each ticket — Meets, Ask first, Doesn't meet. The model explains; it never decides." |
| 1:01–1:17 | Shift ticket, then sign-up window on charity origin, zoom to origin bar | "Signing up opens on the charity's own site, so my name and phone go to them and nowhere else." |
| 1:17–1:36 | Hours passport stamp, then /verify genuine, zoom to verdict | "After the shift, staff sign my hours with the charity's key. The record lands in my passport, and anyone can verify it here — no account needed. Change one character, and it fails." |
| 1:36–1:42 | Back out to home, logo | "Eranos. Give an hour. Keep the proof." |

YouTube title: `Eranos — Give an hour. Keep the proof.`
YouTube description (no links, per my standing rule):

> Eranos is a volunteering network for the open agentic web. I ask
> four charity desks at once while my profile never leaves my device,
> sign up on the charity's own site, and keep Ed25519-signed proof of
> every hour that anyone can verify. Built solo for the Cognizant
> Open Agentic Web Challenge. The charities in this demo are
> fictional samples, labelled as such.

## Submission checklist

Only I can do:

- [ ] Decide proxy vs BYOK-first (recommendation: stay BYOK-first;
      ask organizers for a fresh Otari code for the real-model run).
- [ ] Record the video in my own voice from the script above;
      upload public to YouTube.
- [ ] Approve the final Devpost entry before submit.

January timeline:

- [ ] By 4 Jan: real-model run + live page-level conformance from
      outside the build network; fix anything it finds.
- [ ] By 6 Jan: record + upload video; final screenshot check.
- [ ] 8 Jan: fill Devpost from this pack, submit, verify the public
      entry logged-out.
- [ ] 11 Jan 17:00 Lagos: deadline (buffer, not the plan).
