// Canonical JSON for signed records (spec §3.3): keys sorted recursively,
// no whitespace. Numbers use JSON.stringify formatting (3.0 -> "3"), which is
// stable across Node and browsers for the values records carry.
export function canonicalJson(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(canonicalJson).join(",") + "]";
  const keys = Object.keys(value).sort();
  return "{" + keys.map((k) => JSON.stringify(k) + ":" + canonicalJson(value[k])).join(",") + "}";
}

export function base64url(buf) {
  return Buffer.from(buf).toString("base64url");
}
export function fromBase64url(s) {
  return Buffer.from(String(s), "base64url");
}
