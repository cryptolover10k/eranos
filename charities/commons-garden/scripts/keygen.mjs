#!/usr/bin/env node
// Generate an Ed25519 signing key pair for a charity desk (spec §5.6).
// Prints the env vars to set on the host (private key NEVER goes in a file
// in the repo) and writes the public key document.
// Usage: node scripts/keygen.mjs [--kid 2026-12] [--charity "Name"]
//        [--origin https://example.org] [--out .well-known/eranos-signing-key.json]
import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { fingerprint, generateKeyPair, keyDocument } from "../lib/signing.mjs";

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, arr) => {
    if (a.startsWith("--")) acc.push([a.slice(2), arr[i + 1]]);
    return acc;
  }, []),
);
const kid = args.kid || new Date().toISOString().slice(0, 7);
const { privateKeyPkcs8, publicKeyRaw } = generateKeyPair();
const doc = keyDocument({
  charity: args.charity || "Your Charity",
  origin: args.origin || "https://your-charity.example",
  kid,
  publicKeyRaw,
  validFrom: new Date().toISOString().slice(0, 10),
});
const out = args.out || ".well-known/eranos-signing-key.json";
await mkdir(dirname(out), { recursive: true });
await writeFile(out, JSON.stringify(doc, null, 2) + "\n");
console.log(`Public key document written to ${out} (fingerprint ${fingerprint(publicKeyRaw)})`);
console.log("Set these env vars on your host. Keep the private key secret; never commit it:\n");
console.log(`ERANOS_SIGNING_PRIVATE_KEY=${privateKeyPkcs8}`);
console.log(`ERANOS_SIGNING_PUBLIC_KEY=${publicKeyRaw}`);
console.log(`ERANOS_SIGNING_KID=${kid}`);
console.log(`ERANOS_SIGNING_VALID_FROM=${doc.keys[0].valid_from}`);
console.log("ERANOS_STAFF_PASSCODE=<choose a staff passcode>");
