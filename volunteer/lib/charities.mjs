// The four sample charities (fictional, labelled everywhere they appear).
// Production origins are govmind.xyz subdomains (Francis's hosting decision,
// DECISIONS.md); on loopback the page talks to the local dev origins phase 2
// used, so the whole network runs on one machine. Agent peer URLs live in
// eranos_helper.hocon (production) and in the generated dev variant
// (scripts/build-dev.mjs) — never hand-edit generated network files.

export const CHARITIES = [
  { slug: "riverside-foodbank", name: "Riverside Food Bank", network: "riverside_foodbank_desk",
    origin: "https://riverside-foodbank.govmind.xyz", devOrigin: "http://127.0.0.1:8091",
    monogram: "R", accent: "#B9472A", pastel: "#F8E1DA", lat: 51.512, lng: -0.118,
    blurb: "Weekend food parcels for local families." },
  { slug: "paws-shelter", name: "Paws Shelter", network: "paws_shelter_desk",
    origin: "https://paws-shelter.govmind.xyz", devOrigin: "http://localhost:8092",
    monogram: "P", accent: "#2A4D40", pastel: "#DDEFE4", lat: 51.53, lng: -0.1,
    blurb: "Dogs, cats and the people who walk them." },
  { slug: "pagemates", name: "Pagemates", network: "pagemates_desk",
    origin: "https://pagemates.govmind.xyz", devOrigin: "http://[::1]:8093",
    monogram: "P", accent: "#8A5A1F", pastel: "#FBEBD0", lat: 51.52, lng: -0.09,
    blurb: "Reading buddies and homework club." },
  { slug: "commons-garden", name: "Commons Garden", network: "commons_garden_desk",
    origin: "https://commons-garden.govmind.xyz", devOrigin: "http://localhost:8094",
    monogram: "G", accent: "#2E7A57", pastel: "#E4EFE2", lat: 51.5, lng: -0.13,
    blurb: "A shared garden everyone tends." },
];

export function isLoopback(hostname) {
  return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "::1" || hostname === "[::1]";
}

export function charityOrigin(charity, hostname = globalThis.location?.hostname || "") {
  return isLoopback(hostname) ? charity.devOrigin : charity.origin;
}

export function charityBySlug(slug) {
  return CHARITIES.find((c) => c.slug === slug) || null;
}

export function charityByOrigin(origin) {
  return CHARITIES.find((c) => c.origin === origin || c.devOrigin === origin) || null;
}

// Page limit: at most 4 charities per search (runtime budget is also
// 4 partner calls/message, 1/partner). Returns refusal text or null.
export function charityLimitRefusal(selectedSlugs, addingSlug) {
  if (selectedSlugs.includes(addingSlug)) return null;
  if (selectedSlugs.length >= 4) return "Up to 4 at a time.";
  return null;
}
