import { CHARITIES, isLoopback } from "./charities.mjs";

// Browser verifier for signed hours records (spec §3.3). Runs entirely on
// the visitor's device: parse envelope, fetch the charity's published key,
// check validity at issued_at and revocation, verify Ed25519 with WebCrypto
// and fall back to the vendored @noble/ed25519 (vendor/, MIT) when the
// browser lacks Ed25519. Nothing is uploaded; verify links carry the record
// in the URL fragment, which never reaches a server.

export function canonicalJson(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(canonicalJson).join(",") + "]";
  const keys = Object.keys(value).sort();
  return "{" + keys.map((k) => JSON.stringify(k) + ":" + canonicalJson(value[k])).join(",") + "}";
}

export function base64urlEncode(bytes) {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function base64urlDecode(text) {
  const s = String(text || "").replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(s + "=".repeat((4 - (s.length % 4)) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

export function envelopeToFragment(envelope) {
  return "#r=" + base64urlEncode(new TextEncoder().encode(JSON.stringify(envelope)));
}

export function envelopeFromFragment(hash) {
  const m = /[#&]r=([A-Za-z0-9_-]+)/.exec(String(hash || ""));
  if (!m) return null;
  try {
    return JSON.parse(new TextDecoder().decode(base64urlDecode(m[1])));
  } catch {
    return null;
  }
}

export function parseEnvelopes(text) {
  const data = JSON.parse(String(text || "").trim());
  const list = Array.isArray(data) ? data : [data];
  return list.filter((e) => e && typeof e === "object" && e.record && typeof e.sig === "string");
}

export async function fingerprint(rawBase64url) {
  const digest = await crypto.subtle.digest("SHA-256", base64urlDecode(rawBase64url));
  const hex = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
  return hex.slice(0, 16).replace(/(.{4})/g, "$1 ").trim();
}

async function verifySignature(sigBytes, messageBytes, rawPublic) {
  try {
    const key = await crypto.subtle.importKey("raw", rawPublic, { name: "Ed25519" }, false, ["verify"]);
    return await crypto.subtle.verify({ name: "Ed25519" }, key, sigBytes, messageBytes);
  } catch {
    // Browser without WebCrypto Ed25519: vendored fallback, still local.
    const noble = await import("../vendor/noble-ed25519.js");
    return noble.verifyAsync(sigBytes, messageBytes, rawPublic);
  }
}

// The signature proves WHICH WEBSITE signed; the reader must trust that
// website. Refuse unless the key document names the same origin and charity
// as the record, over https (loopback excepted for local dev).
export function identityRefusal(record, keyDoc) {
  let origin;
  try { origin = new URL(record?.charity_origin); } catch {
    return "The record does not name a valid charity origin.";
  }
  if (origin.protocol !== "https:" && !(origin.protocol === "http:" && isLoopback(origin.hostname))) {
    return "The charity origin is not https, so this record can't be trusted.";
  }
  if (keyDoc.origin !== record.charity_origin) {
    return "The key document's origin does not match the record's charity origin.";
  }
  if (keyDoc.charity !== record.charity_name) {
    return "The key document's charity does not match the record's charity name.";
  }
  return null;
}

export function knownDesk(origin) {
  return CHARITIES.find((c) => c.origin === origin || c.devOrigin === origin) || null;
}

// keyDoc may be null (unreachable) -> cant_check, never a guess.
export async function verifyEnvelope(envelope, keyDoc) {
  if (!envelope || typeof envelope !== "object" || !envelope.record || typeof envelope.sig !== "string") {
    return { status: "not_genuine", reason: "This is not a signed record envelope." };
  }
  const { record, sig } = envelope;
  if (!keyDoc || !Array.isArray(keyDoc.keys)) {
    return { status: "cant_check", reason: "The charity's signing key could not be reached, so this record can't be checked right now.", record };
  }
  const refusal = identityRefusal(record, keyDoc);
  if (refusal) return { status: "not_genuine", reason: refusal, record };
  const key = keyDoc.keys.find((k) => k.kid === record.kid);
  if (!key) {
    return { status: "unknown_key", reason: `The charity does not publish a key with id ${record.kid}.`, record };
  }
  const issued = Date.parse(record.issued_at);
  if (Number.isNaN(issued)) return { status: "not_genuine", reason: "The record has no valid issued date.", record };
  if (key.valid_from && issued < Date.parse(key.valid_from)) {
    return { status: "not_genuine", reason: "This record was issued before that key was valid.", record };
  }
  if (key.revoked_at) {
    return { status: "not_genuine", revoked: true, record,
      reason: issued >= Date.parse(key.revoked_at)
        ? "Not genuine (key revoked before this record was issued)."
        : "Not genuine (key revoked; records under it are no longer trusted)." };
  }
  let ok = false;
  try {
    ok = await verifySignature(
      base64urlDecode(sig),
      new TextEncoder().encode(canonicalJson(record)),
      base64urlDecode(key.x),
    );
  } catch {
    ok = false;
  }
  const fp = await fingerprint(key.x).catch(() => "");
  if (!ok) {
    return { status: "not_genuine", reason: "The signature does not match the record. Something was changed.", record, fingerprint: fp };
  }
  const host = new URL(record.charity_origin).host;
  const known = knownDesk(record.charity_origin);
  if (known && known.name === record.charity_name) {
    return { status: "genuine", reason: "Signature valid.", record, key, fingerprint: fp,
      headline: `Genuine: signed by ${known.name} (${host})` };
  }
  // Valid signature, unknown website: never present the claimed charity
  // name as proven. Amber result; not a normal passport stamp.
  return { status: "unknown_website", record, key, fingerprint: fp,
    headline: `Valid signature from ${host}. Eranos does not know this website. Check that it really belongs to the charity.`,
    reason: "The signature is valid for that website's key, but Eranos does not know this website." };
}

export async function fetchKeyDoc(charityOrigin, fetchFn = fetch) {
  try {
    const url = new URL("/.well-known/eranos-signing-key.json", charityOrigin);
    // Never follow a redirect to another origin: the key must come from
    // the exact origin the record names.
    const signal = typeof AbortSignal !== "undefined" && AbortSignal.timeout
      ? AbortSignal.timeout(10000) : undefined;
    const res = await fetchFn(url.href, { redirect: "error", signal });
    if (!res.ok) return null;
    if (res.url && new URL(res.url).origin !== url.origin) {
      // Loopback dev serves a known desk's key from its dev origin; that
      // pair is the only allowed origin difference. Anything else is a
      // redirect to another origin: refuse.
      const known = knownDesk(url.origin);
      const resOrigin = new URL(res.url).origin;
      if (!known || (resOrigin !== known.origin && resOrigin !== known.devOrigin)) return null;
    }
    return await res.json();
  } catch {
    return null;
  }
}

export async function verifyRecord(envelope, fetchFn = fetch) {
  const origin = envelope?.record?.charity_origin;
  let parsed;
  try { parsed = new URL(origin); } catch {
    return { status: "not_genuine", reason: "The record does not name a charity origin.", record: envelope?.record };
  }
  if (parsed.protocol !== "https:" && !(parsed.protocol === "http:" && isLoopback(parsed.hostname))) {
    return { status: "not_genuine", reason: "The charity origin is not https, so this record can't be trusted.", record: envelope?.record };
  }
  const keyDoc = await fetchKeyDoc(origin, fetchFn);
  return verifyEnvelope(envelope, keyDoc);
}
