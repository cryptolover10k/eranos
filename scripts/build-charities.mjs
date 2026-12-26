#!/usr/bin/env node
// Generate the four sample charity sites from desk-template/.
// Each charity is a self-contained deployable copy (runtime included) with
// its own config, skin, manifest and network. Re-run after template changes;
// generated files are committed so each origin can deploy as-is.
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const template = join(root, "desk-template");
const charities = JSON.parse(await readFile(join(root, "scripts/charities.json"), "utf8"));
const buildNetwork = join(root, "upstream-agentic-web/skills/agentify-website/scripts/build_network.mjs");

for (const c of charities) {
  const dest = join(root, "charities", c.slug);
  // Preserve nothing generated: rebuild from template each time.
  await rm(dest, { recursive: true, force: true });
  await mkdir(dest, { recursive: true });
  await cp(template, dest, {
    recursive: true,
    filter: (src) => !src.includes(".local-state") && !src.endsWith("network.hocon.tmpl"),
  });
  const config = {
    slug: c.slug, name: c.name, sample: true,
    origin: `https://${c.slug}.govmind.xyz`,
    volunteerOrigin: "https://eranos.govmind.xyz",
    devVolunteerOrigin: "http://127.0.0.1:8090",
    network: c.network, frontAgent: c.frontAgent, bookingPrefix: c.bookingPrefix,
    address: c.address, lat: c.lat, lng: c.lng, contact: c.contact,
    tagline: c.tagline, about: c.about, whatToBring: c.whatToBring,
    accent: c.accent, monogram: c.monogram, seedShifts: c.seedShifts,
  };
  await writeFile(join(dest, "charity.config.json"), JSON.stringify(config, null, 2) + "\n");
  await writeFile(join(dest, "skin.css"), `:root{--accent:${c.accent};--btn:${c.accent}}\n`);
  // Stamp per-charity static HTML (title/name/tagline/meta/OG) so the page
  // is correct before JS runs and in link previews; app.js re-sets the same
  // values from charity.config.json at runtime.
  const escHtml = (x) => String(x).replace(/[&<>"]/g, (ch) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[ch]));
  const stamps = {
    __CHARITY_NAME__: c.name, __CHARITY_TAGLINE__: c.tagline,
    __CHARITY_ABOUT__: c.about, __CHARITY_ADDRESS__: c.address,
    __CHARITY_ORIGIN__: config.origin, __CHARITY_HOST__: `${c.slug}.govmind.xyz`,
  };
  for (const page of ["index.html", "volunteer.html", "desk/index.html"]) {
    let html = await readFile(join(dest, page), "utf8");
    for (const [k, v] of Object.entries(stamps)) html = html.replaceAll(k, escHtml(v));
    if (html.includes("__CHARITY_")) throw new Error(`${c.slug}/${page}: unstamped placeholder left`);
    await writeFile(join(dest, page), html);
  }
  const tmpl = await readFile(join(template, "network.hocon.tmpl"), "utf8");
  await writeFile(
    join(dest, `${c.network}.hocon`),
    tmpl.replaceAll("__CHARITY_NAME__", c.name)
      .replaceAll("__FRONT_AGENT__", c.frontAgent),
  );
  const manifest = {
    brand: `${c.name} volunteer desk`,
    networks: [{
      name: c.network, front_man: c.frontAgent, hocon: `./${c.network}.network.json`,
      description: `Volunteer desk for ${c.name}: open shifts, requirements, sign-up and signed hours records. Sample charity.`,
      tags: ["agentified-website", "volunteering"],
      sample_queries: ["What volunteer shifts are open this weekend?", "What do I need to bring?", "Sign me up for the Saturday shift", "Collect my signed hours record"],
    }],
    llm_router: { base_url: "https://api.otari.ai/api/v1", mock: false, byok_router: "https://api.otari.ai/api/v1" },
    allowed_peers: [],
    peer_policy: { mode: "closed", deny_origins: [], note: "This desk calls no partner sites. Other sites may call it after the visitor agrees." },
    agent_mcp: { protocol: "nsdeploy-agent-mcp/v1", network: c.network, front_man: c.frontAgent, available: false, reason: "This is a static bundle; a public MCP facade requires an application host." },
    theme: { primary: "#1E3B30" },
    linking: {
      protocol: "nsdeploy-link/v1",
      exports: [{ network: c.network, front_man: c.frontAgent, aliases: [c.network, c.frontAgent], url: c.network }],
      imports: [], link_updates: { mode: "browser-local" },
    },
    deployment: { mode: "static", self_contained_runtime: true, browser_mock: false, direct_byok: true, direct_mcp_requires_cors: true, public_mcp_facade: false },
    actions: {
      version: 1, module: "./site-actions.js", bridge: "./bridge/action-bridge.html",
      agentTools: ["list_open_shifts", "get_desk_info", "sign_up", "collect_records"],
    },
  };
  await writeFile(join(dest, "agent-manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
  await mkdir(join(dest, "bridge"), { recursive: true });
  await writeFile(join(dest, "bridge/agent-manifest.json"), JSON.stringify({
    networks: [{ name: c.network }],
    actions: { version: 1, module: "./bridge-actions.js" },
  }, null, 2) + "\n");
  await writeFile(join(dest, "SAMPLE.md"),
    `# ${c.name} (sample charity)\n\nFictional sample charity for Eranos, generated from \`desk-template/\` by \`scripts/build-charities.mjs\`. Do not edit generated copies by hand; edit the template or \`scripts/charities.json\` and regenerate.\n\nLocal dev: \`ERANOS_STAFF_PASSCODE=dev ERANOS_STORE_FILE=/tmp/${c.slug}.json node scripts/dev-server.mjs --port ${c.devPort} --host ${c.devHost}\`\n`);
  const out = execFileSync("node", [buildNetwork, join(dest, `${c.network}.hocon`), "--manifest", join(dest, "agent-manifest.json")], { encoding: "utf8" });
  console.log(`== ${c.slug}\n${out.trim()}`);
}
console.log("All charities generated.");
