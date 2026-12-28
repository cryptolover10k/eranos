// Ed25519 signing for hours records (spec §3.3). Node crypto only; the
// browser verifier (phase 3, /verify) uses WebCrypto with the same envelope.
import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, sign, verify } from "node:crypto";
import { base64url, canonicalJson, fromBase64url } from "./canonical.mjs";

export function generateKeyPair() {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const spki = publicKey.export({ type: "spki", format: "der" });
  const rawPublic = spki.subarray(spki.length - 32);
  return {
    privateKeyPkcs8: base64url(privateKey.export({ type: "pkcs8", format: "der" })),
    publicKeyRaw: base64url(rawPublic),
  };
}

export function publicKeyObject(rawBase64url) {
  const raw = fromBase64url(rawBase64url);
  if (raw.length !== 32) throw new Error("Ed25519 public key must be 32 raw bytes");
  const spki = Buffer.concat([Buffer.from("302a300506032b6570032100", "hex"), raw]);
  return createPublicKey({ key: spki, format: "der", type: "spki" });
}

export function fingerprint(rawBase64url) {
  const digest = createHash("sha256").update(fromBase64url(rawBase64url)).digest("hex");
  return digest.slice(0, 16).replace(/(.{4})/g, "$1 ").trim();
}

export function signRecord(record, privateKeyPkcs8Base64url) {
  const key = createPrivateKey({
    key: fromBase64url(privateKeyPkcs8Base64url),
    format: "der",
    type: "pkcs8",
  });
  const bytes = Buffer.from(canonicalJson(record), "utf8");
  return { record, sig: base64url(sign(null, bytes, key)) };
}

function isLoopbackHost(hostname) {
  return ["localhost", "127.0.0.1", "::1", "[::1]"].includes(hostname);
}

// The signature proves WHICH WEBSITE signed. Refuse unless the key document
// itself names the same origin and charity as the record, over https
// (loopback excepted for local dev). An impostor's own key on their own
// origin must never verify as a known charity.
export function identityRefusal(record, keyDoc) {
  let origin;
  try { origin = new URL(record?.charity_origin); } catch {
    return "Record does not name a valid charity origin.";
  }
  if (origin.protocol !== "https:" && !(origin.protocol === "http:" && isLoopbackHost(origin.hostname))) {
    return "Charity origin is not https.";
  }
  if (keyDoc.origin !== record.charity_origin) {
    return "Key document origin does not match the record's charity origin.";
  }
  if (keyDoc.charity !== record.charity_name) {
    return "Key document charity does not match the record's charity name.";
  }
  return null;
}

// Verify an envelope against a published key document (§3.3).
// Returns {status: "genuine"|"not_genuine"|"cant_check", reason, key?}
export function verifyEnvelope(envelope, keyDoc) {
  if (!envelope || typeof envelope !== "object" || !envelope.record || typeof envelope.sig !== "string") {
    return { status: "not_genuine", reason: "Not a signed record envelope." };
  }
  const { record, sig } = envelope;
  if (!keyDoc || !Array.isArray(keyDoc.keys)) {
    return { status: "cant_check", reason: "Signing key document unavailable." };
  }
  const refusal = identityRefusal(record, keyDoc);
  if (refusal) return { status: "not_genuine", reason: refusal, record };
  const key = keyDoc.keys.find((k) => k.kid === record.kid);
  if (!key) return { status: "not_genuine", reason: `Unknown key id ${record.kid}.` };
  const issued = Date.parse(record.issued_at);
  if (Number.isNaN(issued)) return { status: "not_genuine", reason: "Record has no valid issued_at." };
  if (key.valid_from && issued < Date.parse(key.valid_from)) {
    return { status: "not_genuine", reason: "Record issued before this key was valid." };
  }
  if (key.revoked_at && issued >= Date.parse(key.revoked_at)) {
    return { status: "not_genuine", reason: "Key revoked before this record was issued.", revoked: true };
  }
  if (key.revoked_at) {
    return { status: "not_genuine", reason: "Key revoked; records under it are no longer trusted.", revoked: true };
  }
  let ok = false;
  try {
    ok = verify(null, Buffer.from(canonicalJson(record), "utf8"), publicKeyObject(key.x), fromBase64url(sig));
  } catch {
    ok = false;
  }
  return ok
    ? { status: "genuine", reason: "Signature valid.", key, fingerprint: fingerprint(key.x) }
    : { status: "not_genuine", reason: "Signature does not match the record." };
}

export function keyDocument({ charity, origin, kid, publicKeyRaw, validFrom, revokedAt = null }) {
  return {
    v: 1,
    charity,
    origin,
    keys: [{ kid, alg: "Ed25519", x: publicKeyRaw, valid_from: validFrom, revoked_at: revokedAt }],
  };
}
