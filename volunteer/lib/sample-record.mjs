// Sample record really signed by the live Riverside desk (record RFB-R-RM3B,
// signed 2026-12-20; invented test name, labelled Sample wherever shown).
// Used by /verify sample buttons and Conformance tampered/revoked demos.
// No live key is revoked for these demos: the revoked case edits a local
// copy of the published key document in the browser only.
export const SAMPLE_ENVELOPE = {
  record: {
    v: 1, record_id: "RFB-R-RM3B",
    charity_origin: "https://riverside-foodbank.govmind.xyz",
    charity_name: "Riverside Food Bank",
    volunteer_name: "KV TEST (fictional) - delete me",
    shift_title: "Saturday kitchen prep", date: "2026-12-26",
    hours: 3, issued_at: "2026-12-20T20:17:11Z", kid: "2026-12",
  },
  sig: "Q70ccD-jZ4WNI_EYE9fUXhlBb5eVigb7uTssJfSCRlQh6ASG9MNBBvjXLa5LDsmQDpE9YthPgE4TB2-aRTntBg",
};
