// On-device state (Eranos-origin localStorage only). The profile never
// enters sly_data and is never sent to a peer (DECISIONS conflict 13):
// website_check_shifts reads it here, inside the action, and returns only
// verdicts. Bookings and signed records also live only on this device.

const KEYS = {
  profile: "eranos-profile-v1",
  search: "eranos-search-v1",
  results: "eranos-results-v1",
  bookings: "eranos-bookings-v1",
  records: "eranos-records-v1",
  activity: "eranos-activity-v1",
  overrides: "eranos-link-overrides-v1",
};

function read(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}
function write(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* full/blocked: page still works */ }
}

export const Store = {
  KEYS,
  profile: () => read(KEYS.profile, null),
  saveProfile: (p) => write(KEYS.profile, p),
  deleteProfile: () => localStorage.removeItem(KEYS.profile),

  search: () => read(KEYS.search, null),
  saveSearch: (s) => write(KEYS.search, s),

  results: () => read(KEYS.results, null),
  saveResults: (r) => write(KEYS.results, r),

  bookings: () => read(KEYS.bookings, []),
  saveBooking(booking) {
    const list = Store.bookings();
    const i = list.findIndex((b) =>
      (booking.bookingCode && b.bookingCode === booking.bookingCode) ||
      (b.charitySlug === booking.charitySlug && b.shiftId === booking.shiftId && !b.bookingCode));
    if (i >= 0) list[i] = { ...list[i], ...booking };
    else list.push(booking);
    write(KEYS.bookings, list);
    return list;
  },
  deleteBookings: () => localStorage.removeItem(KEYS.bookings),

  records: () => read(KEYS.records, []),
  saveRecords(envelopes) {
    const list = Store.records();
    let added = 0;
    for (const env of envelopes || []) {
      if (!env?.record?.record_id) continue;
      if (list.some((e) => e.record.record_id === env.record.record_id)) continue;
      list.push(env);
      added++;
    }
    write(KEYS.records, list);
    return added;
  },
  deleteRecords: () => localStorage.removeItem(KEYS.records),

  activity: () => read(KEYS.activity, []),
  logActivity(entry) {
    const list = Store.activity();
    list.unshift({ at: new Date().toISOString(), ...entry });
    write(KEYS.activity, list.slice(0, 200));
  },
  clearActivity: () => localStorage.removeItem(KEYS.activity),

  overrides: () => read(KEYS.overrides, {}),
  saveOverride(slug, origin) {
    const all = Store.overrides();
    if (origin) all[slug] = origin; else delete all[slug];
    write(KEYS.overrides, all);
  },

  deleteEverything() {
    for (const key of Object.values(KEYS)) localStorage.removeItem(key);
  },
};
