#!/usr/bin/env node
// Eranos scenario batch against the real logic, locally.
// Heavy/adversarial cases run here, never against production; live origins
// get only the light verify-live.mjs smoke. Fixed clock where the code
// accepts one. Exits nonzero while findings remain.
// Run: node scripts/scenarios.mjs
import assert from "node:assert/strict";
import { checkShift, distanceKm, filterTicketsByDistance, sortTickets } from "../volunteer/lib/check.mjs";
import { partnerRequest, requestLeaks, signUpRequest } from "../volunteer/lib/request.mjs";
import { envelopeFromFragment, envelopeToFragment, parseEnvelopes, verifyEnvelope as verifyBrowser } from "../volunteer/lib/verify.mjs";
import { createDesk, materialiseSeed } from "../desk-template/lib/desk.mjs";
import { createHandler } from "../desk-template/lib/http.mjs";
import { generateKeyPair, keyDocument, signRecord, verifyEnvelope } from "../desk-template/lib/signing.mjs";
import { MemoryStore } from "../desk-template/lib/store.mjs";
import { windows } from "../volunteer/lib/windows.mjs";
import { readFileSync } from "node:fs";

const TODAY = new Date("2026-12-26T10:00:00Z"); // Saturday
const results = [];
async function scenario(category, name, fn) {
  try { await fn(); results.push({ category, name, ok: true }); }
  catch (e) { results.push({ category, name, ok: false, error: String(e.message || e).slice(0, 220) }); }
}
const verdict = (profile, req) => checkShift(profile, { requirements: [req] }, TODAY).verdict;

// ---------- checkShift verdict edges (12) ----------
await scenario("verdicts", "18+ meets min_age 18", () => assert.equal(verdict({ ageBand: "18+" }, { type: "min_age", value: 18 }), "meets"));
await scenario("verdicts", "16-17 vs min_age 17 is ask_first, not failed", () => assert.equal(verdict({ ageBand: "16-17" }, { type: "min_age", value: 17 }), "ask_first"));
await scenario("verdicts", "under16 vs min_age 16 doesnt_meet", () => assert.equal(verdict({ ageBand: "under16" }, { type: "min_age", value: 16 }), "doesnt_meet"));
await scenario("verdicts", "missing age band is ask_first", () => assert.equal(verdict({}, { type: "min_age", value: 18 }), "ask_first"));
await scenario("verdicts", "garbage age band is ask_first", () => assert.equal(verdict({ ageBand: "adult" }, { type: "min_age", value: 18 }), "ask_first"));
await scenario("verdicts", "certificate expiring today still meets", () => assert.equal(verdict({ certificates: [{ id: "food-hygiene-l2", validUntil: "2026-12-26" }] }, { type: "certificate", value: "food-hygiene-l2" }), "meets"));
await scenario("verdicts", "certificate expired yesterday doesnt_meet", () => assert.equal(verdict({ certificates: [{ id: "food-hygiene-l2", validUntil: "2026-12-25" }] }, { type: "certificate", value: "food-hygiene-l2" }), "doesnt_meet"));
await scenario("verdicts", "certificate with unparseable expiry is not silently met", () => assert.notEqual(verdict({ certificates: [{ id: "food-hygiene-l2", validUntil: "next year" }] }, { type: "certificate", value: "food-hygiene-l2" }), "meets"));
await scenario("verdicts", "missing certificate is ask_first", () => assert.equal(verdict({ certificates: [] }, { type: "certificate", value: "dbs" }), "ask_first"));
await scenario("verdicts", "lift exactly at need meets; 0.1 under fails", () => {
  assert.equal(verdict({ maxLiftKg: 10 }, { type: "max_lift_kg", value: 10 }), "meets");
  assert.equal(verdict({ maxLiftKg: 9.9 }, { type: "max_lift_kg", value: 10 }), "doesnt_meet");
});
await scenario("verdicts", "failed beats ask when both present", () => assert.equal(
  checkShift({ ageBand: "under16" }, { requirements: [{ type: "min_age", value: 18 }, { type: "induction" }] }, TODAY).verdict, "doesnt_meet"));
await scenario("verdicts", "no requirements meets; unknown type asks", () => {
  assert.equal(checkShift({}, {}, TODAY).verdict, "meets");
  assert.equal(verdict({}, { type: "teleport" }), "ask_first");
});

// ---------- partner-request privacy (6) ----------
await scenario("privacy", "request under 140 chars with max skills", () => {
  const r = partnerRequest({ whenLabel: "Saturday 26 December 09:00-13:00 near home", skills: ["food hygiene level two", "driving licence category b", "first aid at work", "safeguarding adults level"] });
  assert.ok(r.length < 140, `${r.length} chars: ${r}`);
});
await scenario("privacy", "email-shaped skill is dropped", () => {
  const r = partnerRequest({ whenLabel: "Sat", skills: ["francis@example.com", "cooking"] });
  assert.ok(!r.includes("@"), r);
});
await scenario("privacy", "phone-shaped skill is dropped", () => {
  const r = partnerRequest({ whenLabel: "Sat", skills: ["+234 801 234 5678", "cooking"] });
  assert.deepEqual(requestLeaks(r, ["+234 801 234 5678"]), []);
});
await scenario("privacy", "requestLeaks catches name, email, phone in text", () => {
  assert.ok(requestLeaks("Shifts for Christian John?", ["Christian John"]).length);
  assert.ok(requestLeaks("mail a@b.co", []).length);
  assert.ok(requestLeaks("call 08012345678", []).length);
});
await scenario("privacy", "requestLeaks does not flag dates/times", () => {
  assert.deepEqual(requestLeaks("Open shifts Sat 26 Dec 09:00-13:00? Skills: cooking", []), []);
});
await scenario("privacy", "signUpRequest strips hostile shift id", () => {
  const r = signUpRequest("x; DROP TABLE-- francis@example.com");
  assert.ok(!r.includes("@") && !r.includes(";"), r);
});

// ---------- desk: sign-up / collect / staff (16) ----------
function makeDesk(overrides = {}) {
  const keys = generateKeyPair();
  const env = {
    ERANOS_SIGNING_PRIVATE_KEY: keys.privateKeyPkcs8,
    ERANOS_SIGNING_PUBLIC_KEY: keys.publicKeyRaw,
    ERANOS_SIGNING_KID: "2026-12",
    ERANOS_SIGNING_VALID_FROM: "2026-12-20",
    ERANOS_STAFF_PASSCODE: "test-passcode",
    ...(overrides.env || {}),
  };
  const config = {
    slug: "test-charity", name: "Test Charity", sample: true,
    origin: "https://test-charity.example", address: "1 Test Lane",
    lat: 51.5, lng: -0.12, contact: "v@test.example", bookingPrefix: "TST",
    seedShifts: [{ slug: "kitchen-prep", title: "Saturday kitchen prep", description: "Prep.",
      weekday: 6, startTime: "09:00", endTime: "12:00", spots: 1, skills: ["cooking"],
      requirements: [{ type: "min_age", value: 18, label: "18 or over" }] }],
    ...(overrides.config || {}),
  };
  let clock = overrides.clock || new Date("2026-12-26T08:00:00Z"); // Sat, before shift
  const desk = createDesk({ store: new MemoryStore(), config, env, now: () => clock });
  return { desk, env, keys, config, setClock: (d) => { clock = d; } };
}
async function firstShift(desk) { return (await desk.listShifts()).shifts[0]; }
async function signedBooking(desk) {
  const s = await firstShift(desk);
  const b = await desk.signUp({ shiftId: s.id, name: "Test Volunteer", phone: "+44 7700 900123", requestId: "r1" });
  await desk.staffMark(b.bookingId, "attended");
  const signed = await desk.staffSignRecord(b.bookingId);
  return { booking: b, signed };
}

await scenario("desk", "sign-up happy path + placesLeft drops", async () => {
  const { desk } = makeDesk(); const s = await firstShift(desk);
  const out = await desk.signUp({ shiftId: s.id, name: "A B", phone: "07700900123", requestId: "r1" });
  assert.ok(out.ok && out.bookingId.startsWith("TST-SH-"));
  const state = await desk.staffState();
  assert.equal(state.shifts.find((x) => x.id === s.id).placesLeft, 0);
});
await scenario("desk", "same requestId twice = one booking (idempotent)", async () => {
  const { desk } = makeDesk(); const s = await firstShift(desk);
  const a = await desk.signUp({ shiftId: s.id, name: "A B", phone: "07700900123", requestId: "r1" });
  const b = await desk.signUp({ shiftId: s.id, name: "A B", phone: "07700900123", requestId: "r1" });
  assert.ok(b.duplicate && a.bookingId === b.bookingId);
});
await scenario("desk", "8 concurrent sign-ups for 1 place: exactly 1 wins", async () => {
  const { desk } = makeDesk(); const s = await firstShift(desk);
  const outs = await Promise.all(Array.from({ length: 8 }, (_, i) =>
    desk.signUp({ shiftId: s.id, name: `V${i}`, phone: "07700900123", requestId: `r${i}` })));
  assert.equal(outs.filter((o) => o.ok).length, 1);
});
await scenario("desk", "full shift refusal says full", async () => {
  const { desk } = makeDesk(); const s = await firstShift(desk);
  await desk.signUp({ shiftId: s.id, name: "A", phone: "07700900123", requestId: "r1" });
  const out = await desk.signUp({ shiftId: s.id, name: "B", phone: "07700900124", requestId: "r2" });
  assert.ok(!out.ok && /full/i.test(out.reason));
});
await scenario("desk", "sign-up validation: missing/blank/non-string fields refused cleanly", async () => {
  const { desk } = makeDesk(); const s = await firstShift(desk);
  for (const bad of [
    { shiftId: s.id, name: "  ", phone: "07700900123", requestId: "r" },
    { shiftId: s.id, name: "A", phone: "", requestId: "r" },
    { shiftId: s.id, name: 42, phone: "07700900123", requestId: "r" },
    { shiftId: s.id, name: "A", phone: 7700900123, requestId: "r" },
    { name: "A", phone: "07700900123", requestId: "r" },
  ]) assert.equal((await desk.signUp(bad)).ok, false, JSON.stringify(bad));
});
await scenario("desk", "sign-up for unknown/cancelled/past shift refused", async () => {
  const { desk } = makeDesk(); const s = await firstShift(desk);
  assert.equal((await desk.signUp({ shiftId: "nope", name: "A", phone: "07700900123", requestId: "r1" })).ok, false);
  await desk.staffCancelShift(s.id);
  assert.equal((await desk.signUp({ shiftId: s.id, name: "A", phone: "07700900123", requestId: "r2" })).ok, false);
});
await scenario("desk", "collect with correct code+last4 returns envelope", async () => {
  const { desk } = makeDesk(); const { booking } = await signedBooking(desk);
  const out = await desk.collect({ bookingCode: booking.bookingId.toLowerCase(), phoneLast4: "0123", ip: "1.2.3.4" });
  assert.ok(out.ok && out.records.length === 1);
});
await scenario("desk", "collect wrong phone / wrong code refused, same message", async () => {
  const { desk } = makeDesk(); const { booking } = await signedBooking(desk);
  const a = await desk.collect({ bookingCode: booking.bookingId, phoneLast4: "9999", ip: "1.2.3.4" });
  const b = await desk.collect({ bookingCode: "TST-SH-XXXX", phoneLast4: "0123", ip: "1.2.3.4" });
  assert.ok(!a.ok && !b.ok && a.reason === b.reason);
});
await scenario("desk", "collect phone check cannot be bypassed with non-digits", async () => {
  const { desk } = makeDesk(); const { booking } = await signedBooking(desk);
  for (const last4 of ["x", "----", "  ", "12"]) {
    const out = await desk.collect({ bookingCode: booking.bookingId, phoneLast4: last4, ip: `9.9.9.${last4.length}` });
    assert.equal(out.ok, false, `phoneLast4=${JSON.stringify(last4)} must not collect`);
  }
});
await scenario("desk", "collect rate limit: 6th attempt in an hour refused", async () => {
  const { desk } = makeDesk(); await signedBooking(desk);
  let last;
  for (let i = 0; i < 6; i++) last = await desk.collect({ bookingCode: "TST-SH-XXXX", phoneLast4: "0123", ip: "5.5.5.5" });
  assert.ok(last.rateLimited);
});
await scenario("desk", "collect rate limit is per-IP and window expires", async () => {
  const { desk, setClock } = makeDesk(); const { booking } = await signedBooking(desk);
  for (let i = 0; i < 5; i++) await desk.collect({ bookingCode: "TST-SH-XXXX", phoneLast4: "0123", ip: "5.5.5.5" });
  assert.ok((await desk.collect({ bookingCode: booking.bookingId, phoneLast4: "0123", ip: "6.6.6.6" })).ok);
  setClock(new Date("2026-12-26T09:30:00Z"));
  assert.ok((await desk.collect({ bookingCode: booking.bookingId, phoneLast4: "0123", ip: "5.5.5.5" })).ok);
});
await scenario("desk", "sign before attended refused; double-sign refused", async () => {
  const { desk } = makeDesk(); const s = await firstShift(desk);
  const b = await desk.signUp({ shiftId: s.id, name: "A", phone: "07700900123", requestId: "r1" });
  assert.equal((await desk.staffSignRecord(b.bookingId)).ok, false);
  await desk.staffMark(b.bookingId, "attended");
  assert.ok((await desk.staffSignRecord(b.bookingId)).ok);
  assert.equal((await desk.staffSignRecord(b.bookingId)).ok, false);
  assert.equal((await desk.staffMark(b.bookingId, "no_show")).ok, false);
});
await scenario("desk", "hours override must be a sane positive number", async () => {
  for (const hours of [-2, 0, 999, "three", NaN]) {
    const { desk } = makeDesk(); const s = await firstShift(desk);
    const b = await desk.signUp({ shiftId: s.id, name: "A", phone: "07700900123", requestId: "r1" });
    await desk.staffMark(b.bookingId, "attended");
    assert.equal((await desk.staffSignRecord(b.bookingId, hours)).ok, false, `hours=${hours}`);
  }
});
await scenario("desk", "staff upsert rejects invalid shift (bad dates/spots/status)", async () => {
  const { desk } = makeDesk();
  for (const shift of [
    { title: "X", start: "not-a-date", end: "2026-12-27T12:00:00Z", spots: 2 },
    { title: "X", start: "2026-12-27T12:00:00Z", end: "2026-12-27T09:00:00Z", spots: 2 },
    { title: "X", start: "2026-12-27T09:00:00Z", end: "2026-12-27T12:00:00Z", spots: -3 },
    { title: "X", start: "2026-12-27T09:00:00Z", end: "2026-12-27T12:00:00Z", spots: 2, status: "banana" },
  ]) assert.equal((await desk.staffUpsertShift(shift)).ok, false, JSON.stringify(shift));
});
await scenario("desk", "seed rolls forward: after shift passes, next week materialises", async () => {
  const { desk, setClock } = makeDesk();
  const first = await firstShift(desk);
  setClock(new Date("2026-12-27T10:00:00Z")); // Sunday, after Saturday shift
  const next = await firstShift(desk);
  assert.ok(next && next.id !== first.id && new Date(next.end) > new Date("2026-12-27T10:00:00Z"));
});
await scenario("desk", "seed materialise: overnight shift ends next day; sample labelled", () => {
  const [s] = materialiseSeed({ address: "x", lat: 0, lng: 0, seedShifts: [
    { slug: "night", title: "Night", weekday: 6, startTime: "22:00", endTime: "02:00", spots: 2 }] },
    new Date("2026-12-26T08:00:00Z"));
  assert.ok(new Date(s.end) > new Date(s.start) && s.sample === true);
});

// ---------- signing / verify (10) ----------
function signedEnvelope() {
  const keys = generateKeyPair();
  const record = { v: 1, record_id: "TST-R-AAAA", charity_origin: "https://test-charity.example",
    charity_name: "Test Charity", volunteer_name: "Test Volunteer", shift_title: "Kitchen prep",
    date: "2026-12-26", hours: 3, issued_at: "2026-12-26T12:05:00Z", kid: "2026-12" };
  const envelope = signRecord(record, keys.privateKeyPkcs8);
  const doc = keyDocument({ charity: "Test Charity", origin: record.charity_origin, kid: "2026-12",
    publicKeyRaw: keys.publicKeyRaw, validFrom: "2026-12-20" });
  return { keys, record, envelope, doc };
}
await scenario("signing", "valid envelope: desk genuine, browser amber for unknown website", async () => {
  const { envelope, doc } = signedEnvelope();
  assert.equal(verifyEnvelope(envelope, doc).status, "genuine");
  // test-charity.example is not a known desk: valid signature, amber result,
  // never presented as the claimed charity (item 1 impostor fix).
  const browser = await verifyBrowser(envelope, doc);
  assert.equal(browser.status, "unknown_website");
  assert.match(browser.headline, /Eranos does not know this website/);
});
await scenario("signing", "tampered hours/name/date each fail", () => {
  const { envelope, doc } = signedEnvelope();
  for (const patch of [{ hours: 30 }, { volunteer_name: "Someone Else" }, { date: "2026-12-25" }]) {
    const t = { ...envelope, record: { ...envelope.record, ...patch } };
    assert.equal(verifyEnvelope(t, doc).status, "not_genuine", JSON.stringify(patch));
  }
});
await scenario("signing", "unknown kid is not genuine / unknown_key", async () => {
  const { envelope, doc } = signedEnvelope();
  const t = { ...envelope, record: { ...envelope.record, kid: "2099-01" } };
  assert.equal(verifyEnvelope(t, doc).status, "not_genuine");
  assert.equal((await verifyBrowser(t, doc)).status, "unknown_key");
});
await scenario("signing", "revoked key: records no longer trusted", async () => {
  const { envelope, doc } = signedEnvelope();
  doc.keys[0].revoked_at = "2026-12-27T00:00:00Z";
  assert.equal(verifyEnvelope(envelope, doc).status, "not_genuine");
  assert.equal((await verifyBrowser(envelope, doc)).status, "not_genuine");
});
await scenario("signing", "issued before valid_from fails", () => {
  const { envelope, doc } = signedEnvelope();
  doc.keys[0].valid_from = "2027-01-01";
  assert.equal(verifyEnvelope(envelope, doc).status, "not_genuine");
});
await scenario("signing", "missing key doc is cant_check, never a guess", async () => {
  const { envelope } = signedEnvelope();
  assert.equal(verifyEnvelope(envelope, null).status, "cant_check");
  assert.equal((await verifyBrowser(envelope, null)).status, "cant_check");
});
await scenario("signing", "malformed envelopes refused without throwing", async () => {
  const { doc } = signedEnvelope();
  for (const bad of [null, {}, { record: {} }, { record: { kid: "2026-12" }, sig: 42 }, "x"]) {
    assert.equal(verifyEnvelope(bad, doc).status, "not_genuine");
    assert.equal((await verifyBrowser(bad, doc)).status, "not_genuine");
  }
});
await scenario("signing", "fragment round-trip; malformed fragment -> null", () => {
  const { envelope } = signedEnvelope();
  assert.deepEqual(envelopeFromFragment(envelopeToFragment(envelope)), envelope);
  assert.equal(envelopeFromFragment("#r=!!!not-base64!!!"), null);
  assert.equal(envelopeFromFragment(""), null);
});
await scenario("signing", "parseEnvelopes filters junk, accepts array", () => {
  const { envelope } = signedEnvelope();
  assert.equal(parseEnvelopes(JSON.stringify([envelope, { junk: 1 }, null])).length, 1);
  assert.equal(parseEnvelopes(JSON.stringify(envelope)).length, 1);
});
await scenario("signing", "key document shape: kid/alg/32-byte key", async () => {
  const { desk } = makeDesk();
  const doc = await desk.signingKeyDocument();
  assert.equal(doc.keys[0].alg, "Ed25519");
  assert.equal(Buffer.from(doc.keys[0].x, "base64url").length, 32);
});

// ---------- HTTP: CORS / auth / malformed (6) ----------
await scenario("http", "public endpoints send CORS *; business endpoints send none", async () => {
  const { desk, env } = makeDesk(); const handle = createHandler({ desk, env });
  for (const path of ["/api/shifts", "/api/desk-info", "/.well-known/eranos-signing-key.json"]) {
    const out = await handle({ method: "GET", path });
    assert.equal(out.headers["access-control-allow-origin"], "*", path);
  }
  for (const path of ["/api/sign-up", "/api/collect"]) {
    const out = await handle({ method: "POST", path, body: {} });
    assert.equal(out.headers["access-control-allow-origin"], undefined, path);
  }
});
await scenario("http", "staff endpoints 401 without cookie; wrong passcode 401", async () => {
  const { desk, env } = makeDesk(); const handle = createHandler({ desk, env });
  assert.equal((await handle({ method: "GET", path: "/api/staff/state" })).status, 401);
  assert.equal((await handle({ method: "POST", path: "/api/staff/login", body: { passcode: "wrong" } })).status, 401);
  assert.equal((await handle({ method: "POST", path: "/api/staff/login", body: {} })).status, 401);
});
await scenario("http", "staff login sets HttpOnly cookie; cookie unlocks state", async () => {
  const { desk, env } = makeDesk(); const handle = createHandler({ desk, env });
  const login = await handle({ method: "POST", path: "/api/staff/login", body: { passcode: "test-passcode" } });
  assert.equal(login.status, 200);
  assert.match(login.headers["set-cookie"], /HttpOnly/);
  const cookie = login.headers["set-cookie"].split(";")[0];
  assert.equal((await handle({ method: "GET", path: "/api/staff/state", headers: { cookie } })).status, 200);
  assert.equal((await handle({ method: "GET", path: "/api/staff/state", headers: { cookie: "eranos_staff=forged" } })).status, 401);
});
await scenario("http", "no staff passcode configured = staff locked, forged known token rejected", async () => {
  const { desk, env } = makeDesk({ env: { ERANOS_STAFF_PASSCODE: undefined } });
  const handle = createHandler({ desk, env });
  // Token an attacker can compute when the secret is empty:
  const { createHmac } = await import("node:crypto");
  const forged = createHmac("sha256", "").update("eranos-staff-session-v1").digest("base64url");
  const out = await handle({ method: "GET", path: "/api/staff/state", headers: { cookie: `eranos_staff=${forged}` } });
  assert.equal(out.status, 401);
});
await scenario("http", "malformed bodies/unknown routes get clean JSON errors", async () => {
  const { desk, env } = makeDesk(); const handle = createHandler({ desk, env });
  for (const req of [
    { method: "POST", path: "/api/sign-up", body: null },
    { method: "POST", path: "/api/collect", body: { bookingCode: 42, phoneLast4: [] } },
    { method: "GET", path: "/api/nope" },
    { method: "DELETE", path: "/api/shifts" },
  ]) {
    const out = await handle(req);
    assert.ok(out.status >= 400 && out.status < 500, `${req.method} ${req.path} -> ${out.status}`);
    assert.doesNotThrow(() => JSON.parse(out.body));
  }
});
await scenario("http", "shifts filter by skills/from/to; invalid dates do not crash", async () => {
  const { desk } = makeDesk();
  assert.equal((await desk.listShifts({ skills: ["cooking"] })).shifts.length, 2); // two seed cycles
  assert.equal((await desk.listShifts({ skills: ["driving"] })).shifts.length, 0);
  assert.ok(Array.isArray((await desk.listShifts({ from: "garbage", to: "garbage" })).shifts));
});

// ---------- misc pure logic (2) ----------
await scenario("misc", "sortTickets: verdict order then start time", () => {
  const t = [
    { verdict: "doesnt_meet", shift: { start: "2026-12-26T09:00:00Z" } },
    { verdict: "meets", shift: { start: "2026-12-27T09:00:00Z" } },
    { verdict: "meets", shift: { start: "2026-12-26T09:00:00Z" } },
    { verdict: "ask_first", shift: { start: "2026-12-26T08:00:00Z" } },
  ];
  assert.deepEqual(sortTickets(t).map((x) => x.verdict), ["meets", "meets", "ask_first", "doesnt_meet"]);
});
await scenario("misc", "distanceKm: same point 0, antipode finite, junk null", () => {
  assert.equal(distanceKm({ lat: 51.5, lng: -0.12 }, { lat: 51.5, lng: -0.12 }), 0);
  const anti = distanceKm({ lat: 0, lng: 0 }, { lat: 0, lng: 180 });
  assert.ok(Number.isFinite(anti) && anti > 19000, String(anti));
  assert.equal(distanceKm(null, { lat: 0, lng: 0 }), null);
});

// ---------- judge-ready polish 2026-12-26 (4) ----------
await scenario("polish", "default window (next Sat morning) has shifts at each charity, any weekday, aged state", async () => {
  const charities = JSON.parse(readFileSync(new URL("./charities.json", import.meta.url), "utf8"));
  // 2026-12-27 is a Sunday; walk all seven weekdays at 10:00 local. Each
  // desk is first seeded 6 days earlier (the live-KV ageing that emptied
  // the default window), then read on the day itself.
  for (let offset = 0; offset < 7; offset++) {
    const day = new Date(2026, 11, 27 + offset, 10, 0, 0);
    const w = windows(day)[0];
    assert.equal(w.id, "sat-morning");
    for (const c of charities) {
      let clock = new Date(day.getTime() - 6 * 86400_000);
      const config = { ...c, sample: true, origin: `https://${c.slug}.govmind.xyz` };
      const desk = createDesk({ store: new MemoryStore(), config, env: {}, now: () => clock });
      await desk.listShifts(); // materialise as the aged live state did
      clock = day;
      const out = await desk.listShifts({ from: w.from, to: w.to });
      assert.ok(out.shifts.length >= 1,
        `${c.slug} on ${day.toDateString()} window ${w.whenLabel}: ${out.shifts.length} shifts`);
    }
  }
});
await scenario("polish", "seed top-up preserves bookings/records/filled and never duplicates ids", async () => {
  const { desk, setClock } = makeDesk();
  const s = await firstShift(desk);
  const b = await desk.signUp({ shiftId: s.id, name: "A B", phone: "07700900123", requestId: "r1" });
  await desk.staffMark(b.bookingId, "attended");
  assert.ok((await desk.staffSignRecord(b.bookingId)).ok);
  setClock(new Date("2027-01-05T10:00:00Z")); // booked shift long past
  await desk.listShifts();
  const state = await desk.staffState();
  assert.equal(state.bookings.length, 1);
  assert.equal(state.records.length, 1);
  assert.equal(state.shifts.find((x) => x.id === s.id).filled, 1);
  assert.equal(new Set(state.shifts.map((x) => x.id)).size, state.shifts.length);
});
await scenario("polish", "HEAD mirrors GET bodyless; OPTIONS 204+CORS on public reads, 404/no-CORS on business", async () => {
  const { desk, env } = makeDesk();
  const handle = createHandler({ desk, env });
  const head = await handle({ method: "HEAD", path: "/api/shifts", query: {}, headers: {} });
  assert.equal(head.status, 200); assert.equal(head.body, "");
  assert.equal(head.headers["access-control-allow-origin"], "*");
  for (const path of ["/api/shifts", "/api/desk-info", "/.well-known/eranos-signing-key.json"]) {
    const opt = await handle({ method: "OPTIONS", path, headers: {} });
    assert.equal(opt.status, 204, path);
    assert.equal(opt.headers["access-control-allow-origin"], "*");
  }
  const biz = await handle({ method: "OPTIONS", path: "/api/collect", headers: {} });
  assert.equal(biz.status, 404);
  assert.equal(biz.headers["access-control-allow-origin"], undefined);
});
await scenario("polish", "charity static HTML is stamped per charity (title/name/tagline/meta/OG, no placeholders)", () => {
  const charities = JSON.parse(readFileSync(new URL("./charities.json", import.meta.url), "utf8"));
  for (const c of charities) {
    const html = readFileSync(new URL(`../charities/${c.slug}/index.html`, import.meta.url), "utf8");
    assert.ok(html.includes(`<title>${c.name} — Volunteer</title>`), c.slug);
    assert.ok(html.includes(c.tagline) && html.includes('property="og:title"'), c.slug);
    assert.ok(html.includes('name="description"'), c.slug);
    assert.ok(!html.includes("__CHARITY_"), c.slug);
  }
});

// ---------- first-visit polish round 2, 2026-12-26 (2) ----------
await scenario("polish", "default window has shifts at each charity for visitor offsets -8..+14", async () => {
  const charities = JSON.parse(readFileSync(new URL("./charities.json", import.meta.url), "utf8"));
  // Visitor's local clock reads Wednesday 10:00 at each offset; the desk
  // clock is the same instant (desks materialise seeds in UTC). The
  // UTC-anchored default window must return shifts everywhere — anchored
  // to the visitor, UTC-8 asked for 17:00-21:00 UTC and got nothing.
  for (let offset = -8; offset <= 14; offset++) {
    const instant = new Date(Date.UTC(2026, 11, 30, 10 - offset, 0, 0));
    const w = windows(instant)[0];
    assert.equal(w.from, "2027-01-02T09:00:00.000Z", `offset ${offset}`);
    for (const c of charities) {
      const config = { ...c, sample: true, origin: `https://${c.slug}.govmind.xyz` };
      const desk = createDesk({ store: new MemoryStore(), config, env: {}, now: () => instant });
      const out = await desk.listShifts({ from: w.from, to: w.to });
      assert.ok(out.shifts.length >= 1,
        `${c.slug} at visitor offset ${offset}: ${out.shifts.length} shifts in ${w.from}..${w.to}`);
    }
  }
});
await scenario("polish", "distance slot filters tickets on-device; unknown distance kept", () => {
  const home = { lat: 51.512, lng: -0.118 }; // Riverside
  const mk = (id, lat, lng) => ({ shift: { id, lat, lng }, distanceKm: distanceKm(home, { lat, lng }) });
  const tickets = [mk("riverside", 51.512, -0.118), mk("paws", 51.53, -0.1),
    mk("pagemates", 51.52, -0.09), { shift: { id: "unknown" }, distanceKm: null }];
  const one = filterTicketsByDistance(tickets, 1);
  assert.deepEqual(one.kept.map((t) => t.shift.id), ["riverside", "unknown"]);
  assert.deepEqual(one.dropped.map((t) => t.shift.id), ["paws", "pagemates"]);
  assert.equal(filterTicketsByDistance(tickets, 10).kept.length, 4);
});

// ---------- report ----------
const byCat = {};
for (const r of results) {
  byCat[r.category] ||= { pass: 0, fail: 0 };
  byCat[r.category][r.ok ? "pass" : "fail"]++;
}
const pass = results.filter((r) => r.ok).length;
console.log(`Eranos scenarios: ${pass}/${results.length} pass`);
for (const [cat, c] of Object.entries(byCat)) console.log(`  ${cat}: ${c.pass}/${c.pass + c.fail}`);
for (const r of results.filter((r) => !r.ok)) console.log(`FAIL [${r.category}] ${r.name} — ${r.error}`);
process.exit(pass === results.length ? 0 : 1);
