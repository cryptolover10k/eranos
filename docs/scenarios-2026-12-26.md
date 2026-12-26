# Eranos scenario batch — 26 December 2026

I ran 52 scenarios against Eranos's real logic locally
(`node scripts/scenarios.mjs`), to check whether it works for what it is
built for: consent-first shift search with a private profile, sign-up on
the charity's own origin, and signed hours anyone can verify. Heavy and
adversarial cases ran locally only; production got no load. Fixed clock
where the code accepts one; no real keys, accounts, or funds touched.

**Before fixes: 44/52 pass.**

| Category | Pass |
|---|---|
| Requirement verdicts (`checkShift`) | 11/12 |
| Partner-request privacy | 6/6 |
| Desk sign-up / collect / staff | 10/16 |
| Signing and verification | 10/10 |
| HTTP CORS / auth / malformed input | 5/6 |
| Sorting and distance | 2/2 |

## Findings (one line each)

1. **Collect phone check bypassable** — `phoneLast4: "x"` strips to an
   empty string, and every phone number ends with `""`, so a booking code
   alone collected the records. The last-4 check must require 4 digits.
2. **Staff desk unlocked when no passcode is configured** — the session
   token is an HMAC keyed by the passcode; with no passcode set the secret
   is empty and the token is computable by anyone. A desk that has not set
   a passcode yet must stay locked. (The four live demo charities have
   passcodes set; this bites a fresh desk-template install.)
3. **Cancelling (or filling) the last seed shift resurrects it** — the
   rolling-seed check only looked for a future *open* shift, so cancelling
   the sample shift immediately re-materialised it, same id, open again.
4. **Certificate with an unparseable expiry counted as met** — a profile
   entry like `validUntil: "next year"` silently passed the check instead
   of asking.
5. **Sign-up crashed on non-string fields** — `name: 42` threw instead of
   returning the clean refusal.
6. **Staff could sign absurd hours** — negative, zero, 999, or non-numeric
   `hours` overrides were signed as-is.
7. **Staff could post invalid shifts** — unparseable dates, end before
   start, negative spots, and unknown statuses were accepted.
8. **Harness expectation corrected (not a product bug)** — after the last
   place fills, the filled shift leaves the public list and the weekly
   seed's next occurrence appears; my scenario asserted `placesLeft` on
   the wrong shift. The scenario now checks the filled count directly.
   Whether a filled sample shift should immediately show next week's
   occurrence is a design choice, flagged rather than changed silently.

## Passing observations

- Privacy held everywhere: partner requests stay under 140 characters,
  email/phone-shaped skills are dropped, and the leak guard catches names,
  emails, and phone numbers without flagging dates or times.
- Idempotency and the concurrent last place held: 8 simultaneous sign-ups
  for 1 place produced exactly 1 booking.
- Signing held: tampered hours/name/date, unknown key, revoked key, and
  issued-before-valid all fail; a missing key document is `cant_check`,
  never a guess. Node and browser verifiers agree.
- CORS held: public endpoints send `*`, business endpoints send nothing.
- Collect rate limiting is per-IP and the window expires.

## What this batch does not cover

A real model request (no Otari credit yet; judges supply their own key),
the bridge write windows end-to-end from a second origin (covered by the
phase 3 local e2e), and live KV atomicity under concurrency (proven
locally on the file/memory store; the KV adapter is Lua compare-and-set).

## After fixes

Fixes for findings 1–7 and the harness correction for 8 are in the commits
following this document. Final counts are recorded in `BUILD_LOG.md` and
the README measured table.
