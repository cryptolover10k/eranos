#!/usr/bin/env node
// Item 1 evidence: an impostor signs "Riverside Food Bank, 500 hours" with
// their own key on their own origin. Desired: NOT genuine-as-Riverside;
// amber unknown-website result. Exit 1 while the bug exists.
import { generateKeyPair, keyDocument, signRecord } from "../desk-template/lib/signing.mjs";
import { verifyEnvelope, verifyRecord } from "../volunteer/lib/verify.mjs";

const impostorKeys = generateKeyPair();
const record = { v: 1, record_id: "IMP-R-0001",
  charity_origin: "https://impostor.example", charity_name: "Riverside Food Bank",
  volunteer_name: "Mallory", shift_title: "Saturday kitchen prep",
  date: "2026-12-26", hours: 500, issued_at: "2026-12-26T13:05:00Z", kid: "2026-12" };
const envelope = signRecord(record, impostorKeys.privateKeyPkcs8);
const keyDoc = keyDocument({ charity: "Riverside Food Bank", origin: record.charity_origin,
  kid: "2026-12", publicKeyRaw: impostorKeys.publicKeyRaw, validFrom: "2026-12-01" });

const v = await verifyEnvelope(envelope, keyDoc);
const headline = v.headline || (v.status === "genuine"
  ? `Genuine: signed by ${record.charity_name}` : v.status);
console.log(`impostor origin: ${record.charity_origin}`);
console.log(`record claims:   ${record.charity_name}, ${record.hours} hours`);
console.log(`verdict status:  ${v.status}`);
console.log(`headline shown:  ${headline}`);
console.log(`reason:          ${v.reason}`);

const viaFetch = await verifyRecord(envelope, async () => ({
  ok: true, url: "https://impostor.example/.well-known/eranos-signing-key.json",
  json: async () => keyDoc,
}));
console.log(`verifyRecord:    ${viaFetch.status} — ${viaFetch.headline || viaFetch.reason}`);

const pass = v.status === "unknown_website"
  && !headline.includes("Genuine: signed by Riverside Food Bank")
  && headline.includes("Eranos does not know this website")
  && viaFetch.status === "unknown_website";
console.log(pass
  ? "PASS: impostor gets amber unknown-website, not Genuine-as-Riverside"
  : "FAIL: impostor is presented as genuine Riverside Food Bank");
process.exit(pass ? 0 : 1);
