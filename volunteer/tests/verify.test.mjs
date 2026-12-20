import assert from "node:assert/strict";
import test from "node:test";
// Desk signing (phase 2) produces the envelopes; the browser verifier must
// agree with it byte for byte. Node provides WebCrypto + atob/btoa.
import { generateKeyPair, keyDocument, signRecord } from "../../desk-template/lib/signing.mjs";
import { canonicalJson, envelopeFromFragment, envelopeToFragment, parseEnvelopes, verifyEnvelope } from "../lib/verify.mjs";

const keys = generateKeyPair();
const record = { v: 1, record_id: "RFB-R-9X2M", charity_origin: "https://riverside-foodbank.govmind.xyz",
  charity_name: "Riverside Food Bank", volunteer_name: "Ada Okafor", shift_title: "Saturday kitchen prep",
  date: "2026-12-26", hours: 3, issued_at: "2026-12-26T13:05:00Z", kid: "2026-12" };
const envelope = signRecord(record, keys.privateKeyPkcs8);
const keyDoc = keyDocument({ charity: "Riverside Food Bank", origin: record.charity_origin,
  kid: "2026-12", publicKeyRaw: keys.publicKeyRaw, validFrom: "2026-12-01" });

test("canonical JSON matches the desk signer", async () => {
  const { canonicalJson: deskCanonical } = await import("../../desk-template/lib/canonical.mjs");
  assert.equal(canonicalJson(record), deskCanonical(record));
  assert.equal(canonicalJson({ b: 1, a: { d: [2, 3], c: "x" } }), '{"a":{"c":"x","d":[2,3]},"b":1}');
});

test("genuine envelope verifies (WebCrypto path)", async () => {
  const r = await verifyEnvelope(envelope, keyDoc);
  assert.equal(r.status, "genuine");
  assert.match(r.fingerprint, /^[0-9a-f]{4}( [0-9a-f]{4}){3}$/);
});

test("tampering one character fails", async () => {
  const tampered = { record: { ...record, hours: 30 }, sig: envelope.sig };
  assert.equal((await verifyEnvelope(tampered, keyDoc)).status, "not_genuine");
  const renamed = { record: { ...record, volunteer_name: "Ada Okafor " }, sig: envelope.sig };
  assert.equal((await verifyEnvelope(renamed, keyDoc)).status, "not_genuine");
});

test("revoked key is not genuine, before or after issue", async () => {
  const revoked = structuredClone(keyDoc);
  revoked.keys[0].revoked_at = "2027-01-01T00:00:00Z";
  const r = await verifyEnvelope(envelope, revoked);
  assert.equal(r.status, "not_genuine");
  assert.equal(r.revoked, true);
});

test("unknown kid and unreachable key are distinct states", async () => {
  const other = { record: { ...record, kid: "1999-01" }, sig: envelope.sig };
  assert.equal((await verifyEnvelope(other, keyDoc)).status, "unknown_key");
  assert.equal((await verifyEnvelope(envelope, null)).status, "cant_check");
});

test("fragment round-trip keeps the record out of the URL path", () => {
  const frag = envelopeToFragment(envelope);
  assert.ok(frag.startsWith("#r="));
  assert.deepEqual(envelopeFromFragment(frag), envelope);
  assert.equal(envelopeFromFragment("#nothing"), null);
});

test("passport export parses back (array or single)", () => {
  assert.deepEqual(parseEnvelopes(JSON.stringify([envelope])), [envelope]);
  assert.deepEqual(parseEnvelopes(JSON.stringify(envelope)), [envelope]);
});
