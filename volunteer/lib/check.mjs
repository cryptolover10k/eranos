// Deterministic requirement checks (spec §3.2). Pure function, runs on the
// volunteer's device against their private profile. The model never decides
// a verdict; shift_explainer only explains what this returns.
//
// profile: { ageBand?: "under16"|"16-17"|"18+", certificates?: [{id, validUntil?}],
//            maxLiftKg?: number, languages?: string[], skills?: string[] }
// shift:   { requirements?: [{type, value, label}], ... }
// Returns { verdict: "meets"|"ask_first"|"doesnt_meet", checks: [...] }
// Each check: { type, label, status: "met"|"ask"|"failed"|"note", detail }

const AGE_RANK = { "under16": 0, "16-17": 1, "18+": 2 };

function ageMeets(ageBand, minAge) {
  if (!ageBand || !(ageBand in AGE_RANK)) return "ask";
  const min = Number(minAge);
  if (!Number.isFinite(min)) return "ask";
  // Bands are coarse: "16-17" proves 16, not 17; "18+" proves 18.
  const proven = { "under16": 0, "16-17": 16, "18+": 18 }[ageBand];
  if (proven >= min) return "met";
  // Clearly failed only when the whole band is under the minimum.
  const bandMax = { "under16": 15, "16-17": 17, "18+": Infinity }[ageBand];
  if (bandMax < min) return "failed";
  return "ask"; // e.g. 16-17 band vs min 17: charity must confirm exact age
}

export function checkRequirement(profile, req, today = new Date()) {
  const p = profile || {};
  const label = req.label || String(req.type || "Requirement");
  const base = { type: req.type, label, value: req.value };
  switch (req.type) {
    case "min_age": {
      const s = ageMeets(p.ageBand, req.value);
      return { ...base, status: s, detail: s === "met" ? `Your profile says ${p.ageBand}.`
        : s === "failed" ? `Your profile says ${p.ageBand}; this shift needs ${req.value} or over.`
        : "Your profile doesn't say your age band yet." };
    }
    case "certificate":
    case "licence": {
      const certs = Array.isArray(p.certificates) ? p.certificates : null;
      if (!certs) return { ...base, status: "ask", detail: "Your profile doesn't list certificates yet." };
      const cert = certs.find((c) => c && c.id === req.value);
      if (!cert) return { ...base, status: "ask", detail: "Not on your profile — the charity may accept other proof." };
      if (cert.validUntil) {
        const until = new Date(cert.validUntil + "T23:59:59");
        if (Number.isNaN(until.getTime())) {
          return { ...base, status: "ask", detail: "Your profile lists it, but the expiry date isn't readable — ask the charity." };
        }
        if (until < today) {
          return { ...base, status: "failed", detail: `Your profile says it expired ${cert.validUntil}.` };
        }
        return { ...base, status: "met", detail: `Your profile says valid until ${cert.validUntil}.` };
      }
      return { ...base, status: "met", detail: "Your profile lists it." };
    }
    case "max_lift_kg": {
      const need = Number(req.value);
      if (!Number.isFinite(need)) return { ...base, status: "ask", detail: "The charity didn't state a weight clearly." };
      if (p.maxLiftKg == null) return { ...base, status: "ask", detail: "Your profile doesn't say what you can lift." };
      return Number(p.maxLiftKg) >= need
        ? { ...base, status: "met", detail: `Your profile says up to ${p.maxLiftKg} kg.` }
        : { ...base, status: "failed", detail: `Your profile says up to ${p.maxLiftKg} kg; this shift needs ${need} kg.` };
    }
    case "language": {
      const langs = Array.isArray(p.languages) ? p.languages : null;
      if (!langs || !langs.length) return { ...base, status: "ask", detail: "Your profile doesn't list languages yet." };
      return langs.includes(req.value)
        ? { ...base, status: "met", detail: "Your profile lists it." }
        : { ...base, status: "ask", detail: "Not on your profile — ask the charity how strict this is." };
    }
    case "induction":
      return { ...base, status: "ask", detail: "The charity runs this on the day; they confirm it with you." };
    case "note":
      return { ...base, status: "note", detail: "Worth knowing before you go." };
    default:
      return { ...base, status: "ask", detail: "Your profile can't answer this one; ask the charity." };
  }
}

export function checkShift(profile, shift, today = new Date()) {
  const reqs = Array.isArray(shift?.requirements) ? shift.requirements : [];
  const checks = reqs.map((r) => checkRequirement(profile, r, today));
  let verdict = "meets";
  if (checks.some((c) => c.status === "failed")) verdict = "doesnt_meet";
  else if (checks.some((c) => c.status === "ask")) verdict = "ask_first";
  return { verdict, checks };
}

export const VERDICT_ORDER = { meets: 0, ask_first: 1, doesnt_meet: 2 };
export const VERDICT_LABEL = {
  meets: "Meets",
  ask_first: "Ask first",
  doesnt_meet: "Doesn't meet",
};

export function sortTickets(tickets) {
  return [...tickets].sort((a, b) =>
    (VERDICT_ORDER[a.verdict] - VERDICT_ORDER[b.verdict]) ||
    String(a.shift.start).localeCompare(String(b.shift.start)));
}

// Distance slot, applied on-device: tickets whose known distance is over
// the limit are dropped here and never sent anywhere. Unknown distance
// (no home area in the profile) is kept — the page says so plainly rather
// than silently filtering or silently ignoring the slot.
export function filterTicketsByDistance(tickets, limitKm) {
  const limit = Number(limitKm);
  if (!Number.isFinite(limit) || limit <= 0) return { kept: [...tickets], dropped: [] };
  const kept = [], dropped = [];
  for (const t of tickets) {
    if (t.distanceKm != null && t.distanceKm > limit) dropped.push(t);
    else kept.push(t);
  }
  return { kept, dropped };
}

// Coarse distance on-device from the charity's public coordinates (§3.1).
export function distanceKm(a, b) {
  if (!a || !b || ![a.lat, a.lng, b.lat, b.lng].every(Number.isFinite)) return null;
  const rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(h));
}

// Window edge rule (same as desk): start < to and end > from. A shift that
// only touches the edge is not in the window.
export function inWindow(shift, from, to) {
  if (from && !(new Date(shift.end) > new Date(from))) return false;
  if (to && !(new Date(shift.start) < new Date(to))) return false;
  return true;
}
export function startsBeforeWindow(shift, from) {
  return !!from && new Date(shift.start) < new Date(from);
}
// Skill grouping in code, not the model: matches first, others below.
export function groupTickets(tickets, skills) {
  const want = (skills || []).map((x) => String(x).toLowerCase());
  const matches = [], others = [];
  for (const t of sortTickets(tickets)) {
    const has = (t.shift.skills || []).some((k) => want.includes(String(k).toLowerCase()));
    (want.length && has ? matches : others).push(t);
  }
  return { matches, others };
}
