# Eranos volunteer desk template

Give an hour. Keep the proof.

A free, copy-in volunteer desk for your charity's own website. Your site
publishes its open shifts as an agent network other sites can ask (with the
visitor's permission every time), sign-up happens in a window on **your**
site where the volunteer types their own name and phone, and after a shift
you sign an hours record the volunteer keeps and anyone can verify against
your published key. No central platform.

## Add a desk to your site (about 20 minutes)

1. **Copy this folder** into your site (or deploy it as its own site).
2. **Edit `charity.config.json`**: your name, address, contact, colours
   (`skin.css`), and replace the sample seed shifts with your own — or post
   shifts from the staff desk and delete `seedShifts`. Also replace the
   `__CHARITY_*__` placeholders in `index.html`, `volunteer.html` and
   `desk/index.html` with your name/tagline/about/address/origin (the
   Eranos sample charities stamp these at build time; the pages also set
   them from `charity.config.json` at runtime, but the static HTML is what
   link previews and no-JS visitors see).
3. **Generate your signing key**:
   `node scripts/keygen.mjs --charity "Your Charity" --origin https://your-site.example`
   It writes `.well-known/eranos-signing-key.json` (public, publish it) and
   prints env vars. Set them on your host; **never commit the private key**.
   Also set `ERANOS_STAFF_PASSCODE` to a passcode your staff choose.
4. **Deploy.** Two supported paths:
   - **Netlify**: functions in `netlify/functions/`, data in Netlify Blobs,
     headers in `_headers`. Set `ERANOS_STORE=netlify-blobs`.
   - **Vercel**: functions in `api/`, headers/rewrites in `vercel.json`.
     Create a KV store and set `KV_REST_API_URL` / `KV_REST_API_TOKEN`
     (the adapter uses atomic compare-and-set, so two sign-ups cannot both
     take the last place). **Use your own store** — your bookings and
     signed records are yours. (The four fictional Eranos demo charities
     share one free Upstash database because the free plan allows one
     database per account; their state is separated by per-charity keys,
     `eranos-desk:<slug>`. That sharing is a demo cost choice, not the
     pattern for a real charity.)
   Either way the functions are same-origin with your pages, and business
   endpoints send no CORS header.
5. **Post a shift** at `/desk/` (staff passcode), or keep the seed shifts.
6. **Check other sites can call you**:
   `node check_partner.mjs https://your-site.example/your_desk_network --origin https://eranos.example`
   (script from the agentify-website skill in
   cognizant-ai-labs/agentic-web on GitHub).
7. Optionally, open a PR adding your site to that repo's
   `docs/agentic_websites.md`.

## The structured-data contract (how requirement checks stay honest)

A partner agent's answer is text, so Eranos never checks requirements
against words a model transcribed. Instead:

- `GET /api/shifts?from&to&skills` is your desk's **public, structured**
  shift list (CORS `*`; exactly what your Volunteer page shows).
- The volunteer site asks your desk agent first (consent card, discovery),
  then fetches `/api/shifts` itself and runs its deterministic requirement
  check against that. Your requirements travel as data, not prose.
- Sign-up and record collection are bridge writes: they open in a window
  on your origin, only for the exact volunteer-site origin in
  `charity.config.json` (`volunteerOrigin`). Booking codes and signed
  records return as private context (`sly_data`); no model sees them.

## Signed hours records

Ed25519. Your private key lives only in host env vars; your public key is
published at `/.well-known/eranos-signing-key.json`. Records are canonical
JSON (sorted keys, no whitespace) signed as UTF-8, in an envelope
`{record, sig}`. Staff sign from `/desk/` after marking a volunteer
attended; volunteers collect with their booking code and phone digits
(rate-limited). Revoke a key from the staff API if it ever leaks — records
under a revoked key verify as not genuine, and you re-issue.

Honest limits: a record proves your charity signed it, not that the hours
happened; the volunteer name is self-typed at sign-up.

## Local development

    npm test                                   # desk logic, signing, HTTP
    node scripts/keygen.mjs                    # throwaway dev key
    ERANOS_STAFF_PASSCODE=dev node scripts/dev-server.mjs --port 8091

`runtime/` is copied unchanged from the upstream agentify-website skill;
never edit it, `bridge/action-bridge.html`, or `*.network.json` by hand —
change the `.hocon` and rebuild with `build_network.mjs`.

## What you get, measured

The template is the same code running the four fictional sample
charities (labelled, rolling seed shifts) at riverside-foodbank,
paws-shelter, pagemates and commons-garden `.govmind.xyz`. Desk tests
11/11 cover sign-up idempotency, full-shift refusal, 8 concurrent
sign-ups for 1 place → exactly 1 wins, sign/collect/verify, tamper and
revoked-key failure, collect rate limit, and CORS/auth rules. A live
record signed at the Riverside sample desk verified genuine against its
published key, and not genuine after tampering.

## FAQ

**Do I need Eranos's permission or an account?** No. Your desk is yours;
any agent can call it, and volunteers can also just use your Volunteer
page directly.

**What volunteer data do I hold?** Only bookings made on your site
(name/phone typed there). Profiles and requirement checks stay on the
volunteer's device.

**What if my signing key leaks?** Revoke it from the staff API, generate
a new key, re-issue records. Records under a revoked key verify as not
genuine.
