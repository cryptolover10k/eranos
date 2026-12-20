#!/usr/bin/env node
// Build a loopback variant of the volunteer site for local runs: same files,
// but peer URLs point at the four charity dev origins (phase 2 ports) instead
// of the production govmind.xyz subdomains. The committed volunteer/ stays
// production-shaped; this copy is generated, never edited by hand.
// Usage: node scripts/build-dev.mjs [outDir]   (default /tmp/eranos-volunteer-dev)
import { cp, readFile, rm, writeFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { CHARITIES } from "../lib/charities.mjs";

const out = process.argv[2] || "/tmp/eranos-volunteer-dev";
const src = new URL("../", import.meta.url).pathname;
await rm(out, { recursive: true, force: true });
await cp(src, out, { recursive: true });

let hocon = await readFile(`${out}/eranos_helper.hocon`, "utf8");
const manifest = JSON.parse(await readFile(`${out}/agent-manifest.json`, "utf8"));
for (const c of CHARITIES) {
  hocon = hocon.replaceAll(`${c.origin}/${c.network}`, `${c.devOrigin}/${c.network}`);
}
manifest.allowed_peers = CHARITIES.map((c) => c.devOrigin);
await writeFile(`${out}/eranos_helper.hocon`, hocon);
await writeFile(`${out}/agent-manifest.json`, JSON.stringify(manifest, null, 2));

const builder = new URL("../../upstream-agentic-web/skills/agentify-website/scripts/build_network.mjs", import.meta.url).pathname;
execFileSync("node", [builder, `${out}/eranos_helper.hocon`, "--manifest", `${out}/agent-manifest.json`],
  { stdio: "inherit" });
console.log(`Dev variant ready at ${out} (peers: ${manifest.allowed_peers.join(", ")})`);
