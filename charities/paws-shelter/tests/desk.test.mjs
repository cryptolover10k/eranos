import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { canonicalJson } from "../lib/canonical.mjs";
import { createDesk } from "../lib/desk.mjs";
import { createHandler } from "../lib/http.mjs";
import { generateKeyPair, keyDocument, verifyEnvelope } from "../lib/signing.mjs";
import { FileStore, MemoryStore } from "../lib/store.mjs";

const config = {
  slug: "test-charity",
  name: "Test Charity",
  sample: true,
  origin: "https://test-charity.example",
  address: "1 Test Lane",
  lat: 51.5,
  lng: -0.12,
  contact: "volunteer@test.example",
  bookingPrefix: "TST",
  seedShifts: [
    {
      slug: "kitchen-prep", title: "Saturday kitchen prep", description: "Prep.",
      weekday: 6, startTime: "09:00", endTime: "12:00", spots: 1,
      skills: ["cooking"],
      requirements: [{ type: "min_age", value: 18, label: "18 or over" }],
    },
  ],
};

function makeDesk(store = new MemoryStore(), now) {
  const keys = generateKeyPair();
  const env = {
    ERANOS_SIGNING_PRIVATE_KEY: keys.privateKeyPkcs8,
    ERANOS_SIGNING_PUBLIC_KEY: keys.publicKeyRaw,
    ERANOS_SIGNING_KID: "2026-12",
    ERANOS_STAFF_PASSCODE: "test-passcode",
  };
  return { desk: createDesk({ store, config, env, ...(now ? { now } : {}) }), env, keys };
}

test("canonical JSON is key-order independent and stable", () => {
  assert.equal(canonicalJson({ b: 1, a: { d: [2, 3], c: "x" } }), '{"a":{"c":"x","d":[2,3]},"b":1}');
  assert.equal(canonicalJson({ hours: 3.0 }), '{"hours":3}');
});

test("seed shifts materialise two weekly cycles in the future with public fields", async () => {
  const { desk } = makeDesk();
  const out = await desk.listShifts();
  assert.equal(out.shifts.length, 2);
  assert.equal(new Date(out.shifts[1].start) - new Date(out.shifts[0].start), 7 * 86400_000);
  assert.ok(new Date(out.shifts[0].end) > new Date());
  assert.equal(out.shifts[0].placesLeft, 1);
  assert.equal(out.sample, true);
});

test("sign-up is idempotent on requestId and refuses when full", async () => {
  const { desk } = makeDesk();
  const [shift] = (await desk.listShifts()).shifts;
  const a = await desk.signUp({ shiftId: shift.id, name: "Ada Okafor", phone: "07700900123", requestId: "req-1" });
  assert.equal(a.ok, true);
  const again = await desk.signUp({ shiftId: shift.id, name: "Ada Okafor", phone: "07700900123", requestId: "req-1" });
  assert.equal(again.ok, true);
  assert.equal(again.bookingId, a.bookingId);
  assert.equal(again.duplicate, true);
  const other = await desk.signUp({ shiftId: shift.id, name: "Ben", phone: "07700900456", requestId: "req-2" });
  assert.equal(other.ok, false);
  assert.match(other.reason, /full/);
  const state = await desk.staffState();
  assert.equal(state.bookings.length, 1);
});

test("concurrent sign-ups cannot both take the last spot (file store)", async () => {
  const dir = await mkdtemp(join(tmpdir(), "eranos-"));
  const { desk } = makeDesk(new FileStore(join(dir, "state.json")));
  const [shift] = (await desk.listShifts()).shifts;
  const results = await Promise.all(
    Array.from({ length: 8 }, (_, i) =>
      desk.signUp({ shiftId: shift.id, name: `V${i}`, phone: "07700900123", requestId: `req-${i}` })),
  );
  assert.equal(results.filter((r) => r.ok).length, 1);
});

test("sign, collect, verify round-trip; tamper and revoke fail", async () => {
  const { desk, keys } = makeDesk();
  const [shift] = (await desk.listShifts()).shifts;
  const booked = await desk.signUp({ shiftId: shift.id, name: "Ada Okafor", phone: "07700900123", requestId: "req-1" });
  const early = await desk.staffSignRecord(booked.bookingId);
  assert.equal(early.ok, false);
  await desk.staffMark(booked.bookingId, "attended");
  const signed = await desk.staffSignRecord(booked.bookingId);
  assert.equal(signed.ok, true);
  assert.equal(signed.envelope.record.hours, 3);

  const collected = await desk.collect({ bookingCode: booked.bookingId, phoneLast4: "0123", ip: "1.2.3.4" });
  assert.equal(collected.ok, true);
  assert.equal(collected.records.length, 1);

  const doc = await desk.signingKeyDocument();
  assert.equal(verifyEnvelope(collected.records[0], doc).status, "genuine");
  // Identity: key doc must name the same origin and charity as the record.
  assert.equal(verifyEnvelope(collected.records[0], { ...doc, origin: "https://impostor.example" }).status, "not_genuine");
  assert.equal(verifyEnvelope(collected.records[0], { ...doc, charity: "Impostor Charity" }).status, "not_genuine");

  const tampered = structuredClone(collected.records[0]);
  tampered.record.hours = 30;
  assert.equal(verifyEnvelope(tampered, doc).status, "not_genuine");

  const tamperedName = structuredClone(collected.records[0]);
  tamperedName.record.volunteer_name = "Ada OkafoR";
  assert.equal(verifyEnvelope(tamperedName, doc).status, "not_genuine");

  await desk.staffRevokeKey("2026-12");
  const revokedDoc = await desk.signingKeyDocument();
  const verdict = verifyEnvelope(collected.records[0], revokedDoc);
  assert.equal(verdict.status, "not_genuine");
  assert.equal(verdict.revoked, true);
  assert.ok(keys.publicKeyRaw);
});

test("collect rate limit: 5 attempts per hour per IP", async () => {
  const { desk } = makeDesk();
  for (let i = 0; i < 5; i++) {
    const out = await desk.collect({ bookingCode: "TST-SH-XXXX", phoneLast4: "9999", ip: "5.6.7.8" });
    assert.equal(out.ok, false);
    assert.notEqual(out.rateLimited, true);
  }
  const sixth = await desk.collect({ bookingCode: "TST-SH-XXXX", phoneLast4: "9999", ip: "5.6.7.8" });
  assert.equal(sixth.rateLimited, true);
  const otherIp = await desk.collect({ bookingCode: "TST-SH-XXXX", phoneLast4: "9999", ip: "9.9.9.9" });
  assert.notEqual(otherIp.rateLimited, true);
});

test("http: CORS only on public reads, staff auth, no CORS on sign-up", async () => {
  const { desk, env } = makeDesk();
  const handle = createHandler({ desk, env });
  const shifts = await handle({ method: "GET", path: "/api/shifts", query: {}, headers: {} });
  assert.equal(shifts.status, 200);
  assert.equal(shifts.headers["access-control-allow-origin"], "*");
  const shift = JSON.parse(shifts.body).shifts[0];

  const signUp = await handle({
    method: "POST", path: "/api/sign-up", headers: {},
    body: { shiftId: shift.id, name: "Ada", phone: "07700900123", requestId: "r1" },
  });
  assert.equal(signUp.status, 200);
  assert.equal(signUp.headers["access-control-allow-origin"], undefined);

  const staffNoAuth = await handle({ method: "GET", path: "/api/staff/state", headers: {} });
  assert.equal(staffNoAuth.status, 401);
  const badLogin = await handle({ method: "POST", path: "/api/staff/login", headers: {}, body: { passcode: "wrong" } });
  assert.equal(badLogin.status, 401);
  const login = await handle({ method: "POST", path: "/api/staff/login", headers: {}, body: { passcode: "test-passcode" } });
  assert.equal(login.status, 200);
  const cookie = login.headers["set-cookie"].split(";")[0];
  const staff = await handle({ method: "GET", path: "/api/staff/state", headers: { cookie } });
  assert.equal(staff.status, 200);
  assert.equal(JSON.parse(staff.body).bookings.length, 1);

  const keyDoc = await handle({ method: "GET", path: "/.well-known/eranos-signing-key.json", headers: {} });
  assert.equal(keyDoc.status, 200);
  assert.equal(keyDoc.headers["access-control-allow-origin"], "*");
  assert.equal(JSON.parse(keyDoc.body).keys[0].alg, "Ed25519");
});

test("key document shape matches spec §3.3", () => {
  const keys = generateKeyPair();
  const doc = keyDocument({ charity: "X", origin: "https://x.example", kid: "2026-12", publicKeyRaw: keys.publicKeyRaw, validFrom: "2026-12-01" });
  assert.deepEqual(Object.keys(doc).sort(), ["charity", "keys", "origin", "v"]);
  assert.equal(doc.keys[0].revoked_at, null);
});

// Scenario batch 2026-12-26 regressions (docs/scenarios-2026-12-26.md).
test("collect requires exactly 4 phone digits (no empty-string bypass)", async () => {
  const { desk } = makeDesk();
  const shift = (await desk.listShifts()).shifts[0];
  const b = await desk.signUp({ shiftId: shift.id, name: "Ada", phone: "+44 7700 900123", requestId: "r1" });
  for (const phoneLast4 of ["x", "----", "12", ""]) {
    assert.equal((await desk.collect({ bookingCode: b.bookingId, phoneLast4, ip: "1.1.1.1" })).ok, false);
  }
  assert.ok((await desk.collect({ bookingCode: b.bookingId, phoneLast4: "0123", ip: "1.1.1.2" })).ok);
});

test("staff locked when no passcode configured, even with computable token", async () => {
  const { desk, env } = makeDesk();
  delete env.ERANOS_STAFF_PASSCODE;
  const handle = createHandler({ desk, env });
  const { createHmac } = await import("node:crypto");
  const forged = createHmac("sha256", "").update("eranos-staff-session-v1").digest("base64url");
  const out = await handle({ method: "GET", path: "/api/staff/state", headers: { cookie: `eranos_staff=${forged}` } });
  assert.equal(out.status, 401);
});

test("cancelled seed shift does not resurrect; invalid staff input refused", async () => {
  const { desk } = makeDesk();
  const shift = (await desk.listShifts()).shifts[0];
  await desk.staffCancelShift(shift.id);
  assert.equal((await desk.signUp({ shiftId: shift.id, name: "Ada", phone: "07700900123", requestId: "r1" })).ok, false);
  assert.equal((await desk.staffUpsertShift({ title: "X", start: "junk", end: "2026-12-27T12:00:00Z", spots: 2 })).ok, false);
  assert.equal((await desk.signUp({ shiftId: shift.id, name: 42, phone: "07700900123", requestId: "r2" })).ok, false);
});

// Judge-ready polish 2026-12-26 regressions.
test("seed top-up is additive: bookings, filled counts and records survive", async () => {
  let clock = new Date("2026-12-26T08:00:00Z"); // Saturday, before the shift
  const store = new MemoryStore();
  const { desk } = makeDesk(store, () => clock);
  const first = (await desk.listShifts()).shifts[0];
  const booked = await desk.signUp({ shiftId: first.id, name: "Ada", phone: "07700900123", requestId: "r1" });
  assert.ok(booked.ok);
  await desk.staffMark(booked.bookingId, "attended");
  assert.ok((await desk.staffSignRecord(booked.bookingId)).ok);
  // A week later the booked shift is past; the next cycles must top up
  // without wiping the booking/record or duplicating shift ids.
  clock = new Date("2027-01-03T10:00:00Z");
  const out = await desk.listShifts();
  assert.ok(out.shifts.length >= 2 && out.shifts.every((x) => new Date(x.end) > clock));
  const state = await desk.staffState();
  assert.equal(state.bookings.length, 1);
  assert.equal(state.records.length, 1);
  assert.equal(state.shifts.find((x) => x.id === first.id).filled, 1);
  assert.equal(new Set(state.shifts.map((x) => x.id)).size, state.shifts.length);
  // Idempotent: listing again adds nothing.
  const again = await desk.staffState();
  assert.equal(again.shifts.length, state.shifts.length);
});

test("http: HEAD mirrors GET without body; OPTIONS preflight on public reads only", async () => {
  const { desk, env } = makeDesk();
  const handle = createHandler({ desk, env });
  const get = await handle({ method: "GET", path: "/api/shifts", query: {}, headers: {} });
  const head = await handle({ method: "HEAD", path: "/api/shifts", query: {}, headers: {} });
  assert.equal(head.status, 200);
  assert.equal(head.body, "");
  assert.equal(head.headers["access-control-allow-origin"], "*");
  assert.equal(Number(head.headers["content-length"]), Buffer.byteLength(get.body));
  for (const path of ["/api/shifts", "/api/desk-info", "/.well-known/eranos-signing-key.json"]) {
    const opt = await handle({ method: "OPTIONS", path, headers: {} });
    assert.equal(opt.status, 204, path);
    assert.equal(opt.headers["access-control-allow-origin"], "*");
    assert.match(opt.headers["access-control-allow-methods"], /GET/);
  }
  const biz = await handle({ method: "OPTIONS", path: "/api/sign-up", headers: {} });
  assert.equal(biz.status, 404);
  assert.equal(biz.headers["access-control-allow-origin"], undefined);
});

test("window edge: shift starting at window end is not listed", async () => {
  const { desk } = makeDesk();
  const all = await desk.listShifts();
  const s = all.shifts[0];
  const out = await desk.listShifts({ from: new Date(new Date(s.start) - 3600_000).toISOString(), to: s.start });
  assert.ok(!out.shifts.some((x) => x.id === s.id));
});

test("desk rules: no early attended/sign on a real (non-sample) desk", async () => {
  const store = new MemoryStore();
  const keys = generateKeyPair();
  const env = { ERANOS_SIGNING_PRIVATE_KEY: keys.privateKeyPkcs8, ERANOS_SIGNING_PUBLIC_KEY: keys.publicKeyRaw,
    ERANOS_SIGNING_KID: "2026-12", ERANOS_STAFF_PASSCODE: "x" };
  const desk = createDesk({ store, config: { ...config, sample: false }, env });
  const shifts = (await desk.listShifts()).shifts;
  const su = await desk.signUp({ shiftId: shifts[0].id, name: "A", phone: "07000000000", requestId: "r-early" });
  assert.equal(su.ok, true);
  const mark = await desk.staffMark(su.bookingId, "attended");
  assert.equal(mark.ok, false);
  assert.match(mark.reason, /not ended/);
});

test("desk rules: cancelling frees the place once; rebooking retakes it", async () => {
  const { desk } = makeDesk();
  const s = (await desk.listShifts()).shifts[0]; // spots: 1
  const a = await desk.signUp({ shiftId: s.id, name: "A", phone: "07000000001", requestId: "r-a" });
  assert.equal(a.ok, true);
  const full = await desk.signUp({ shiftId: s.id, name: "B", phone: "07000000002", requestId: "r-b" });
  assert.equal(full.ok, false);
  await desk.staffMark(a.bookingId, "cancelled");
  await desk.staffMark(a.bookingId, "cancelled"); // once only
  const b = await desk.signUp({ shiftId: s.id, name: "B", phone: "07000000002", requestId: "r-b2" });
  assert.equal(b.ok, true);
  const back = await desk.staffMark(a.bookingId, "booked");
  assert.equal(back.ok, false); // place given away
});

test("desk rules: staff login limited to 5 wrong passcodes an hour", async () => {
  const { desk, env } = makeDesk();
  const handle = createHandler({ desk, env });
  for (let i = 0; i < 5; i++) {
    const r = await handle({ method: "POST", path: "/api/staff/login", body: { passcode: "wrong" }, headers: {}, ip: "1.2.3.4" });
    assert.equal(r.status, 401);
  }
  const blocked = await handle({ method: "POST", path: "/api/staff/login", body: { passcode: env.ERANOS_STAFF_PASSCODE }, headers: {}, ip: "1.2.3.4" });
  assert.equal(blocked.status, 429);
  const other = await handle({ method: "POST", path: "/api/staff/login", body: { passcode: env.ERANOS_STAFF_PASSCODE }, headers: {}, ip: "5.6.7.8" });
  assert.equal(other.status, 200);
});
