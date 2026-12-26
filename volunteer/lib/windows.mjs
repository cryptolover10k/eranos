// Rolling time windows so sample queries never go stale (DECISIONS
// conflict 10). Extracted from app.js so tests/scenarios can pin the
// default window (next Saturday morning) against each charity's seeds.
const fmtDay = (iso) => new Date(iso).toLocaleDateString("en-GB", { weekday: "short" });
const fmtDate = (iso) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

export function windows(now = new Date()) {
  const at = (addDays, h) => { const d = new Date(now); d.setDate(d.getDate() + addDays); d.setHours(h, 0, 0, 0); return d; };
  const nextDow = (dow, h) => { let add = (dow - now.getDay() + 7) % 7; if (add === 0 && at(0, h) <= now) add = 7; return at(add, h); };
  const label = (d, part) => `${fmtDay(d)} ${fmtDate(d)}, ${part}`;
  const satAm = nextDow(6, 9), satPm = nextDow(6, 13), sunAm = nextDow(0, 10);
  const weekEnd = at(7, 23);
  return [
    { id: "sat-morning", label: label(satAm, "morning"), whenLabel: `${fmtDay(satAm)} ${fmtDate(satAm)} 9:00-13:00`, from: satAm.toISOString(), to: new Date(satAm.getTime() + 4 * 36e5).toISOString() },
    { id: "sat-afternoon", label: label(satPm, "afternoon"), whenLabel: `${fmtDay(satPm)} ${fmtDate(satPm)} 13:00-17:00`, from: satPm.toISOString(), to: new Date(satPm.getTime() + 4 * 36e5).toISOString() },
    { id: "sun-morning", label: label(sunAm, "morning"), whenLabel: `${fmtDay(sunAm)} ${fmtDate(sunAm)} 10:00-13:00`, from: sunAm.toISOString(), to: new Date(sunAm.getTime() + 3 * 36e5).toISOString() },
    { id: "this-week", label: "this week", whenLabel: `this week to ${fmtDay(weekEnd)} ${fmtDate(weekEnd)}`, from: now.toISOString(), to: weekEnd.toISOString() },
  ];
}
