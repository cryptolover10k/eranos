// Framework-agnostic HTTP routing for a charity desk (spec §5.2).
// handle({method, path, query, headers, body, ip}) -> {status, headers, body}
// Business endpoints send NO CORS header (same-origin only). The public
// shifts list and signing-key document send CORS * — they are public data,
// and the volunteer page fetches /api/shifts after consent (DECISIONS
// conflict 4: structured data never travels through the model).
import { createHmac, timingSafeEqual } from "node:crypto";
import { passcodeMatches } from "./desk.mjs";

const JSON_HEADERS = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" };

function sessionToken(env) {
  const secret = env.ERANOS_SESSION_SECRET || env.ERANOS_STAFF_PASSCODE || "";
  return createHmac("sha256", secret).update("eranos-staff-session-v1").digest("base64url");
}
function isStaff(headers, env) {
  // No passcode/secret configured = desk not set up yet = locked. Without
  // this, the session token is an HMAC with an empty key: computable by
  // anyone (scenario batch 2026-12-26, finding 2).
  if (!(env.ERANOS_SESSION_SECRET || env.ERANOS_STAFF_PASSCODE)) return false;
  const cookie = headers.cookie || "";
  const match = cookie.match(/(?:^|;\s*)eranos_staff=([^;]+)/);
  if (!match) return false;
  const expected = sessionToken(env);
  const a = Buffer.from(match[1]);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

const PUBLIC_READS = new Set(["/api/shifts", "/api/desk-info", "/.well-known/eranos-signing-key.json"]);

export function createHandler({ desk, env = process.env }) {
  return async function handle({ method, path, query = {}, headers = {}, body = null, ip = "" }) {
    // HEAD is GET with the body stripped; OPTIONS answers CORS preflight on
    // the public reads only (business endpoints stay same-origin, no CORS).
    if (method === "HEAD") {
      const out = await handle({ method: "GET", path, query, headers, body, ip });
      return { ...out, headers: { ...out.headers, "content-length": String(Buffer.byteLength(out.body)) }, body: "" };
    }
    if (method === "OPTIONS" && PUBLIC_READS.has(path)) {
      return { status: 204, body: "", headers: {
        "access-control-allow-origin": "*",
        "access-control-allow-methods": "GET, HEAD, OPTIONS",
        "access-control-allow-headers": "content-type",
        "access-control-max-age": "86400",
        "cache-control": "no-store",
      } };
    }
    const json = (status, obj, extra = {}) => ({
      status,
      headers: { ...JSON_HEADERS, ...extra },
      body: JSON.stringify(obj),
    });
    try {
      if (method === "GET" && path === "/api/shifts") {
        const skills = query.skills ? String(query.skills).split(",").map((s) => s.trim()).filter(Boolean) : undefined;
        const out = await desk.listShifts({ from: query.from, to: query.to, skills });
        return json(200, out, { "access-control-allow-origin": "*" });
      }
      if (method === "GET" && path === "/api/desk-info") {
        return json(200, desk.deskInfo(), { "access-control-allow-origin": "*" });
      }
      if (method === "GET" && path === "/.well-known/eranos-signing-key.json") {
        const doc = await desk.signingKeyDocument();
        if (!doc) return json(404, { ok: false, reason: "Signing key not configured." }, { "access-control-allow-origin": "*" });
        return json(200, doc, { "access-control-allow-origin": "*", "cache-control": "public, max-age=300" });
      }
      if (method === "POST" && path === "/api/sign-up") {
        const out = await desk.signUp(body || {});
        return json(out.ok ? 200 : 409, out);
      }
      if (method === "POST" && path === "/api/collect") {
        const out = await desk.collect({ ...(body || {}), ip });
        return json(out.ok ? 200 : out.rateLimited ? 429 : 404, out);
      }
      if (path.startsWith("/api/staff/")) {
        if (method === "POST" && path === "/api/staff/login") {
          if (!(await desk.staffLoginAllowed(ip))) {
            return json(429, { ok: false, reason: "Too many wrong passcodes. Try again in an hour." });
          }
          if (!passcodeMatches(body?.passcode, env.ERANOS_STAFF_PASSCODE)) {
            await desk.staffLoginFailed(ip);
            return json(401, { ok: false, reason: "Wrong passcode." });
          }
          return json(200, { ok: true }, {
            "set-cookie": `eranos_staff=${sessionToken(env)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=43200`,
          });
        }
        if (!isStaff(headers, env)) return json(401, { ok: false, reason: "Staff sign-in required." });
        if (method === "GET" && path === "/api/staff/state") return json(200, await desk.staffState());
        if (method === "POST" && path === "/api/staff/shifts") {
          const out = await desk.staffUpsertShift(body || {});
          return json(out.ok ? 200 : 409, out);
        }
        if (method === "POST" && path === "/api/staff/cancel-shift") return json(200, await desk.staffCancelShift(body?.shiftId));
        if (method === "POST" && path === "/api/staff/mark") {
          const out = await desk.staffMark(body?.bookingId, body?.status);
          return json(out.ok ? 200 : 409, out);
        }
        if (method === "POST" && path === "/api/staff/sign") {
          const out = await desk.staffSignRecord(body?.bookingId, body?.hours);
          return json(out.ok ? 200 : 409, out);
        }
        if (method === "POST" && path === "/api/staff/revoke-key") return json(200, await desk.staffRevokeKey(body?.kid));
        return json(404, { ok: false, reason: "Unknown staff endpoint." });
      }
      return json(404, { ok: false, reason: "Not found." });
    } catch (e) {
      return json(500, { ok: false, reason: "Desk error. Nothing was changed; try again." });
    }
  };
}

// Adapters for the two hosts. Both read charity.config.json next to the
// deployed site root; config origin can be overridden by ERANOS_ORIGIN.
export async function deskFromSiteRoot(rootUrl, env = process.env) {
  const { readFile } = await import("node:fs/promises");
  const { createDesk } = await import("./desk.mjs");
  const { storeFromEnv } = await import("./store.mjs");
  const config = JSON.parse(await readFile(new URL("charity.config.json", rootUrl), "utf8"));
  if (env.ERANOS_ORIGIN) config.origin = env.ERANOS_ORIGIN;
  const store = await storeFromEnv(env, config);
  return createDesk({ store, config, env });
}

export function vercelHandler(desk, env = process.env) {
  const handle = createHandler({ desk, env });
  return async (req, res) => {
    const url = new URL(req.url, "http://localhost");
    let body = req.body ?? null;
    if (typeof body === "string" && body) { try { body = JSON.parse(body); } catch { body = null; } }
    const out = await handle({
      method: req.method,
      path: url.pathname,
      query: Object.fromEntries(url.searchParams),
      headers: req.headers || {},
      body,
      ip: (req.headers?.["x-forwarded-for"] || "").split(",")[0].trim(),
    });
    res.statusCode = out.status;
    for (const [k, v] of Object.entries(out.headers)) res.setHeader(k, v);
    res.end(out.body);
  };
}

export function netlifyHandler(desk, env = process.env) {
  const handle = createHandler({ desk, env });
  return async (event) => {
    let body = null;
    if (event.body) { try { body = JSON.parse(event.body); } catch { body = null; } }
    const out = await handle({
      method: event.httpMethod,
      path: event.path,
      query: event.queryStringParameters || {},
      headers: event.headers || {},
      body,
      ip: event.headers?.["x-forwarded-for"]?.split(",")[0].trim() || "",
    });
    return { statusCode: out.status, headers: out.headers, body: out.body };
  };
}
