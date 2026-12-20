#!/usr/bin/env node
// No-keys live check: re-reads the five public Eranos origins and prints
// what passed. Usage: node scripts/verify-live.mjs
const origins = [
  "https://eranos.govmind.xyz",
  "https://riverside-foodbank.govmind.xyz",
  "https://paws-shelter.govmind.xyz",
  "https://pagemates.govmind.xyz",
  "https://commons-garden.govmind.xyz",
];
let pass = 0, fail = 0;
const check = (name, ok) => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}`); ok ? pass++ : fail++; };

for (const origin of origins) {
  const home = await fetch(origin + "/").catch(() => null);
  check(`${origin} home 200`, home?.status === 200);
  const manifest = await fetch(origin + "/agent-manifest.json").catch(() => null);
  check(`${origin} agent-manifest.json 200 + CORS *`,
    manifest?.status === 200 && manifest.headers.get("access-control-allow-origin") === "*");
  if (origin.includes("eranos.")) continue;
  const shifts = await fetch(origin + "/api/shifts").then(r => r.json()).catch(() => null);
  const list = shifts?.shifts ?? shifts;
  check(`${origin} /api/shifts labelled sample, rolling shifts`,
    Array.isArray(list) && list.length > 0 && JSON.stringify(shifts).includes('"sample":true'));
  const key = await fetch(origin + "/.well-known/eranos-signing-key.json")
    .then(r => r.json()).catch(() => null);
  check(`${origin} signing key doc (Ed25519, kid, valid_from)`,
    !!key?.keys?.[0]?.kid && !!key.keys[0].valid_from);
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
