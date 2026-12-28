// Charity volunteer desk: business logic (spec §5). Pure over the storage
// adapter; HTTP lives in http.mjs, pages and agent actions call the same
// endpoints the browser does.
import { createHash, randomInt, timingSafeEqual } from "node:crypto";
import { keyDocument, signRecord } from "./signing.mjs";

const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export function makeCode(prefix, parts = 1) {
  let out = prefix;
  for (let p = 0; p < parts; p++) {
    out += "-";
    for (let i = 0; i < 4; i++) out += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  }
  return out;
}

function emptyState() {
  return { shifts: [], bookings: [], records: [], revokedKeys: {}, collectAttempts: {}, loginAttempts: {}, meta: {} };
}

// Seed shifts are templates with a weekday + start/end time; they materialise
// for the next two weekly occurrences of that weekday (today counts if still
// ahead), so sample data never goes stale (DECISIONS conflict 10) and the
// volunteer site's default window (next Saturday morning, up to 7 days out)
// always has shifts even when the first cycle is nearly over. Fictional,
// labelled.
export function materialiseSeed(config, now = new Date(), cycles = 2) {
  return (config.seedShifts || []).flatMap((t) =>
    Array.from({ length: cycles }, (_, cycle) => {
    const start = nextWeekday(now, t.weekday, t.startTime);
    start.setUTCDate(start.getUTCDate() + cycle * 7);
    const end = new Date(start);
    const [eh, em] = t.endTime.split(":").map(Number);
    end.setUTCHours(eh, em, 0, 0);
    if (end <= start) end.setUTCDate(end.getUTCDate() + 1);
    return {
      id: `${t.slug}-${start.toISOString().slice(0, 10)}`,
      title: t.title,
      description: t.description,
      start: start.toISOString(),
      end: end.toISOString(),
      address: config.address,
      lat: config.lat,
      lng: config.lng,
      spots: t.spots,
      filled: 0,
      requirements: t.requirements || [],
      skills: t.skills || [],
      status: "open",
      sample: true,
    };
    }));
}
function nextWeekday(now, weekday, time) {
  const [h, m] = time.split(":").map(Number);
  const d = new Date(now);
  d.setUTCHours(h, m, 0, 0);
  let add = (weekday - d.getUTCDay() + 7) % 7;
  if (add === 0 && d <= now) add = 7;
  d.setUTCDate(d.getUTCDate() + add);
  return d;
}

export function publicShift(s) {
  const { ...pub } = s;
  return { ...pub, placesLeft: Math.max(0, s.spots - s.filled) };
}

export function createDesk({ store, config, env = process.env, now = () => new Date() }) {
  const prefix = config.bookingPrefix || "CHR";

  // Additive/idempotent rolling seed: top up the next two cycles whenever
  // they are missing (not only when no future shift remains — that left the
  // default next-Saturday window empty once the first cycle aged). Existing
  // shifts are never rewritten, so filled counts, cancelled/full status,
  // bookings and signed records in the store survive untouched; a seed id
  // that already exists in any status is not resurrected. Only past,
  // unbooked seed shifts are pruned, to keep the state document small.
  async function ensureSeeded(state) {
    const t = now();
    if (!(config.seedShifts || []).length) return state;
    const bookedIds = new Set(state.bookings.map((b) => b.shiftId));
    const seedIds = new Set((config.seedShifts || []).map((x) => x.slug));
    const isSeedShift = (s) => [...seedIds].some((slug) => s.id.startsWith(`${slug}-`));
    state.shifts = state.shifts.filter(
      (s) => !(isSeedShift(s) && new Date(s.end) <= t && !bookedIds.has(s.id)));
    const existing = new Set(state.shifts.map((s) => s.id));
    const fresh = materialiseSeed(config, t).filter((s) => !existing.has(s.id));
    if (fresh.length) {
      state.shifts.push(...fresh);
      state.meta.seededAt = t.toISOString();
    }
    return state;
  }

  async function transact(fn) {
    return store.transact(async (raw) => {
      const state = await ensureSeeded(raw || emptyState());
      const result = await fn(state);
      return { state, result };
    });
  }

  return {
    config,

    async listShifts({ from, to, skills } = {}) {
      return transact((state) => {
        let shifts = state.shifts.filter((s) => s.status === "open" && new Date(s.end) > now());
        // Edge rule: a shift that only touches the window edge does not count.
        if (from) shifts = shifts.filter((s) => new Date(s.end) > new Date(from));
        if (to) shifts = shifts.filter((s) => new Date(s.start) < new Date(to));
        if (skills?.length) {
          const want = skills.map((x) => x.toLowerCase());
          shifts = shifts.filter((s) => (s.skills || []).some((k) => want.includes(k.toLowerCase())));
        }
        shifts.sort((a, b) => a.start.localeCompare(b.start));
        return {
          ok: true,
          charity: config.name,
          sample: !!config.sample,
          today: now().toISOString().slice(0, 10),
          shifts: shifts.map(publicShift),
        };
      });
    },

    deskInfo() {
      return {
        ok: true,
        charity: config.name,
        sample: !!config.sample,
        address: config.address,
        lat: config.lat,
        lng: config.lng,
        contact: config.contact,
        whatToBring: config.whatToBring || [],
        origin: config.origin,
        shiftsUrl: `${config.origin}/api/shifts`,
      };
    },

    // Idempotent on requestId; atomic spot count via store.transact.
    async signUp({ shiftId, name, phone, requestId }) {
      if (typeof shiftId !== "string" || typeof name !== "string" || !name.trim() ||
          typeof phone !== "string" || !phone.trim() ||
          typeof requestId !== "string" || !requestId ||
          name.length > 120 || phone.length > 40 || requestId.length > 80) {
        return { ok: false, reason: "Shift, name, phone and request id are all required." };
      }
      return transact((state) => {
        const existing = state.bookings.find((b) => b.requestId === requestId);
        if (existing) {
          const shift = state.shifts.find((s) => s.id === existing.shiftId);
          return { ok: true, duplicate: true, bookingId: existing.id, requestId, where: config.address, start: shift?.start, shiftTitle: shift?.title };
        }
        const shift = state.shifts.find((s) => s.id === shiftId);
        if (!shift) return { ok: false, reason: "That shift is not on this desk." };
        if (shift.filled >= shift.spots || shift.status === "full") return { ok: false, reason: "That shift is full." };
        if (shift.status !== "open") return { ok: false, reason: "That shift is no longer open." };
        if (new Date(shift.end) <= now()) return { ok: false, reason: "That shift has already happened." };
        shift.filled += 1;
        if (shift.filled >= shift.spots) shift.status = "full";
        const booking = {
          id: makeCode(`${prefix}-SH`),
          shiftId,
          name: name.trim(),
          phone: phone.trim(),
          createdAt: now().toISOString(),
          requestId,
          status: "booked",
        };
        state.bookings.push(booking);
        return { ok: true, bookingId: booking.id, requestId, where: config.address, start: shift.start, shiftTitle: shift.title };
      });
    },

    // Rate-limited: 5 attempts/hour/IP (spec §5.2). Attempts recorded even
    // on success-path misses; a correct collect does not reset the window.
    async collect({ bookingCode, phoneLast4, ip }) {
      if (typeof bookingCode !== "string" || !bookingCode.trim() ||
          typeof phoneLast4 !== "string" || !/^\d{4}$/.test(phoneLast4.trim())) {
        return { ok: false, reason: "Booking code and last 4 phone digits are required." };
      }
      const ipKey = createHash("sha256").update(String(ip || "unknown")).digest("hex").slice(0, 16);
      return transact((state) => {
        const hourAgo = now().getTime() - 3600_000;
        const attempts = (state.collectAttempts[ipKey] || []).filter((t) => t > hourAgo);
        if (attempts.length >= 5) {
          state.collectAttempts[ipKey] = attempts;
          return { ok: false, reason: "Too many attempts. Try again in an hour.", rateLimited: true };
        }
        attempts.push(now().getTime());
        state.collectAttempts[ipKey] = attempts;
        const booking = state.bookings.find((b) => b.id === bookingCode.trim().toUpperCase());
        const phoneOk = booking && booking.phone.replace(/\D/g, "").endsWith(phoneLast4.trim());
        if (!booking || !phoneOk) return { ok: false, reason: "No booking matches that code and phone digits." };
        const records = state.records.filter((r) => r.bookingId === booking.id).map((r) => r.envelope);
        return { ok: true, bookingId: booking.id, status: booking.status, records };
      });
    },

    // ---- staff (passcode checked in http.mjs before these run) ----
    async staffState() {
      return transact((state) => ({
        ok: true,
        shifts: [...state.shifts].sort((a, b) => a.start.localeCompare(b.start)).map(publicShift),
        bookings: state.bookings,
        records: state.records.map((r) => ({ recordId: r.recordId, bookingId: r.bookingId })),
        revokedKeys: state.revokedKeys,
      }));
    },
    async staffUpsertShift(shift) {
      const start = new Date(shift?.start), end = new Date(shift?.end);
      if (!shift || typeof shift !== "object" || Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start ||
          !Number.isInteger(Number(shift.spots)) || Number(shift.spots) < 1 || Number(shift.spots) > 1000 ||
          (shift.status && !["open", "full", "cancelled"].includes(shift.status))) {
        return { ok: false, reason: "A shift needs a valid start before its end, 1-1000 spots, and a known status." };
      }
      return transact((state) => {
        const i = state.shifts.findIndex((s) => s.id === shift.id);
        const clean = {
          id: shift.id || makeCode("shift").toLowerCase(),
          title: String(shift.title || "Untitled shift"),
          description: String(shift.description || ""),
          start: shift.start, end: shift.end,
          address: shift.address || config.address, lat: config.lat, lng: config.lng,
          spots: Number(shift.spots) || 1,
          filled: i >= 0 ? state.shifts[i].filled : 0,
          requirements: Array.isArray(shift.requirements) ? shift.requirements : [],
          skills: Array.isArray(shift.skills) ? shift.skills : [],
          status: shift.status || "open",
          sample: !!config.sample,
        };
        if (i >= 0) state.shifts[i] = clean; else state.shifts.push(clean);
        return { ok: true, shift: publicShift(clean) };
      });
    },
    async staffCancelShift(shiftId) {
      return transact((state) => {
        const s = state.shifts.find((x) => x.id === shiftId);
        if (!s) return { ok: false, reason: "No such shift." };
        s.status = "cancelled";
        return { ok: true, shift: publicShift(s) };
      });
    },
    async staffMark(bookingId, status) {
      if (!["attended", "no_show", "cancelled", "booked"].includes(status)) {
        return { ok: false, reason: "Unknown booking status." };
      }
      return transact((state) => {
        const b = state.bookings.find((x) => x.id === bookingId);
        if (!b) return { ok: false, reason: "No such booking." };
        if (b.status === "signed") return { ok: false, reason: "Record already signed for this booking." };
        const shift = state.shifts.find((s) => s.id === b.shiftId);
        if (status === "attended" && shift && new Date(shift.end) > now() && !config.sample) {
          return { ok: false, reason: "That shift has not ended yet, so attendance can't be marked." };
        }
        // Cancelling frees the place once; setting back to booked retakes
        // it only if there is room.
        if (shift && b.status !== "cancelled" && status === "cancelled") {
          shift.filled = Math.max(0, shift.filled - 1);
          if (shift.status === "full" && shift.filled < shift.spots) shift.status = "open";
        }
        if (shift && b.status === "cancelled" && status === "booked") {
          if (shift.filled >= shift.spots) return { ok: false, reason: "That shift is full now; the place was given away." };
          shift.filled += 1;
          if (shift.filled >= shift.spots) shift.status = "full";
        }
        b.status = status;
        return { ok: true, booking: b };
      });
    },
    async staffSignRecord(bookingId, hoursOverride) {
      const privateKey = env.ERANOS_SIGNING_PRIVATE_KEY;
      const kid = env.ERANOS_SIGNING_KID;
      if (!privateKey || !kid) return { ok: false, reason: "Signing key is not configured on this desk (env vars missing)." };
      return transact((state) => {
        const b = state.bookings.find((x) => x.id === bookingId);
        if (!b) return { ok: false, reason: "No such booking." };
        if (b.status === "signed") return { ok: false, reason: "Record already signed for this booking." };
        if (b.status !== "attended") return { ok: false, reason: "Mark the volunteer attended before signing." };
        const shift = state.shifts.find((s) => s.id === b.shiftId);
        if (!shift) return { ok: false, reason: "Shift for this booking is missing." };
        if (new Date(shift.end) > now() && !config.sample) {
          return { ok: false, reason: "That shift has not ended yet, so hours can't be signed." };
        }
        if (hoursOverride != null &&
            (typeof hoursOverride !== "number" || !Number.isFinite(hoursOverride) ||
             hoursOverride <= 0 || hoursOverride > 24)) {
          return { ok: false, reason: "Hours must be a number above 0 and at most 24." };
        }
        const hours = hoursOverride ?? Math.round(((new Date(shift.end) - new Date(shift.start)) / 3600_000) * 10) / 10;
        const record = {
          v: 1,
          record_id: makeCode(`${prefix}-R`),
          charity_origin: config.origin,
          charity_name: config.name,
          volunteer_name: b.name,
          shift_title: shift.title,
          date: shift.start.slice(0, 10),
          hours,
          issued_at: now().toISOString().replace(/\.\d+Z$/, "Z"),
          kid,
        };
        const envelope = signRecord(record, privateKey);
        state.records.push({ recordId: record.record_id, bookingId: b.id, envelope });
        b.status = "signed";
        b.hours = hours;
        return { ok: true, envelope };
      });
    },
    async staffRevokeKey(kid) {
      return transact((state) => {
        state.revokedKeys[kid || env.ERANOS_SIGNING_KID] = now().toISOString();
        return { ok: true, revokedKeys: state.revokedKeys };
      });
    },

    // Staff login limit: 5 wrong passcodes/hour/visitor address.
    async staffLoginAllowed(ip) {
      const ipKey = createHash("sha256").update(String(ip || "unknown")).digest("hex").slice(0, 16);
      return transact((state) => {
        state.loginAttempts = state.loginAttempts || {};
        const hourAgo = now().getTime() - 3600_000;
        const attempts = (state.loginAttempts[ipKey] || []).filter((x) => x > hourAgo);
        state.loginAttempts[ipKey] = attempts;
        return attempts.length < 5;
      });
    },
    async staffLoginFailed(ip) {
      const ipKey = createHash("sha256").update(String(ip || "unknown")).digest("hex").slice(0, 16);
      return transact((state) => {
        state.loginAttempts = state.loginAttempts || {};
        const hourAgo = now().getTime() - 3600_000;
        const attempts = (state.loginAttempts[ipKey] || []).filter((x) => x > hourAgo);
        attempts.push(now().getTime());
        state.loginAttempts[ipKey] = attempts;
        return { ok: true, attempts: attempts.length };
      });
    },

    async signingKeyDocument() {
      const kid = env.ERANOS_SIGNING_KID;
      const pub = env.ERANOS_SIGNING_PUBLIC_KEY;
      if (!kid || !pub) return null;
      const state = (await store.read()) || emptyState();
      return keyDocument({
        charity: config.name,
        origin: config.origin,
        kid,
        publicKeyRaw: pub,
        validFrom: env.ERANOS_SIGNING_VALID_FROM || "2026-12-01",
        revokedAt: state.revokedKeys?.[kid] || null,
      });
    },
  };
}

export function passcodeMatches(given, expected) {
  if (!given || !expected) return false;
  const a = Buffer.from(String(given));
  const b = Buffer.from(String(expected));
  return a.length === b.length && timingSafeEqual(a, b);
}
