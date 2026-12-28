import assert from "node:assert/strict";
import test from "node:test";
import { checkShift, distanceKm, filterTicketsByDistance, groupTickets, inWindow, sortTickets } from "../lib/check.mjs";
import { collectRequest, partnerRequest, requestLeaks, signUpRequest } from "../lib/request.mjs";
import { windows } from "../lib/windows.mjs";

const TODAY = new Date("2026-12-20T12:00:00Z");
const shift = (requirements) => ({ id: "s1", start: "2026-12-26T09:00:00Z", requirements });
const adult = { ageBand: "18+", certificates: [{ id: "food_hygiene_l2", validUntil: "2027-06-01" }],
  maxLiftKg: 10, languages: ["en", "yo"], skills: ["cooking"] };

test("meets: every requirement satisfied, note does not block", () => {
  const r = checkShift(adult, shift([
    { type: "min_age", value: 18, label: "18 or over" },
    { type: "certificate", value: "food_hygiene_l2", label: "Food hygiene level 2" },
    { type: "note", value: "closed_toe_shoes", label: "Bring closed-toe shoes" },
  ]), TODAY);
  assert.equal(r.verdict, "meets");
  assert.deepEqual(r.checks.map((c) => c.status), ["met", "met", "note"]);
});

test("doesnt_meet: lift clearly failed (spec §3.2 example)", () => {
  const r = checkShift(adult, shift([{ type: "max_lift_kg", value: 20, label: "Lift 20 kg" }]), TODAY);
  assert.equal(r.verdict, "doesnt_meet");
  assert.match(r.checks[0].detail, /up to 10 kg/);
});

test("ask_first: induction on the day", () => {
  const r = checkShift(adult, shift([{ type: "induction", value: "on_day", label: "Induction" }]), TODAY);
  assert.equal(r.verdict, "ask_first");
});

test("ask_first: unknown requirement type", () => {
  const r = checkShift(adult, shift([{ type: "blood_type", value: "O", label: "Blood type" }]), TODAY);
  assert.equal(r.verdict, "ask_first");
});

test("ask_first: missing profile fields never guess", () => {
  for (const req of [
    { type: "min_age", value: 18, label: "18+" },
    { type: "certificate", value: "dbs_basic", label: "DBS" },
    { type: "max_lift_kg", value: 5, label: "Lift" },
    { type: "language", value: "en", label: "English" },
  ]) {
    assert.equal(checkShift(null, shift([req]), TODAY).verdict, "ask_first", req.type);
    assert.equal(checkShift({}, shift([req]), TODAY).verdict, "ask_first", req.type);
  }
});

test("age bands: 16-17 meets 16, asks at 17, fails 18; under16 fails 16", () => {
  const teen = { ageBand: "16-17" };
  assert.equal(checkShift(teen, shift([{ type: "min_age", value: 16, label: "" }]), TODAY).verdict, "meets");
  assert.equal(checkShift(teen, shift([{ type: "min_age", value: 17, label: "" }]), TODAY).verdict, "ask_first");
  assert.equal(checkShift(teen, shift([{ type: "min_age", value: 18, label: "" }]), TODAY).verdict, "doesnt_meet");
  assert.equal(checkShift({ ageBand: "under16" }, shift([{ type: "min_age", value: 16, label: "" }]), TODAY).verdict, "doesnt_meet");
});

test("certificate: expired fails, unlisted asks, licence shares the rule", () => {
  const expired = { certificates: [{ id: "first_aid", validUntil: "2026-01-01" }] };
  assert.equal(checkShift(expired, shift([{ type: "certificate", value: "first_aid", label: "" }]), TODAY).verdict, "doesnt_meet");
  assert.equal(checkShift(adult, shift([{ type: "certificate", value: "dbs_enhanced", label: "" }]), TODAY).verdict, "ask_first");
  const driver = { certificates: [{ id: "driving_licence" }] };
  assert.equal(checkShift(driver, shift([{ type: "licence", value: "driving_licence", label: "" }]), TODAY).verdict, "meets");
});

test("language: listed meets, unlisted asks (never fails)", () => {
  assert.equal(checkShift(adult, shift([{ type: "language", value: "yo", label: "" }]), TODAY).verdict, "meets");
  assert.equal(checkShift(adult, shift([{ type: "language", value: "fr", label: "" }]), TODAY).verdict, "ask_first");
});

test("failed beats ask; empty requirements meet", () => {
  const r = checkShift(adult, shift([
    { type: "induction", value: "on_day", label: "" },
    { type: "max_lift_kg", value: 25, label: "" },
  ]), TODAY);
  assert.equal(r.verdict, "doesnt_meet");
  assert.equal(checkShift(null, shift([]), TODAY).verdict, "meets");
  assert.equal(checkShift(null, {}, TODAY).verdict, "meets");
});

test("sort: Meets, Ask first, Doesn't meet, then by time", () => {
  const t = (verdict, start) => ({ verdict, shift: { start } });
  const sorted = sortTickets([t("doesnt_meet", "2026-12-26T09:00"), t("meets", "2026-12-27T09:00"),
    t("ask_first", "2026-12-26T08:00"), t("meets", "2026-12-26T10:00")]);
  assert.deepEqual(sorted.map((x) => x.verdict), ["meets", "meets", "ask_first", "doesnt_meet"]);
  assert.equal(sorted[0].shift.start, "2026-12-26T10:00");
});

test("distance: on-device, null when unknown", () => {
  const d = distanceKm({ lat: 51.512, lng: -0.118 }, { lat: 51.53, lng: -0.1 });
  assert.ok(d > 2 && d < 2.6, String(d));
  assert.equal(distanceKm(null, { lat: 1, lng: 2 }), null);
});

test("partner request: time + skills only, under 140 chars", () => {
  const text = partnerRequest({ whenLabel: "Sat 9 Jan 9:00-13:00", skills: ["reading with kids", "cooking"] });
  assert.equal(text, "Open shifts Sat 9 Jan 9:00-13:00? Skills: reading with kids, cooking");
  assert.ok(text.length < 140);
  const long = partnerRequest({ whenLabel: "Sat 9 Jan 9:00-13:00", skills: Array(9).fill("a very long skill name here") });
  assert.ok(long.length < 140, long);
});

test("partner request privacy: no profile fields, names, phones, codes", () => {
  const profile = { firstName: "Ada Okafor", phone: "07700900123", ageBand: "18+",
    certificates: [{ id: "food_hygiene_l2" }], homeArea: { label: "Mill Lane" } };
  const requests = [
    partnerRequest({ whenLabel: "Sat 9 Jan 9:00-13:00", skills: ["cooking"] }),
    signUpRequest("kitchen-prep-2026-12-26"),
    collectRequest(),
  ];
  for (const r of requests) {
    assert.ok(r.length < 140, r);
    assert.deepEqual(requestLeaks(r, [profile.firstName, profile.phone, "food_hygiene_l2", "Mill Lane", "RFB-SH-4K7Q"]), [], r);
  }
  // The guard itself catches leaks if a future change introduces one.
  assert.ok(requestLeaks("Open shifts? Ada Okafor", ["Ada Okafor"]).length);
  assert.ok(requestLeaks("call 07700 900123", []).length);
  assert.ok(requestLeaks("mail ada@example.com", []).length);
});

test("certificate with unparseable expiry asks, never silently meets", () => {
  const r = checkShift({ certificates: [{ id: "food_hygiene_l2", validUntil: "next year" }] },
    shift([{ type: "certificate", value: "food_hygiene_l2", label: "Food hygiene" }]), TODAY);
  assert.equal(r.verdict, "ask_first");
});

test("default window is next Saturday 9:00-13:00 UTC on every weekday", () => {
  for (let offset = 0; offset < 7; offset++) {
    const day = new Date(Date.UTC(2026, 11, 27 + offset, 10, 0, 0)); // Sun..Sat UTC
    const w = windows(day)[0];
    const from = new Date(w.from), to = new Date(w.to);
    assert.equal(w.id, "sat-morning");
    assert.equal(from.getUTCDay(), 6, day.toISOString());
    assert.equal(from.getUTCHours(), 9);
    assert.match(w.whenLabel, /9:00-13:00 UTC$/);
    assert.equal(to - from, 4 * 36e5);
    assert.ok(from > day, `${day} -> ${from}`);
    assert.ok(from - day <= 7 * 86400_000);
  }
});

test("default window returns Saturday seed shifts at visitor offsets -8..+14", () => {
  // Seed shifts materialise Saturday 08:00-12:00 UTC at the sample desks.
  // Simulate a visitor whose local clock reads Wednesday 10:00 at each
  // offset: the anchored window must still overlap that Saturday's seeds.
  // (Visitor-anchored, UTC-8 gave 17:00-21:00 UTC and an empty result.)
  const seed = { start: "2027-01-02T09:00:00Z", end: "2027-01-02T12:00:00Z" }; // a Saturday
  for (let offset = -8; offset <= 14; offset++) {
    const visitorWed10am = new Date(Date.UTC(2026, 11, 30, 10 - offset, 0, 0));
    const w = windows(visitorWed10am)[0];
    assert.equal(w.from, "2027-01-02T09:00:00.000Z", `offset ${offset}`);
    assert.ok(new Date(seed.end) >= new Date(w.from) && new Date(seed.start) <= new Date(w.to),
      `offset ${offset}: ${w.from}..${w.to} misses the seed shift`);
  }
  // Same instant, any visitor timezone: identical window.
  const instant = new Date("2026-12-30T18:00:00Z");
  assert.deepEqual(windows(instant)[0], windows(new Date(instant.getTime()))[0]);
});

test("distance filter: over-limit dropped on-device, unknown kept", () => {
  const tickets = [
    { shift: { id: "near" }, distanceKm: 0.8 },
    { shift: { id: "edge" }, distanceKm: 3 },
    { shift: { id: "far" }, distanceKm: 3.4 },
    { shift: { id: "unknown" }, distanceKm: null },
  ];
  const { kept, dropped } = filterTicketsByDistance(tickets, 3);
  assert.deepEqual(kept.map((t) => t.shift.id), ["near", "edge", "unknown"]);
  assert.deepEqual(dropped.map((t) => t.shift.id), ["far"]);
  assert.equal(filterTicketsByDistance(tickets, 0).kept.length, 4);
  assert.equal(filterTicketsByDistance(tickets, undefined).kept.length, 4);
});

test("skill grouping: cooking Saturday morning puts kitchen prep first", () => {
  const mk = (title, skills, start) => ({ verdict: "meets", shift: { title, skills, start } });
  const tickets = [
    mk("Dog walking", ["dog walking"], "2026-12-26T09:00:00Z"),
    mk("Saturday kitchen prep", ["cooking"], "2026-12-26T10:00:00Z"),
    mk("Book sorting", ["sorting"], "2026-12-26T09:30:00Z"),
  ];
  const { matches, others } = groupTickets(tickets, ["cooking"]);
  assert.deepEqual(matches.map((t) => t.shift.title), ["Saturday kitchen prep"]);
  assert.deepEqual(others.map((t) => t.shift.title), ["Dog walking", "Book sorting"]);
});

test("window edge: shift starting exactly at window end is not returned", () => {
  const from = "2026-12-26T09:00:00Z", to = "2026-12-26T13:00:00Z";
  assert.equal(inWindow({ start: to, end: "2026-12-26T16:00:00Z" }, from, to), false);
  assert.equal(inWindow({ start: "2026-12-26T06:00:00Z", end: from }, from, to), false);
  assert.equal(inWindow({ start: "2026-12-26T08:00:00Z", end: "2026-12-26T10:00:00Z" }, from, to), true);
});

test("skill grouping: no match gives empty matches for the plain message", () => {
  const tickets = [{ verdict: "meets", shift: { title: "Dog walking", skills: ["dog walking"], start: "2026-12-26T09:00:00Z" } }];
  const { matches, others } = groupTickets(tickets, ["cooking"]);
  assert.equal(matches.length, 0);
  assert.equal(others.length, 1);
});
