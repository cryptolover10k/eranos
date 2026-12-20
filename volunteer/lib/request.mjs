// Partner request text (spec §1, §4.1): time window + skills only, under
// 140 characters, never names, emails, phones, profile fields or booking
// codes. Built by code from the search, so the model copies it verbatim.

export const MAX_REQUEST_CHARS = 139;

const SKILL_RE = /^[a-z][a-z0-9 +&-]{0,28}$/i;

export function cleanSkills(skills) {
  const out = [];
  for (const s of Array.isArray(skills) ? skills : []) {
    const t = String(s || "").trim().toLowerCase().replace(/\s+/g, " ");
    if (t && SKILL_RE.test(t) && !out.includes(t)) out.push(t);
    if (out.length >= 4) break;
  }
  return out;
}

// search: { whenLabel: "Sat 9 Jan 9:00-13:00", skills: [...] }
export function partnerRequest(search) {
  const when = String(search?.whenLabel || "").trim().replace(/\s+/g, " ").slice(0, 40);
  const skills = cleanSkills(search?.skills);
  let text = `Open shifts ${when}?`;
  if (skills.length) text += ` Skills: ${skills.join(", ")}`;
  // Trim skills from the end until it fits; never truncate mid-word silently.
  while (text.length > MAX_REQUEST_CHARS && skills.length) {
    skills.pop();
    text = `Open shifts ${when}?` + (skills.length ? ` Skills: ${skills.join(", ")}` : "");
  }
  if (text.length > MAX_REQUEST_CHARS) text = text.slice(0, MAX_REQUEST_CHARS).trimEnd();
  return text;
}

export function signUpRequest(shiftId) {
  const id = String(shiftId || "").replace(/[^a-z0-9-]/gi, "").slice(0, 80);
  return `Sign me up for shift ${id}. I will type my details in your window.`;
}

export function collectRequest() {
  return "Collect my signed hours records. I will type my booking code in your window.";
}

// Privacy guard used by tests and before any partner call is composed:
// the request must not contain any of the volunteer's private strings.
export function requestLeaks(request, privateStrings) {
  const text = String(request || "").toLowerCase();
  const leaks = [];
  for (const s of privateStrings || []) {
    const needle = String(s || "").trim().toLowerCase();
    if (needle.length >= 3 && text.includes(needle)) leaks.push(s);
  }
  if (/[\w.+-]+@[\w-]+\.[\w.]+/.test(text)) leaks.push("email-shaped text");
  const scrubbed = text.replace(/\d{1,2}:\d{2}/g, "").replace(/\d{4}-\d{2}-\d{2}/g, "").replace(/\b\d{1,2} (jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\b/g, "");
  if (/(\+?\d[\s-]?){7,}\d/.test(scrubbed)) leaks.push("phone-shaped text");
  return leaks;
}
