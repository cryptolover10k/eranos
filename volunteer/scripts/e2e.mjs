#!/usr/bin/env node
// Full local end-to-end (phase 3 evidence): 5 origins up, scripted model
// (no API key — the router endpoint is intercepted and answered locally),
// consent cards, tickets with verdicts, sign-up window on the charity
// origin, staff sign, collect window, passport stamp, /verify genuine +
// tampered. Throwaway dev keys/passcode in /tmp, never committed.
// Needs playwright-core:  npm i playwright-core  (in /tmp/eranos-e2e)
import { spawn, execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { generateKeyPair } from "../../desk-template/lib/signing.mjs";
import { CHARITIES } from "../lib/charities.mjs";

const PW = process.env.PLAYWRIGHT_CORE || "/tmp/eranos-e2e/node_modules/playwright-core/index.mjs";
const { chromium } = await import(PW);
const CHROME = process.env.CHROME || `${process.env.HOME}/.cache/ms-playwright/chromium-1259/chrome-linux64/chrome`;
const SHOTS = new URL("../../build-evidence/", import.meta.url).pathname;
mkdirSync(SHOTS, { recursive: true });
mkdirSync("/tmp/eranos-e2e-state", { recursive: true });

const log = (...a) => console.log("[e2e]", ...a);
const assert = (cond, msg) => { if (!cond) throw new Error(`ASSERT: ${msg}`); log("ok -", msg); };

// --- build dev variant + start 5 origins ---
execFileSync("node", [new URL("./build-dev.mjs", import.meta.url).pathname], { stdio: "inherit" });
const children = [];
function serve(cmd, args, env) {
  const child = spawn("node", args, { env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"] });
  child.stderr.on("data", (d) => process.stderr.write(`[${cmd}] ${d}`));
  children.push(child);
  return child;
}
for (const c of CHARITIES) {
  const keys = generateKeyPair();
  const port = new URL(c.devOrigin).port;
  const host = new URL(c.devOrigin).hostname.replace(/^\[|\]$/g, "");
  serve(c.slug, [`${new URL(`../../charities/${c.slug}/scripts/dev-server.mjs`, import.meta.url).pathname}`,
    "--port", port, "--host", host], {
    ERANOS_STAFF_PASSCODE: "dev-passcode",
    ERANOS_SIGNING_PRIVATE_KEY: keys.privateKeyPkcs8,
    ERANOS_SIGNING_PUBLIC_KEY: keys.publicKeyRaw,
    ERANOS_SIGNING_KID: "2026-12",
    ERANOS_SIGNING_VALID_FROM: "2026-12-01",
    ERANOS_ORIGIN: c.devOrigin,
    ERANOS_STORE_FILE: `/tmp/eranos-e2e-state/${c.slug}.json`,
  });
}
serve("volunteer", [new URL("./dev-server.mjs", import.meta.url).pathname,
  "--port", "8090", "--root", "/tmp/eranos-volunteer-dev"], {});
const waitFor = async (url) => {
  for (let i = 0; i < 60; i++) {
    try { if ((await fetch(url)).ok) return; } catch { /* retry */ }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`server never came up: ${url}`);
};
await waitFor("http://127.0.0.1:8090/agent-manifest.json");
for (const c of CHARITIES) await waitFor(`${c.devOrigin}/agent-manifest.json`);
log("5 origins up");

// --- scripted model ---
let shiftId = null;
function scriptedReply(body) {
  const tools = (body.tools || []).map((t) => t.function.name);
  const msgs = body.messages || [];
  const toolResults = msgs.filter((m) => m.role === "tool").length;
  const lastUser = [...msgs].reverse().find((m) => m.role === "user")?.content || "";
  const call = (name, args = {}) => ({ tool: name, args });
  if (tools.includes("website_list_open_shifts")) {
    if (/sign me up/i.test(lastUser) && toolResults === 0) {
      const id = /shift ([a-z0-9-]+)/i.exec(lastUser)?.[1];
      return call("website_sign_up", { shiftId: id });
    }
    if (/collect/i.test(lastUser) && toolResults === 0) return call("website_collect_records", {});
    if (toolResults === 0) return call("website_list_open_shifts", { skills: ["cooking"] });
    return { text: "Here are our open shifts, as listed by the desk." };
  }
  if (tools.includes("website_get_search")) {
    if (/collect/i.test(lastUser)) {
      return [call("riverside_foodbank_desk", { request: "Collect my signed hours records. I will type my booking code in your window." }),
        call("website_save_records"), { text: "Your signed records are in your Hours passport." }][toolResults];
    }
    if (/sign me up/i.test(lastUser)) {
      return [call("riverside_foodbank_desk", { request: `Sign me up for shift ${shiftId}. I will type my details in your window.` }),
        call("website_save_booking", { charity: "riverside-foodbank", shiftId, shiftTitle: "Saturday kitchen prep" }),
        { text: "You're booked. Your booking code is shown privately above." }][toolResults];
    }
    const seq = [
      call("website_get_search"),
      call("riverside_foodbank_desk", { request: lastUser.match(/"([^"]+)"/)?.[1] || "Open shifts this Saturday? Skills: cooking" }),
      call("website_check_shifts", { charity: "riverside-foodbank" }),
      call("paws_shelter_desk", { request: lastUser.match(/"([^"]+)"/)?.[1] || "Open shifts this Saturday? Skills: cooking" }),
      call("website_check_shifts", { charity: "paws-shelter" }),
      call("pagemates_desk", { request: lastUser.match(/"([^"]+)"/)?.[1] || "Open shifts this Saturday? Skills: cooking" }),
      call("website_check_shifts", { charity: "pagemates" }),
      call("website_record_results", { charities: [
        { slug: "riverside-foodbank", status: "answered" },
        { slug: "paws-shelter", status: "answered" },
        { slug: "pagemates", status: "answered" }] }),
      { text: "Tickets are on the Results screen, checked against your profile on this device." },
    ];
    return seq[Math.min(toolResults, seq.length - 1)];
  }
  return { text: "Done." };
}
function sse(reply) {
  const delta = reply.tool
    ? { tool_calls: [{ index: 0, id: `call-${Date.now()}`, type: "function",
        function: { name: reply.tool, arguments: JSON.stringify(reply.args || {}) } }] }
    : { content: reply.text };
  const chunk = { model: "scripted-e2e", choices: [{ delta, finish_reason: reply.tool ? "tool_calls" : "stop" }] };
  return `data: ${JSON.stringify(chunk)}\n\ndata: [DONE]\n\n`;
}

const browser = await chromium.launch({ executablePath: CHROME, args: ["--no-sandbox"] });
const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
const page = await context.newPage();
page.on("pageerror", (e) => log("pageerror:", e.message));
await page.route("**/chat/completions", async (route) => {
  const body = JSON.parse(route.request().postData() || "{}");
  await route.fulfill({ status: 200, contentType: "text/event-stream", body: sse(scriptedReply(body)) });
});

try {
  await page.goto("http://127.0.0.1:8090/");
  await page.click("#setup-profile");
  await page.waitForSelector("#profile-dialog[open]");
  await page.fill('input[name="firstName"]', "Ada");
  await page.selectOption('select[name="ageBand"]', "18+");
  await page.check('input[name="cert"][value="food_hygiene_l2"]');
  await page.fill('input[name="maxLiftKg"]', "10");
  await page.fill('input[name="languages"]', "en, yo");
  await page.selectOption('select[name="homeArea"]', "Riverside");
  await page.screenshot({ path: `${SHOTS}01-profile-setup.png` });
  await page.click('#profile-form button[type="submit"]');
  await page.waitForSelector("#ask-btn");
  log("profile saved on device");
  await page.screenshot({ path: `${SHOTS}02-find-shifts.png`, fullPage: true });

  // Connect a fake key; router is intercepted, no real provider is called.
  await page.fill("#ns-key", "scripted-e2e-fake-key");
  await page.click("#ns-apply");
  await page.waitForFunction(() => document.querySelector("#assistant-status")?.textContent.includes("connected"), null, { timeout: 15000 });
  log("assistant connected (scripted router)");

  // Search via assistant: consent card per charity.
  await page.click("#ask-btn");
  for (let i = 0; i < 3; i++) {
    const allow = page.locator('.ns-consent-actions button[data-d="allow"]').first();
    await allow.waitFor({ timeout: 30000 });
    const cardText = await page.locator(".ns-consent").last().innerText();
    assert(!/Ada|food_hygiene|07700/i.test(cardText), `consent card ${i + 1} shows no profile data`);
    if (i === 0) await page.screenshot({ path: `${SHOTS}03-consent-card.png` });
    await allow.click();
  }
  try {
    await page.waitForFunction(() => document.querySelectorAll(".ticket").length >= 3, null, { timeout: 60000 });
  } catch (e) {
    log("VIEW:", (await page.locator("#view").innerText()).slice(0, 800));
    log("CHAT:", (await page.locator("#ns-msgs").innerText()).slice(-2000));
    log("RESULTS:", await page.evaluate(() => localStorage.getItem("eranos-results-v1")));
    throw e;
  }
  await page.waitForFunction(() => !document.querySelector("#view")?.textContent.includes("waiting for you"), null, { timeout: 60000 });
  const resultsText = await page.locator("#view").innerText();
  assert(/Meets/.test(resultsText), "results show a Meets verdict");
  assert(/Ask first/.test(resultsText), "results show an Ask first verdict");
  await page.screenshot({ path: `${SHOTS}04-results.png`, fullPage: true });
  log("tickets rendered with verdicts");

  // Open Riverside kitchen-prep ticket, sign up via charity window.
  const ticket = page.locator(".ticket", { hasText: "Saturday kitchen prep" }).first();
  await ticket.locator("a", { hasText: "Open ticket" }).click();
  await page.waitForSelector(".hero-ticket");
  await page.screenshot({ path: `${SHOTS}05-shift-ticket.png`, fullPage: true });
  shiftId = decodeURIComponent(new URL(page.url()).hash.split("/").pop());
  await page.click('a[href^="#/sign-up/"]');
  await page.waitForSelector("#signup-agent");
  await page.screenshot({ path: `${SHOTS}06-sign-up.png`, fullPage: true });
  const popupPromise = context.waitForEvent("page", { timeout: 60000 });
  await page.click("#signup-agent");
  const allow2 = page.locator('.ns-consent-actions button[data-d="allow"]').first();
  await allow2.waitFor({ timeout: 30000 });
  await allow2.click();
  const openBtn = page.locator('button[data-d="open"]').first();
  await openBtn.waitFor({ timeout: 30000 });
  await openBtn.click();
  const popup = await popupPromise;
  popup.on("console", (m) => log("popup console:", m.type(), m.text()));
  popup.on("pageerror", (e) => log("popup pageerror:", e.message));
  await popup.waitForLoadState("domcontentloaded");
  assert(popup.url().startsWith("http://127.0.0.1:8091"), `sign-up window is on charity origin (${popup.url()})`);
  try { await popup.waitForSelector('input[name="name"]', { timeout: 30000 }); }
  catch (e) { log("POPUP:", (await popup.locator("body").innerText()).slice(0, 1000));
    log("CHAT:", (await page.locator("#ns-msgs").innerText()).slice(-1500)); throw e; }
  await popup.fill('input[name="name"]', "Ada Okafor");
  await popup.fill('input[name="phone"]', "07700900123");
  await popup.screenshot({ path: `${SHOTS}07-charity-window.png` });
  await popup.click('button[type="submit"]');
  await page.waitForFunction(() => location.hash === "#/mine", null, { timeout: 60000 });
  const mineText = await page.locator("#view").innerText();
  const code = /RFB-SH-[A-Z0-9]{4}/.exec(mineText)?.[0];
  assert(code, `booking code saved to My shifts via sly_data (${code})`);
  await page.screenshot({ path: `${SHOTS}08-my-shifts.png`, fullPage: true });

  // Staff: login, mark attended, sign (HTTP, same endpoints the desk UI uses).
  const login = await fetch("http://127.0.0.1:8091/api/staff/login", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ passcode: "dev-passcode" }) });
  const cookie = login.headers.get("set-cookie")?.split(";")[0];
  assert(login.ok && cookie, "staff login");
  const staff = async (path, body) => {
    const r = await fetch(`http://127.0.0.1:8091${path}`, { method: "POST",
      headers: { "content-type": "application/json", cookie }, body: JSON.stringify(body) });
    return r.json();
  };
  const bookings = await (await fetch("http://127.0.0.1:8091/api/staff/state", { headers: { cookie } })).json();
  const booking = bookings.bookings.find((b) => b.id === code);
  assert(booking, "staff sees the booking");
  assert((await staff("/api/staff/mark", { bookingId: code, status: "attended" })).ok, "marked attended");
  const signed = await staff("/api/staff/sign", { bookingId: code, hours: 3 });
  assert(signed.ok, "staff signed the record");

  // Collect via charity window (shift date is future; collect anyway — desk
  // releases signed records to whoever holds the code, by design).
  await page.evaluate(() => { location.hash = "#/passport"; });
  await page.waitForSelector("#paste-record");
  const collectPopupPromise = context.waitForEvent("page", { timeout: 60000 });
  await page.evaluate(() => {
    document.querySelector("#ns-input").value =
      'Collect my signed hours records from Riverside Food Bank. Send exactly this request: "Collect my signed hours records. I will type my booking code in your window." Then save the records to my passport.';
    document.querySelector("#ns-send").click();
  });
  // App.pending is set by the My-shifts button; set it the same way here.
  await page.evaluate(async () => {
    const { App } = await import("./app.js");
    App.pending = { kind: "collect", charitySlug: "riverside-foodbank", at: Date.now() };
  });
  const allow3 = page.locator('.ns-consent-actions button[data-d="allow"]').first();
  await allow3.waitFor({ timeout: 30000 });
  await allow3.click();
  const openBtn2 = page.locator('button[data-d="open"]').first();
  await openBtn2.waitFor({ timeout: 30000 });
  await openBtn2.click();
  const popup2 = await collectPopupPromise;
  await popup2.waitForLoadState("domcontentloaded");
  assert(popup2.url().startsWith("http://127.0.0.1:8091"), "collect window is on charity origin");
  await popup2.waitForSelector('input[name="bookingCode"]', { timeout: 30000 });
  await popup2.fill('input[name="bookingCode"]', code);
  await popup2.fill('input[name="phoneLast4"]', "0123");
  await popup2.click('button[type="submit"]');
  await page.waitForFunction(() => document.querySelector(".stamp") !== null, null, { timeout: 60000 });
  await page.waitForFunction(() =>
    document.querySelector("[data-stamp-status]")?.textContent.includes("Signature valid"), null, { timeout: 30000 });
  log("passport stamp added, signature valid");
  await page.screenshot({ path: `${SHOTS}09-passport.png`, fullPage: true });

  // Verify link genuine, tampered fails.
  const envelope = await page.evaluate(() => JSON.parse(localStorage.getItem("eranos-records-v1"))[0]);
  const frag = Buffer.from(JSON.stringify(envelope)).toString("base64url");
  await page.goto(`http://127.0.0.1:8090/verify/#r=${frag}`);
  await page.waitForFunction(() => document.querySelector("#verify-result")?.textContent.includes("Genuine"), null, { timeout: 30000 });
  log("verify link: Genuine");
  await page.screenshot({ path: `${SHOTS}10-verify-genuine.png`, fullPage: true });
  const tampered = { record: { ...envelope.record, hours: 30 }, sig: envelope.sig };
  await page.fill("#paste-record", JSON.stringify(tampered));
  await page.click("#check-record");
  await page.waitForFunction(() => document.querySelector("#verify-result")?.textContent.includes("Not genuine"), null, { timeout: 30000 });
  log("tampered record: Not genuine");
  await page.screenshot({ path: `${SHOTS}11-verify-tampered.png`, fullPage: true });

  writeFileSync(`${SHOTS}e2e-summary.json`, JSON.stringify({
    at: new Date().toISOString(), bookingCode: code, shiftId,
    recordId: envelope.record.record_id, screenshots: 11 }, null, 2));
  log("E2E PASS");
} finally {
  await browser.close().catch(() => {});
  for (const c of children) c.kill();
}
