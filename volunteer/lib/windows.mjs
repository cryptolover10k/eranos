// Rolling time windows so sample queries never go stale (DECISIONS
// conflict 10). Extracted from app.js so tests/scenarios can pin the
// default window (next Saturday morning) against each charity's seeds.
//
// Windows are anchored to charity time (UTC, where the sample desks
// materialise their seed shifts), not the visitor's timezone. Anchoring
// to the visitor made the default Saturday 9:00-13:00 window empty for
// judges in the Americas (17:00-21:00 UTC, after every seed shift) and
// east of UTC+13. Labels say UTC so the request a desk receives is
// unambiguous; ticket times still render in the visitor's timezone.
const fmtDay = (iso) => new Date(iso).toLocaleDateString("en-GB", { weekday: "short", timeZone: "UTC" });
const fmtDate = (iso) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

export function windows(now = new Date()) {
  const at = (addDays, h) =>
    new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + addDays, h));
  const nextDow = (dow, h) => { let add = (dow - now.getUTCDay() + 7) % 7; if (add === 0 && at(0, h) <= now) add = 7; return at(add, h); };
  const label = (d, part) => `${fmtDay(d)} ${fmtDate(d)}, ${part} (charity time)`;
  const satAm = nextDow(6, 9), satPm = nextDow(6, 13), sunAm = nextDow(0, 10);
  const weekEnd = at(7, 23);
  return [
    { id: "sat-morning", label: label(satAm, "morning"), whenLabel: `${fmtDay(satAm)} ${fmtDate(satAm)} 9:00-13:00 UTC`, from: satAm.toISOString(), to: new Date(satAm.getTime() + 4 * 36e5).toISOString() },
    { id: "sat-afternoon", label: label(satPm, "afternoon"), whenLabel: `${fmtDay(satPm)} ${fmtDate(satPm)} 13:00-17:00 UTC`, from: satPm.toISOString(), to: new Date(satPm.getTime() + 4 * 36e5).toISOString() },
    { id: "sun-morning", label: label(sunAm, "morning"), whenLabel: `${fmtDay(sunAm)} ${fmtDate(sunAm)} 10:00-13:00 UTC`, from: sunAm.toISOString(), to: new Date(sunAm.getTime() + 3 * 36e5).toISOString() },
    { id: "this-week", label: "this week", whenLabel: `this week to ${fmtDay(weekEnd)} ${fmtDate(weekEnd)} UTC`, from: now.toISOString(), to: weekEnd.toISOString() },
  ];
}
