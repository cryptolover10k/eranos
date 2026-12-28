// Eranos volunteer site (spec §4, §9.3). One page, hash-routed views, so the
// assistant, profile and results live together (DECISIONS conflict 7).
// Every view works if the assistant fails: direct checks fetch each charity's
// public shift list after the visitor's permission, sign-up and collect link
// to the charity's own page, and the passport verifies locally.
import { CHARITIES, charityByOrigin, charityBySlug, charityLimitRefusal, charityOrigin } from "./lib/charities.mjs";
import { VERDICT_LABEL, checkShift, distanceKm, filterTicketsByDistance, groupTickets, inWindow, sortTickets, startsBeforeWindow } from "./lib/check.mjs";
import { collectRequest, partnerRequest, signUpRequest } from "./lib/request.mjs";
import { Store } from "./lib/store.mjs";
import { windows } from "./lib/windows.mjs";
import { envelopeToFragment, fetchKeyDoc, parseEnvelopes, verifyEnvelope, verifyRecord } from "./lib/verify.mjs";
import { SAMPLE_ENVELOPE } from "./lib/sample-record.mjs";

const $ = (sel, root = document) => root.querySelector(sel);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmtDay = (iso) => new Date(iso).toLocaleDateString("en-GB", { weekday: "short" });
const fmtDate = (iso) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
const fmtTime = (iso) => new Date(iso).toLocaleTimeString("en-GB", { hour: "numeric", minute: "2-digit" }).toLowerCase();
const fmtFull = (iso) => `${fmtDay(iso)} ${fmtDate(iso)}, ${fmtTime(iso)}`;
const hoursOf = (shift) => Math.round(((new Date(shift.end) - new Date(shift.start)) / 36e5) * 10) / 10;

const SKILLS = ["cooking", "reading with kids", "gardening", "dog walking", "welcoming",
  "sorting", "cleaning", "driving", "languages", "homework"];
const AREAS = [
  { label: "Riverside", lat: 51.512, lng: -0.118 },
  { label: "Northgate", lat: 51.53, lng: -0.1 },
  { label: "Old Town", lat: 51.52, lng: -0.09 },
  { label: "Garden Quarter", lat: 51.5, lng: -0.13 },
];
const CERTS = [
  { id: "food_hygiene_l2", label: "Food hygiene level 2" },
  { id: "first_aid", label: "First aid" },
  { id: "dbs_basic", label: "DBS basic" },
  { id: "dbs_enhanced", label: "DBS enhanced" },
  { id: "driving_licence", label: "Driving licence" },
];

function defaultSearch() {
  const w = windows()[0];
  return { windowId: w.id, whenLabel: w.whenLabel, from: w.from, to: w.to,
    distanceKm: 3, skills: ["cooking"], charities: CHARITIES.slice(0, 3).map((c) => c.slug) };
}

export class App {
  static engine = null;          // set by site.js once the runtime boots
  static assistantReady = false; // true when a key is connected
  static assistantFailed = false; // true when the runtime could not load at all
  static pending = null;         // {kind: "signup"|"collect", charitySlug, shiftId, at}

  // "ready" | "needs-key" | "failed" — copy and primary actions branch on
  // this so a first visit without a key (or with a broken runtime) always
  // gets the direct path first, never a dead-end assistant button.
  static assistantState() {
    if (App.assistantReady) return "ready";
    return App.assistantFailed ? "failed" : "needs-key";
  }

  static search() {
    const saved = Store.search();
    const fresh = defaultSearch();
    if (!saved) return fresh;
    // Re-anchor the window so a saved search never points at the past.
    const w = windows().find((x) => x.id === saved.windowId) || windows()[0];
    return { ...fresh, ...saved, whenLabel: w.whenLabel, from: w.from, to: w.to };
  }

  static originOf(charity) {
    return Store.overrides()[charity.slug] || charityOrigin(charity);
  }

  // ---- site actions (called by the agent; see site-actions.js) ----
  static getSearch() {
    const s = App.search();
    return { ok: true, whenLabel: s.whenLabel, from: s.from, to: s.to, skills: s.skills,
      charities: s.charities.map((slug) => ({ slug, name: charityBySlug(slug)?.name })),
      partnerRequest: partnerRequest(s) };
  }

  static async checkShifts(slug) {
    const charity = charityBySlug(slug);
    if (!charity) return { ok: false, reason: `Unknown charity ${slug}.` };
    const origin = App.originOf(charity);
    const s = App.search();
    let data;
    try {
      const q = new URLSearchParams({ from: s.from, to: s.to });
      const res = await fetch(`${origin}/api/shifts?${q}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      data = await res.json();
    } catch (e) {
      App.setStatus(slug, "unreachable");
      Store.logActivity({ kind: "error", text: `Couldn't reach ${charity.name}'s desk (${origin}).` });
      return { ok: false, reason: `Couldn't reach ${charity.name}'s desk.` };
    }
    const profile = Store.profile();
    const all = (data.shifts || []).filter((shift) => inWindow(shift, s.from, s.to)).map((shift) => {
      const { verdict, checks } = checkShift(profile, shift);
      const km = distanceKm(profile?.homeArea, shift);
      return { charitySlug: slug, shift, verdict, checks, distanceKm: km };
    });
    // Distance slot filters here, on this device; it is never sent.
    const { kept: tickets, dropped } = filterTicketsByDistance(all, s.distanceKm);
    const results = Store.results() || { tickets: [], statuses: {} };
    results.tickets = [...results.tickets.filter((t) => t.charitySlug !== slug), ...tickets];
    results.statuses[slug] = {
      status: tickets.length ? "answered" : dropped.length ? "outside_distance" : "no_shifts",
      count: tickets.length,
    };
    results.at = new Date().toISOString();
    Store.saveResults(results);
    Store.logActivity({ kind: "check", text: `Checked ${all.length} shift(s) from ${charity.name} on this device${dropped.length ? `; ${dropped.length} outside ${s.distanceKm} km` : ""}.` });
    App.rerender();
    const groups = groupTickets(tickets, s.skills);
    return { ok: true, charity: charity.name, sample: !!data.sample,
      matchesYourSkills: groups.matches.map((t) => t.shift.title),
      alsoOpen: groups.others.map((t) => t.shift.title),
      shifts: [...groups.matches, ...groups.others].map((t) => ({ id: t.shift.id, title: t.shift.title, start: t.shift.start,
        placesLeft: t.shift.placesLeft, verdict: VERDICT_LABEL[t.verdict],
        checks: t.checks.map((c) => `${c.label}: ${c.status}`) })) };
  }

  static setStatus(slug, status) {
    const results = Store.results() || { tickets: [], statuses: {} };
    results.statuses[slug] = { status, count: results.tickets.filter((t) => t.charitySlug === slug).length };
    Store.saveResults(results);
    App.rerender();
  }

  static recordResults(args) {
    const results = Store.results() || { tickets: [], statuses: {} };
    for (const c of args.charities || []) {
      if (!charityBySlug(c.slug)) continue;
      const count = results.tickets.filter((t) => t.charitySlug === c.slug).length;
      // The page's own fetch is the truth for counts; the model only reports
      // consent outcomes (declined/unreachable) it saw.
      if (c.status === "declined" || c.status === "unreachable") {
        results.statuses[c.slug] = { status: c.status, count };
      } else if (!results.statuses[c.slug]) {
        results.statuses[c.slug] = { status: count ? "answered" : "no_shifts", count };
      }
    }
    Store.saveResults(results);
    App.rerender();
    return { ok: true, tickets: results.tickets.length };
  }

  static saveBooking(args) {
    const charity = charityBySlug(args.charity);
    if (!charity || !args.shiftId) return { ok: false, reason: "Booking needs a charity and shift id." };
    const code = App.engine?.slyData?.booking_code || null;
    Store.saveBooking({ charitySlug: args.charity, shiftId: args.shiftId,
      shiftTitle: args.shiftTitle || "", start: args.start || "", where: args.where || "",
      bookingCode: code, status: "booked", savedAt: new Date().toISOString() });
    Store.logActivity({ kind: "booking", text: `Booked with ${charity.name}.` });
    App.rerender();
    return { ok: true, saved: true };
  }

  static async saveRecords() {
    const envelopes = App.engine?.slyData?.signed_records;
    if (!Array.isArray(envelopes) || !envelopes.length) {
      return { ok: false, reason: "No collected records are waiting to save." };
    }
    return App.importRecords(envelopes);
  }

  // Verify before saving (conflict 3): only genuine records enter the passport.
  static async importRecords(envelopes) {
    let added = 0, refused = 0;
    for (const env of envelopes) {
      const verdict = await verifyRecord(env, (url, opts) => {
        // Records name the production origin; on loopback, fetch the dev key.
        const charity = charityByOrigin(env.record.charity_origin);
        const target = charity ? `${App.originOf(charity)}/.well-known/eranos-signing-key.json` : url;
        return fetch(target, opts);
      });
      if (verdict.status === "genuine") added += Store.saveRecords([env]);
      else refused++;
    }
    Store.logActivity({ kind: "records", text: `Saved ${added} signed record(s); refused ${refused} (unknown-website records are not added as stamps).` });
    App.rerender();
    return { ok: true, added, refused };
  }

  // Watch sly_data for booking codes / records the charity windows return.
  // The model never sees them; the page saves them (DECISIONS phase 3).
  static watchSlyData() {
    let seen = "";
    setInterval(async () => {
      const sly = App.engine?.slyData;
      if (!sly) return;
      const snapshot = JSON.stringify([sly.booking_code || null,
        (sly.signed_records || []).map((e) => e?.record?.record_id)]);
      if (snapshot === seen) return;
      seen = snapshot;
      if (sly.booking_code && App.pending?.kind === "signup") {
        const p = App.pending;
        const ticket = (Store.results()?.tickets || []).find(
          (t) => t.charitySlug === p.charitySlug && t.shift.id === p.shiftId);
        Store.saveBooking({ charitySlug: p.charitySlug, shiftId: p.shiftId,
          shiftTitle: ticket?.shift.title || "", start: ticket?.shift.start || "",
          where: ticket?.shift.address || "", bookingCode: sly.booking_code,
          status: "booked", savedAt: new Date().toISOString() });
        App.pending = null;
        location.hash = "#/mine";
      }
      if (Array.isArray(sly.signed_records) && sly.signed_records.length && App.pending?.kind === "collect") {
        App.pending = null;
        await App.importRecords(sly.signed_records);
        location.hash = "#/passport";
      }
    }, 800);
  }

  static sendToAssistant(text) {
    const input = $("#ns-input"), send = $("#ns-send");
    if (!input || !send) return false;
    input.value = text;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    send.click();
    $("#assistant")?.scrollIntoView({ behavior: "smooth", block: "start" });
    return true;
  }

  static rerender() {
    if (typeof document !== "undefined" && $("#view")) render();
  }
}

// ---------- shared bits ----------
const verdictTag = (v) => `<span class="tag ${v}">${v === "meets" ? "✓" : v === "ask_first" ? "?" : "✕"} ${VERDICT_LABEL[v]}</span>`;
const checkIcon = (s) => `<span class="check-icon ${s}" aria-hidden="true">${{ met: "✓", ask: "?", failed: "✕", note: "i" }[s]}</span>`;
const checksList = (checks, detail = false) => `<ul class="checks">${checks.map((c) =>
  `<li>${checkIcon(c.status)}<span>${esc(c.label)}${detail ? `<span class="check-detail">${esc(c.detail)}</span>` : ""}</span></li>`).join("")}</ul>`;

function ticketCard(t) {
  const charity = charityBySlug(t.charitySlug);
  const early = startsBeforeWindow(t.shift, App.search().from);
  const s = t.shift;
  return `<article class="ticket">
    <div class="stub"><div class="dow">${fmtDay(s.start)}</div><div class="date">${new Date(s.start).getDate()}</div>
      <div class="time">${fmtTime(s.start)}–${fmtTime(s.end)}</div></div>
    <div class="ticket-body">
      <div class="ticket-top"><p class="charity">${esc(charity.name)} · Sample charity</p>${verdictTag(t.verdict)}</div>
      <h3>${esc(s.title)}</h3>
      <p class="muted">${early ? "Starts before your time · " : ""}${t.distanceKm != null ? `${t.distanceKm.toFixed(1)} km · ` : ""}${esc(s.address)} · ${s.placesLeft} of ${s.spots} places left</p>
      ${checksList(t.checks)}
      ${t.verdict !== "doesnt_meet" ? `<a class="btn ghost" href="#/shift/${t.charitySlug}/${encodeURIComponent(s.id)}">Open ticket</a>`
        : `<p class="muted">Not a fit for your profile. Other shifts may suit you.</p>`}
    </div></article>`;
}

function profileCard() {
  const p = Store.profile();
  const name = p?.firstName ? `${esc(p.firstName)}'s profile` : "Your profile";
  $("#profile-card").innerHTML = `<h3>${name}</h3>
    <p>Kept on this device only. Charities never receive it.</p>
    <button type="button" id="edit-profile">Edit profile</button>`;
  $("#edit-profile").addEventListener("click", () => profileDialog());
}

function profileDialog(firstVisit = false) {
  const p = Store.profile() || {};
  const root = $("#dialog-root");
  root.innerHTML = `<dialog class="sheet" id="profile-dialog" aria-labelledby="profile-title">
    <p class="eyebrow">${firstVisit ? "First visit" : "Your profile"}</p>
    <h2 id="profile-title">So Eranos can check shifts for you</h2>
    <p class="muted">This stays in this browser, on the Eranos site only. Charities
    never receive it — they see a time window and skills, nothing else.
    Skip anything and those checks become “Ask first”.</p>
    <form id="profile-form">
      <label>First name (optional) <input name="firstName" value="${esc(p.firstName || "")}" autocomplete="given-name"></label>
      <label>Age band <select name="ageBand">
        <option value="">Rather not say</option>
        ${["under16", "16-17", "18+"].map((a) => `<option ${p.ageBand === a ? "selected" : ""}>${a}</option>`).join("")}
      </select></label>
      <fieldset><legend><strong>Certificates &amp; licences</strong></legend>
      ${CERTS.map((c) => { const held = (p.certificates || []).find((x) => x.id === c.id);
        return `<label class="checkline"><input type="checkbox" name="cert" value="${c.id}" ${held ? "checked" : ""}> ${c.label}</label>
        <label class="muted" style="margin:0 0 8px 30px;font-weight:400">Valid until (optional)
          <input type="date" name="cert-until-${c.id}" value="${esc(held?.validUntil || "")}" style="max-width:220px"></label>`; }).join("")}
      </fieldset>
      <label>Heaviest you can lift (kg, optional)
        <input name="maxLiftKg" type="number" min="0" max="100" value="${p.maxLiftKg ?? ""}"></label>
      <label>Languages (comma separated, e.g. en, yo)
        <input name="languages" value="${esc((p.languages || []).join(", "))}"></label>
      <label>Home area (coarse, for distance on this device)
        <select name="homeArea"><option value="">Rather not say</option>
        ${AREAS.map((a) => `<option value="${a.label}" ${p.homeArea?.label === a.label ? "selected" : ""}>${a.label}</option>`).join("")}
        </select></label>
      <div class="dialog-actions">
        <button class="primary" type="submit">Save on this device</button>
        <button class="ghost" type="button" id="profile-skip">${firstVisit ? "Skip for now" : "Cancel"}</button>
        ${p.ageBand || p.firstName ? `<button class="ghost" type="button" id="profile-delete">Delete profile</button>` : ""}
      </div>
    </form></dialog>`;
  const dialog = $("#profile-dialog");
  dialog.showModal();
  $("#profile-skip").addEventListener("click", () => { dialog.close(); if (firstVisit) Store.saveProfile({ skipped: true }); render(); });
  $("#profile-delete")?.addEventListener("click", () => { Store.deleteProfile(); dialog.close(); render(); });
  $("#profile-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    const certs = f.getAll("cert").map((id) => ({ id, validUntil: f.get(`cert-until-${id}`) || undefined }));
    Store.saveProfile({
      firstName: String(f.get("firstName") || "").trim() || undefined,
      ageBand: String(f.get("ageBand") || "") || undefined,
      certificates: certs,
      maxLiftKg: f.get("maxLiftKg") === "" ? undefined : Number(f.get("maxLiftKg")),
      languages: String(f.get("languages") || "").split(",").map((x) => x.trim().toLowerCase()).filter(Boolean),
      homeArea: AREAS.find((a) => a.label === f.get("homeArea")) || undefined,
      skills: App.search().skills,
    });
    dialog.close();
    render();
  });
}

// ---------- Find shifts ----------
let openSlot = null;
function viewFind(view) {
  const s = App.search();
  const w = windows().find((x) => x.id === s.windowId) || windows()[0];
  const request = partnerRequest(s);
  const state = App.assistantState();
  const none = s.charities.length === 0;
  const askLabel = `Ask ${s.charities.length} ${s.charities.length === 1 ? "charity" : "charities"}`;
  view.innerHTML = `
    <p class="eyebrow">Find shifts</p>
    <h1>Give an hour where it counts.</h1>
    ${Store.profile() ? "" : `<div class="panel tint"><h2>First visit? Set up your private profile</h2>
      <p>Age band, certificates, lifting, languages, home area — kept on this device only,
      so requirement checks can run here. Skip it and unknowns become “Ask first”.</p>
      <p><button class="primary" id="setup-profile">Set up my profile</button>
      <button class="ghost" id="skip-profile">Skip for now</button></p></div>`}
    <div class="sentence"><p>I'm free on
      <button type="button" class="slot" data-slot="when" aria-expanded="${openSlot === "when"}">${esc(w.label)}<span class="chev">▾</span></button>
      within <button type="button" class="slot" data-slot="distance" aria-expanded="${openSlot === "distance"}">${s.distanceKm} km<span class="chev">▾</span></button>
      and I can help with
      ${s.skills.map((skill) => `<button type="button" class="slot" data-slot="skills" aria-expanded="${openSlot === "skills"}">${esc(skill)}<span class="chev">▾</span></button>`).join(" ")}
      <button type="button" class="slot slot-add" data-slot="skills" aria-label="Add a skill">+</button>
    </p><div id="slot-popover"></div></div>
    <p class="lock-note">🔒 Only the time and skills are sent. Distance is checked on this device${Store.profile()?.homeArea ? "" : " once you set a home area in your profile"}; your profile stays here.
      <span class="mono">Request: “${esc(request)}” (${request.length} chars)</span></p>
    <h2 style="margin-top:30px">Who should I ask?</h2>
    <p class="muted">Up to 4 at a time · each one asks your permission first · sample charities are fictional</p>
    <div class="tiles">${CHARITIES.map((c) => `
      <button type="button" class="tile" data-charity="${c.slug}" aria-pressed="${s.charities.includes(c.slug)}">
        <span class="tile-head"><span class="monogram" style="background:${c.pastel};color:${c.accent}">${c.monogram}</span>
        <h3>${esc(c.name)}</h3><span class="tile-check" aria-hidden="true">${s.charities.includes(c.slug) ? "✓" : ""}</span></span>
        <p>${esc(c.blurb)}</p><p><span class="tag sample">Sample charity</span></p>
        <span class="mono">${esc(new URL(App.originOf(c)).host)}</span>
      </button>`).join("")}</div>
    <p id="tile-note" role="status" class="muted"></p>
    <p>${state === "ready"
      ? `<button type="button" class="primary cta" id="ask-btn" ${none ? "disabled" : ""}>${askLabel}</button>
         <button type="button" class="ghost" id="ask-direct" ${none ? "disabled" : ""}>Check directly, no assistant</button>`
      : `<button type="button" class="primary cta" id="ask-direct" ${none ? "disabled" : ""}>Check directly, no assistant</button>
         <button type="button" class="ghost" id="ask-btn" disabled>${askLabel} (${state === "failed" ? "assistant couldn't load" : "needs an AI key"})</button>`}</p>
    <p class="muted" id="ask-note">${none
      ? "Pick at least one charity above first."
      : state === "ready"
      ? "The assistant asks each desk after its consent card. Requirement checks run here, against your profile."
      : state === "failed"
      ? "The assistant could not load, so it can't ask. Check directly instead: this page asks your permission, then fetches each charity's public shift list. Requirement checks run here, against your profile."
      : "No AI key connected yet, so the assistant can't ask. Check directly: this page asks your permission, then fetches each charity's public shift list. Or connect a key in the assistant below and use Ask."}</p>
    <details class="panel"><summary><strong>Add a charity by its web address</strong></summary>
      <p class="muted">Eranos only calls the four desks in its closed peer policy. An address
      that matches one of them becomes a browser-local link override; anything else is refused.</p>
      <form id="add-charity"><label>Web address <input name="url" type="url" placeholder="https://…" required></label>
      <p><button class="ghost" type="submit">Add</button></p><p role="status" id="add-note"></p></form>
    </details>`;

  view.querySelectorAll("[data-slot]").forEach((b) => b.addEventListener("click", () => {
    openSlot = openSlot === b.dataset.slot ? null : b.dataset.slot;
    render();
  }));
  const pop = $("#slot-popover");
  if (openSlot === "when") {
    pop.innerHTML = `<div class="popover" role="group" aria-label="When">${windows().map((x) =>
      `<button type="button" data-when="${x.id}" aria-pressed="${x.id === s.windowId}">${esc(x.label)}</button>`).join("")}</div>`;
    pop.querySelectorAll("[data-when]").forEach((b) => b.addEventListener("click", () => {
      const chosen = windows().find((x) => x.id === b.dataset.when);
      Store.saveSearch({ ...s, windowId: chosen.id, whenLabel: chosen.whenLabel, from: chosen.from, to: chosen.to });
      openSlot = null; render();
    }));
  } else if (openSlot === "distance") {
    pop.innerHTML = `<div class="popover" role="group" aria-label="Distance">${[1, 3, 5, 10].map((d) =>
      `<button type="button" data-dist="${d}" aria-pressed="${d === s.distanceKm}">within ${d} km</button>`).join("")}</div>`;
    pop.querySelectorAll("[data-dist]").forEach((b) => b.addEventListener("click", () => {
      Store.saveSearch({ ...s, distanceKm: Number(b.dataset.dist) }); openSlot = null; render();
    }));
  } else if (openSlot === "skills") {
    pop.innerHTML = `<div class="popover" role="group" aria-label="Skills">${SKILLS.map((skill) =>
      `<button type="button" data-skill="${esc(skill)}" aria-pressed="${s.skills.includes(skill)}">${esc(skill)}</button>`).join("")}</div>`;
    pop.querySelectorAll("[data-skill]").forEach((b) => b.addEventListener("click", () => {
      const skill = b.dataset.skill;
      const skills = s.skills.includes(skill) ? s.skills.filter((x) => x !== skill) : [...s.skills, skill].slice(0, 4);
      Store.saveSearch({ ...s, skills }); render();
    }));
  }
  view.querySelectorAll("[data-charity]").forEach((b) => b.addEventListener("click", () => {
    const slug = b.dataset.charity;
    let charities = s.charities;
    if (charities.includes(slug)) charities = charities.filter((x) => x !== slug);
    else if (charityLimitRefusal(charities, slug)) { $("#tile-note").textContent = charityLimitRefusal(charities, slug); return; }
    else charities = [...charities, slug];
    Store.saveSearch({ ...s, charities });
    render();
  }));
  $("#setup-profile")?.addEventListener("click", () => profileDialog(true));
  $("#skip-profile")?.addEventListener("click", () => { Store.saveProfile({ skipped: true }); render(); });
  $("#ask-btn").addEventListener("click", () => askViaAssistant());
  $("#ask-direct").addEventListener("click", () => askDirectly());
  $("#add-charity").addEventListener("submit", (e) => {
    e.preventDefault();
    const note = $("#add-note");
    let url;
    try { url = new URL(new FormData(e.target).get("url")); } catch { note.innerHTML = `<span class="tag error">That is not a web address.</span>`; return; }
    const charity = CHARITIES.find((c) => c.origin === url.origin || c.devOrigin === url.origin);
    if (!charity) {
      note.innerHTML = `<span class="tag error">Blocked origin: ${esc(url.origin)} is not in Eranos's allowed peers, so it won't be called.</span>`;
      Store.logActivity({ kind: "blocked", text: `Refused to add ${url.origin}: not in allowed_peers.` });
      return;
    }
    Store.saveOverride(charity.slug, url.origin);
    note.innerHTML = `<span class="tag meets">✓ Link override saved for ${esc(charity.name)} in this browser.</span>`;
    Store.logActivity({ kind: "override", text: `Browser-local link override for ${charity.name}: ${url.origin}.` });
  });
}

function beginResults() {
  const s = App.search();
  Store.saveResults({ tickets: [], statuses: Object.fromEntries(s.charities.map((slug) => [slug, { status: "waiting", count: 0 }])), at: new Date().toISOString() });
  location.hash = "#/results";
}

function askViaAssistant() {
  const s = App.search();
  if (!s.charities.length || !App.assistantReady) return;
  beginResults();
  const names = s.charities.map((slug) => charityBySlug(slug).name).join(", ");
  const sent = App.sendToAssistant(
    `Find volunteer shifts. Ask these charities: ${names}. For each one, send exactly this request: "${partnerRequest(s)}" Then check the shifts on this page and record the results.`);
  if (!sent) {
    // No consent cards are coming: mark every selected charity, not just
    // the first, so Results never sits at "waiting" forever.
    for (const slug of s.charities) App.setStatus(slug, "unreachable");
    Store.logActivity({ kind: "error", text: "The assistant wasn't available to ask, so no charity was contacted." });
    return;
  }
  Store.logActivity({ kind: "search", text: `Asked the assistant to contact ${names}. Request: "${partnerRequest(s)}"` });
}

// Direct flow: page permission dialog per charity, then public list fetch.
// Same data, same checks; no model involved. Honest fallback, not a demo mode.
async function askDirectly() {
  const s = App.search();
  if (!s.charities.length) return;
  beginResults();
  for (const slug of s.charities) {
    const charity = charityBySlug(slug);
    const allowed = await permissionDialog(charity, partnerRequest(s));
    Store.logActivity({ kind: "consent", text: `${allowed ? "Allowed" : "Declined"} direct check of ${charity.name}.` });
    if (!allowed) { App.setStatus(slug, "declined"); continue; }
    await App.checkShifts(slug);
  }
  render();
}

function permissionDialog(charity, request) {
  return new Promise((resolve) => {
    const root = $("#dialog-root");
    root.innerHTML = `<dialog class="sheet" id="perm-dialog" aria-labelledby="perm-title">
      <p class="eyebrow">May I ask this charity?</p>
      <h2 id="perm-title"><span class="monogram" style="background:${charity.pastel};color:${charity.accent}">${charity.monogram}</span> ${esc(charity.name)}</h2>
      <div class="request-box"><p class="mono">${esc(App.originOf(charity))}</p>
      <p class="mono">“${esc(request)}”</p></div>
      <div class="sends-keeps">
        <div><h3>Sends</h3><ul><li>Time window</li><li>Skills</li></ul></div>
        <div><h3>Keeps here</h3><ul><li>Your name</li><li>Your profile</li><li>Your AI key</li></ul></div>
      </div>
      <p class="muted">Direct check, no assistant: this page fetches the charity's public
      shift list — the same list its Volunteer page shows — and checks requirements here.</p>
      <div class="dialog-actions">
        <button class="primary" id="perm-yes">Yes, ask them</button>
        <button class="ghost" id="perm-no">Not this one</button>
      </div></dialog>`;
    const dialog = $("#perm-dialog");
    dialog.showModal();
    $("#perm-yes").focus();
    const done = (v) => { dialog.close(); resolve(v); };
    $("#perm-yes").addEventListener("click", () => done(true));
    $("#perm-no").addEventListener("click", () => done(false));
    dialog.addEventListener("cancel", (e) => { e.preventDefault(); done(false); });
  });
}

// ---------- Results ----------
function viewResults(view) {
  const s = App.search();
  const results = Store.results() || { tickets: [], statuses: {} };
  const tickets = sortTickets(results.tickets || []);
  const groups = groupTickets(tickets, s.skills);
  const state = App.assistantState();
  const statusText = (slug) => {
    const st = results.statuses?.[slug];
    const name = charityBySlug(slug)?.name || slug;
    if (!st || st.status === "waiting") return `<span class="tag neutral">${esc(name)} · ${state === "ready" ? "waiting for your consent" : "not asked yet"}</span>`;
    if (st.status === "declined") return `<span class="tag ask_first">You chose not to ask ${esc(name)}. <a href="#/" data-undo="${slug}">Undo</a></span>`;
    if (st.status === "unreachable") return `<span class="tag error">Couldn't reach ${esc(name)}'s desk.</span>`;
    if (st.status === "outside_distance") return `<span class="tag neutral">${esc(name)}'s shifts then are outside your ${s.distanceKm} km.</span>`;
    if (st.status === "no_shifts") return `<span class="tag neutral">Nothing open then at ${esc(name)}.</span>`;
    return `<span class="tag meets">${esc(name)} · ${st.count} shift${st.count === 1 ? "" : "s"}</span>`;
  };
  const searched = Object.keys(results.statuses || {}).length > 0;
  const waiting = s.charities.some((slug) => !results.statuses?.[slug] || results.statuses[slug].status === "waiting");
  const emptyPanel = !searched
    ? `<div class="panel tint"><h2>No search yet</h2><p>Nothing has been asked yet.
       <a href="#/">Find shifts</a> and check directly, no assistant needed — or connect
       an AI key below and let the assistant ask. Nothing about you is sent either way.</p></div>`
    : waiting && state === "ready"
    ? `<div class="panel tint"><h2>No tickets yet</h2><p>Approve each charity's consent card in the
       assistant below, or <a href="#/">go back and check directly</a>. Nothing about you is sent either way.</p></div>`
    : waiting && state === "failed"
    ? `<div class="panel tint"><h2>The assistant could not load</h2><p>So no consent cards are coming.
       <a href="#/">Go back and check directly</a> — same public shift lists, same checks on this device.</p></div>`
    : waiting
    ? `<div class="panel tint"><h2>No AI key connected</h2><p>The assistant can't ask without one, so no
       consent cards are coming. <a href="#/">Go back and check directly</a>, or connect a key in the
       assistant below. Nothing about you is sent either way.</p></div>`
    : `<div class="panel tint"><h2>No shifts matched</h2><p>Try a wider distance, another time, or
       <a href="#/">change the search</a>. The tags above say what each charity answered.</p></div>`;
  view.innerHTML = `
    <p class="eyebrow">${esc(s.whenLabel)} · ${esc(s.skills.join(", ") || "any skills")}</p>
    <h1>Here's what's open.</h1>
    <p>Requirements are checked against your profile right here. “Ask first” means the
    charity needs to confirm something with you.</p>
    <div class="status-tags">${s.charities.map(statusText).join("")}</div>
    ${tickets.length ? `
      ${s.skills.length ? (groups.matches.length
        ? `<h2>Matches your skills</h2><div class="tickets">${groups.matches.map(ticketCard).join("")}</div>`
        : `<div class="panel tint"><h2>Nothing matches ${esc(s.skills.join(", "))} at that time.</h2><p>Here is what else is open.</p></div>`) : ""}
      ${groups.others.length ? `${s.skills.length ? "<h2>Also open at that time</h2>" : ""}<div class="tickets">${groups.others.map(ticketCard).join("")}</div>` : ""}` : emptyPanel}
    <p><a class="btn ghost" href="#/">Change the search</a></p>`;
  view.querySelectorAll("[data-undo]").forEach((a) => a.addEventListener("click", () => {
    App.setStatus(a.dataset.undo, "waiting");
  }));
}

// ---------- Shift ticket + sign-up ----------
function findTicket(slug, id) {
  return (Store.results()?.tickets || []).find((t) => t.charitySlug === slug && t.shift.id === id);
}

function viewShift(view, slug, id) {
  const t = findTicket(slug, id);
  if (!t) { view.innerHTML = `<h1>That ticket isn't here.</h1><p><a href="#/results">Back to results</a></p>`; return; }
  const charity = charityBySlug(slug), s = t.shift;
  view.innerHTML = `
    <p class="eyebrow">Shift ticket</p>
    <div class="hero-ticket">
      <div class="hero-stub"><div class="dow">${fmtDay(s.start)}</div><div class="date">${new Date(s.start).getDate()}</div>
        <p>${fmtDate(s.start)} · ${fmtTime(s.start)}–${fmtTime(s.end)}<br>
        ${hoursOf(s)} hours · ${s.placesLeft} of ${s.spots} places left</p></div>
      <div class="hero-body">
        <p class="charity muted">${esc(charity.name)} · <span class="tag sample">Sample charity</span></p>
        <p class="mono">${esc(App.originOf(charity))}</p>
        <h2>${esc(s.title)}</h2>
        <p>${esc(s.description || "")}</p>
        <p>${esc(s.address)}${t.distanceKm != null ? ` · ${t.distanceKm.toFixed(1)} km from ${esc(Store.profile()?.homeArea?.label || "you")}` : ""}</p>
        <p>${verdictTag(t.verdict)}</p>
        <p><a class="btn primary cta" href="#/sign-up/${slug}/${encodeURIComponent(s.id)}">Sign me up</a>
        <a class="btn ghost" href="#/results">Back</a></p>
      </div>
    </div>
    <div class="two-col">
      <section class="panel"><h2>Fits you: checked on this device</h2>${checksList(t.checks, true)}
        <p class="muted">Your profile was not sent to ${esc(charity.name)}.</p></section>
      <section class="panel tint"><h2>After the shift</h2>
        <div class="stamp" style="color:var(--terra-btn);transform:rotate(-6deg)" role="img"
          aria-label="Preview stamp: ${esc(charity.name)}, ${hoursOf(s)} hours">
          <span class="who">${esc(charity.name)}</span><span class="hours">${hoursOf(s)} hrs</span>
          <span class="when">${fmtDate(s.start)}</span></div>
        <p>${esc(charity.name)} stamps your Hours passport with a signed record.
        Anyone can check it is genuine.</p></section>
    </div>`;
}

function viewSignUp(view, slug, id) {
  const t = findTicket(slug, id);
  const charity = charityBySlug(slug);
  if (!t || !charity) { view.innerHTML = `<h1>That ticket isn't here.</h1><p><a href="#/results">Back to results</a></p>`; return; }
  const s = t.shift;
  const origin = App.originOf(charity);
  const booking = Store.bookings().find((b) => b.charitySlug === slug && b.shiftId === id);
  view.innerHTML = `
    <p class="eyebrow">Sign up · ${esc(charity.name)} (sample)</p>
    <h1>Two quick steps.</h1>
    <p>You confirm here, then type your name and phone in ${esc(charity.name)}'s own window —
    never in this chat, and never on Eranos.</p>
    <div class="stepper" aria-label="Sign-up steps">
      <span class="step done"><span class="n">✓</span> You confirm</span>
      <span class="step ${booking ? "done" : "current"}"><span class="n">${booking ? "✓" : "2"}</span> Charity window</span>
      <span class="step ${booking ? "current" : ""}"><span class="n">3</span> Booked</span>
    </div>
    ${booking ? `<div class="booked"><div><p class="eyebrow" style="color:var(--pale)">You're on the rota</p>
        <h2>See you ${fmtDay(s.start)} at ${fmtTime(s.start)}.</h2>
        <p>${esc(s.title)} · ${esc(s.address)}</p>
        <p><button class="light" id="ics">Add to calendar</button> <a class="btn ghost" style="color:var(--linen);border-color:var(--pale)" href="#/mine">My shifts</a></p></div>
        <div class="stub-code"><p class="mono">Booking code<br><strong>${esc(booking.bookingCode || "shown privately in chat")}</strong></p>
        <p class="muted" style="color:var(--pale)">Keep it to collect your signed hours.</p></div></div>`
    : `<div class="two-col">
      <section class="panel"><h2>You confirmed</h2>
        <dl>
          <dt class="muted">Opens</dt><dd class="mono">${esc(origin)}</dd>
          <dt class="muted">Action</dt><dd class="mono">website_sign_up</dd>
          <dt class="muted">Shift</dt><dd>${esc(s.title)}, ${fmtFull(s.start)}</dd>
          <dt class="muted">Request to the desk</dt><dd class="mono">“${esc(signUpRequest(s.id))}”</dd>
        </dl>
        ${App.assistantReady
          ? `<p><button class="primary cta" id="signup-agent">Open the charity window</button></p>`
          : `<p><a class="btn primary cta" target="_blank" rel="noopener" href="${esc(origin)}/volunteer.html#shift=${encodeURIComponent(s.id)}">Sign up on ${esc(charity.name)}'s page</a></p>
             <p><button class="ghost" id="signup-agent" disabled>Open the charity window (${App.assistantFailed ? "assistant couldn't load" : "needs an AI key"})</button></p>`}
        <p class="muted" id="signup-note">${App.assistantReady
          ? "The assistant asks the desk; a window on the charity's site opens for your name and phone. It has 3 minutes, so finish in one go."
          : App.assistantFailed
          ? "The assistant could not load, so sign up on the charity's own page instead — same desk, same booking. Then save your booking code below."
          : "No AI key connected, so sign up on the charity's own page instead — same desk, same booking. Then save your booking code below."}</p>
        ${App.assistantReady
          ? `<p><a class="btn ghost" target="_blank" rel="noopener" href="${esc(origin)}/volunteer.html#shift=${encodeURIComponent(s.id)}">Sign up on ${esc(charity.name)}'s page</a></p>` : ""}
        <details><summary><strong>I booked — save my booking code here</strong></summary>
          <form id="save-code"><label>Booking code <input name="code" class="mono" required></label>
          <p><button class="ghost" type="submit">Save to My shifts</button></p></form></details>
        <p><button class="ghost" id="outcome-unknown">The window closed without finishing</button></p>
        <p role="status" id="unknown-note"></p>
      </section>
      <section class="window-preview" aria-label="Preview of the charity window">
        <div class="window-bar"><span class="dot"></span><span class="dot"></span><span class="dot"></span>
          <span class="window-url mono">🔒 ${esc(origin)}/volunteer.html</span></div>
        <div class="window-body"><p class="eyebrow">Sample charity</p>
          <h2>Sign up with ${esc(charity.name)}</h2>
          <p>${esc(s.title)} · ${fmtFull(s.start)} · ${esc(s.address)}</p>
          <label>Your name <input disabled placeholder="Typed there, not here"></label>
          <label>Mobile phone <input disabled placeholder="Typed there, not here"></label>
          <p><button class="primary" disabled>Send my sign-up</button></p>
          <p class="muted">Preview only — the real window opens on the charity's site.</p>
        </div></section>
    </div>`}`;
  $("#ics")?.addEventListener("click", () => downloadIcs(t));
  $("#signup-agent")?.addEventListener("click", () => {
    if (!App.assistantReady) return;
    App.pending = { kind: "signup", charitySlug: slug, shiftId: id, at: Date.now() };
    Store.logActivity({ kind: "signup", text: `Asked ${charity.name} to open its sign-up window for ${s.title}.` });
    const sent = App.sendToAssistant(
      `Sign me up with ${charity.name}. Send exactly this request: "${signUpRequest(s.id)}" Then save the booking summary.`);
    if (!sent) $("#signup-note").textContent = "The assistant isn't available. Use the charity's own page link instead.";
  });
  $("#save-code")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const code = String(new FormData(e.target).get("code") || "").trim().toUpperCase();
    Store.saveBooking({ charitySlug: slug, shiftId: id, shiftTitle: s.title, start: s.start,
      where: s.address, bookingCode: code, status: "booked", savedAt: new Date().toISOString() });
    render();
  });
  $("#outcome-unknown")?.addEventListener("click", () => {
    Store.saveBooking({ charitySlug: slug, shiftId: id, shiftTitle: s.title, start: s.start,
      where: s.address, bookingCode: null, status: "outcome_unknown", savedAt: new Date().toISOString() });
    $("#unknown-note").innerHTML = `<span class="tag ask_first">Outcome unknown — check with the charity. Eranos will not retry it.</span>`;
    Store.logActivity({ kind: "unknown", text: `Sign-up window for ${charity.name} closed; outcome unknown, not retried.` });
  });
}

function downloadIcs(t) {
  const s = t.shift;
  const dt = (iso) => new Date(iso).toISOString().replace(/[-:]/g, "").split(".")[0] + "Z";
  const ics = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Eranos//EN", "BEGIN:VEVENT",
    `UID:${s.id}@eranos`, `DTSTAMP:${dt(new Date().toISOString())}`, `DTSTART:${dt(s.start)}`,
    `DTEND:${dt(s.end)}`, `SUMMARY:${s.title} — ${charityBySlug(t.charitySlug).name} (sample)`,
    `LOCATION:${s.address}`, "END:VEVENT", "END:VCALENDAR"].join("\r\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([ics], { type: "text/calendar" }));
  a.download = "eranos-shift.ics";
  a.click();
  URL.revokeObjectURL(a.href);
}

// ---------- My shifts ----------
function viewMine(view) {
  const bookings = Store.bookings();
  view.innerHTML = `
    <p class="eyebrow">My shifts</p><h1>Your rota.</h1>
    ${bookings.length ? `<div class="tickets">${bookings.map((b) => {
      const charity = charityBySlug(b.charitySlug);
      const past = b.start && new Date(b.start) < new Date();
      return `<article class="ticket"><div class="stub"><div class="dow">${b.start ? fmtDay(b.start) : ""}</div>
        <div class="date">${b.start ? new Date(b.start).getDate() : "–"}</div>
        <div class="time">${b.start ? fmtTime(b.start) : ""}</div></div>
        <div class="ticket-body"><p class="charity">${esc(charity?.name || b.charitySlug)} · Sample charity</p>
        <h3>${esc(b.shiftTitle || "Shift")}</h3>
        <p class="muted">${esc(b.where || "")}</p>
        <p>${b.status === "outcome_unknown"
          ? `<span class="tag ask_first">Outcome unknown — check with the charity</span>`
          : `<span class="tag meets">✓ Booked</span>`}
          ${b.bookingCode ? `<span class="mono">${esc(b.bookingCode)}</span>` : ""}</p>
        ${past && b.status === "booked" ? (App.assistantReady
          ? `<p><button class="primary" data-collect="${b.charitySlug}">Collect my hours</button>
             <a class="btn ghost" target="_blank" rel="noopener" href="${esc(App.originOf(charity))}/volunteer.html">Collect on the charity's page</a></p>`
          : `<p><a class="btn primary" target="_blank" rel="noopener" href="${esc(App.originOf(charity))}/volunteer.html">Collect on the charity's page</a>
             <button class="ghost" data-collect="${b.charitySlug}" disabled>Collect my hours (${App.assistantFailed ? "assistant couldn't load" : "needs an AI key"})</button></p>`)
          + `<p class="muted">${App.assistantReady ? "" : App.assistantFailed
              ? "The assistant could not load, so collect on the charity's page, then add the signed record in your Hours passport. "
              : "No AI key connected, so collect on the charity's page, then add the signed record in your Hours passport. "}
            The charity's window asks for your booking code and phone digits. The signed record comes back privately; no agent sees it.</p>
            <p role="status" data-collect-note></p>` : ""}
        </div></article>`;
    }).join("")}</div>`
    : `<div class="panel tint"><h2>No shifts yet</h2><p>Find a shift and sign up in the charity's own window; your booking will live here, on this device.</p>
       <p><a class="btn primary" href="#/">Find shifts</a></p></div>`}`;
  view.querySelectorAll("[data-collect]").forEach((btn) => btn.addEventListener("click", () => {
    if (!App.assistantReady) return;
    const charity = charityBySlug(btn.dataset.collect);
    App.pending = { kind: "collect", charitySlug: charity.slug, at: Date.now() };
    const sent = App.sendToAssistant(`Collect my signed hours records from ${charity.name}. Send exactly this request: "${collectRequest()}" Then save the records to my passport.`);
    if (!sent) {
      App.pending = null;
      const note = btn.closest(".ticket-body")?.querySelector("[data-collect-note]");
      if (note) note.innerHTML = `<span class="tag error">The assistant isn't available. Collect on the charity's page instead.</span>`;
      return;
    }
    Store.logActivity({ kind: "collect", text: `Asked ${charity.name} to open its collect window.` });
  }));
}

// ---------- Hours passport ----------
const STAMP_INK = ["var(--terra-btn)", "var(--grove)", "#8A5A1F"];
async function viewPassport(view) {
  const records = Store.records();
  const profile = Store.profile();
  const total = records.reduce((sum, e) => sum + (Number(e.record.hours) || 0), 0);
  const charities = new Set(records.map((e) => e.record.charity_name)).size;
  const dates = records.map((e) => e.record.date).sort();
  view.innerHTML = `
    <p class="eyebrow">Hours passport</p><h1>Every hour, stamped and provable.</h1>
    <div class="passport">
      <div class="passport-cover">
        <p><img class="lockup-img" style="width:170px" src="assets/eranos-lockup-reversed.png" alt="Eranos" width="429" height="71"></p>
        <p class="eyebrow" style="color:var(--pale)">Hours passport · Holder</p>
        <h2>${esc(profile?.firstName || records[0]?.record.volunteer_name || "Your name")}</h2>
        <p class="eyebrow" style="color:var(--pale)">Signed hours</p>
        <p class="total">${total % 1 ? total.toFixed(1) : total}</p>
        <p>${charities} ${charities === 1 ? "charity" : "charities"}${dates.length ? ` · ${esc(dates[0])} to ${esc(dates[dates.length - 1])}` : ""} · kept on this device</p>
        <p><button class="light" id="share-proof" ${records.length ? "" : "disabled"}>Share proof (JSON)</button>
        <button class="ghost" id="verify-link" style="color:var(--linen);border-color:var(--pale)" ${records.length ? "" : "disabled"}>Copy verify link</button></p>
        <p role="status" id="passport-note"></p>
      </div>
      <div class="passport-page">
        ${records.length ? records.map((e, i) => `
          <div class="stamp-wrap">
            <div class="stamp" data-stamp="${i}" style="color:${STAMP_INK[i % 3]};transform:rotate(${(i % 5 - 2) * 4}deg)"
              role="img" aria-label="Stamp: ${esc(e.record.charity_name)}, ${e.record.hours} hours, ${esc(e.record.date)}, ${esc(e.record.shift_title)}">
              <span class="who">${esc(e.record.charity_name)}</span>
              <span class="hours">${e.record.hours} hrs</span>
              <span class="when">${esc(e.record.date)}</span>
            </div>
            <span class="tag neutral" data-stamp-status="${i}">Checking signature…</span>
          </div>`).join("")
        : `<p>No stamps yet. Your first shift's signed record will appear here.</p>`}
      </div>
    </div>
    <section class="panel tint"><h2>Is this record genuine?</h2>
      <p>Paste a signed record (or a whole passport export), or import the file.
      Checking happens in your browser; nothing is uploaded.</p>
      <label>Signed record JSON <textarea class="paste mono" id="paste-record" placeholder='{"record": {...}, "sig": "..."}'></textarea></label>
      <p><button class="primary" id="check-record">Check it</button>
      <label class="btn ghost" style="cursor:pointer">Import file <input type="file" id="import-file" accept="application/json" hidden></label>
      <button class="ghost" id="add-to-passport" hidden>Add genuine records to my passport</button></p>
      <div id="verify-result" aria-live="polite"></div>
    </section>`;
  records.forEach(async (e, i) => {
    const verdict = await verifyRecord(e, (url, opts) => {
      const charity = charityByOrigin(e.record.charity_origin);
      return fetch(charity ? `${App.originOf(charity)}/.well-known/eranos-signing-key.json` : url, opts);
    });
    const tag = view.querySelector(`[data-stamp-status="${i}"]`);
    const stamp = view.querySelector(`[data-stamp="${i}"]`);
    if (!tag) return;
    if (verdict.status === "genuine") { tag.className = "tag meets"; tag.textContent = "✓ Signature valid"; }
    else if (verdict.status === "unknown_website") { tag.className = "tag ask_first"; tag.textContent = "Website not known to Eranos"; stamp?.classList.add("greyed"); }
    else if (verdict.status === "cant_check") { tag.className = "tag ask_first"; tag.textContent = "Can't check right now"; }
    else { tag.className = "tag error"; tag.textContent = "Can't verify"; stamp?.classList.add("greyed"); }
  });
  $("#share-proof")?.addEventListener("click", () => {
    const name = (profile?.firstName || "volunteer").toLowerCase().replace(/[^a-z0-9]+/g, "-");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify(records, null, 2)], { type: "application/json" }));
    a.download = `eranos-hours-${name}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  });
  $("#verify-link")?.addEventListener("click", async () => {
    const link = new URL(`verify/${envelopeToFragment(records[records.length - 1])}`, location.href).href;
    try { await navigator.clipboard.writeText(link); $("#passport-note").textContent = "Verify link copied. The record sits in the #fragment, which servers never see."; }
    catch { $("#passport-note").textContent = link; }
  });
  let lastChecked = [];
  const showVerdicts = async (envelopes) => {
    lastChecked = envelopes;
    const box = $("#verify-result");
    box.innerHTML = "<p>Checking…</p>";
    const parts = [];
    for (const env of envelopes) {
      const v = await verifyRecord(env, (url, opts) => {
        const charity = charityByOrigin(env.record.charity_origin);
        return fetch(charity ? `${App.originOf(charity)}/.well-known/eranos-signing-key.json` : url, opts);
      });
      parts.push(`<div class="result-box ${v.status}">
        <h3>${v.headline ? esc(v.headline)
          : v.status === "cant_check" ? "Can't check" : "✕ Not genuine"}</h3>
        <p>${esc(v.reason)}</p>
        <p>${esc(env.record.volunteer_name)} · ${esc(env.record.shift_title)} · ${env.record.hours} hours · ${esc(env.record.date)}</p>
        <p class="mono">key from ${esc(env.record.charity_origin)}${v.fingerprint ? ` · fingerprint ${esc(v.fingerprint)}` : ""}</p></div>`);
    }
    box.innerHTML = parts.join("") || `<div class="result-box cant_check"><p>No signed records found in that text.</p></div>`;
    $("#add-to-passport").hidden = !envelopes.length;
  };
  $("#check-record").addEventListener("click", () => {
    try { showVerdicts(parseEnvelopes($("#paste-record").value)); }
    catch { $("#verify-result").innerHTML = `<div class="result-box not_genuine"><p>That is not JSON, so it is not a signed record.</p></div>`; }
  });
  $("#import-file").addEventListener("change", async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try { showVerdicts(parseEnvelopes(await file.text())); }
    catch { $("#verify-result").innerHTML = `<div class="result-box not_genuine"><p>That file is not a passport export.</p></div>`; }
  });
  $("#add-to-passport").addEventListener("click", async () => {
    const r = await App.importRecords(lastChecked);
    $("#verify-result").insertAdjacentHTML("beforeend",
      `<p>Added ${r.added} genuine record(s) to your passport${r.refused ? `; refused ${r.refused}` : ""}.</p>`);
  });
}

// ---------- Settings / Activity / Conformance / About ----------
function viewSettings(view) {
  view.innerHTML = `
    <p class="eyebrow">Settings</p><h1>Your model, your keys, your data.</h1>
    <section class="panel"><h2>AI model</h2>
      <p>Eranos is bring-your-own-key: connect Otari or OpenRouter in the assistant
      settings below, or paste a key there. Your key is stored in this browser,
      goes only to the router you chose, and is never sent to a charity.
      There is no publisher-funded default yet — without a key the page still
      works directly, it just can't ask desks through the assistant.</p>
      <p class="muted">The choice lives in the assistant settings below: connect
      Otari or OpenRouter there, or set any OpenAI-compatible provider URL.
      Nothing is preselected here, and there is no site default to fall back on.</p>
      <p><button type="button" class="primary" id="open-model-settings">Open AI model settings</button></p>
    </section>
    <section class="panel"><h2>Delete things</h2>
      <p><button class="ghost" id="delete-keys">Delete saved keys and profiles</button></p>
      <p><button class="ghost" id="delete-mine">Delete my profile and passport</button></p>
      <p role="status" id="settings-note"></p>
    </section>`;
  $("#open-model-settings").addEventListener("click", () => {
    const assistant = $("#assistant");
    assistant?.scrollIntoView({ behavior: "smooth", block: "start" });
    const heading = $("#assistant-heading");
    if (heading) { heading.tabIndex = -1; heading.focus({ preventScroll: true }); }
  });
  $("#delete-keys").addEventListener("click", () => {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith("nsweb-") || key.startsWith("nsweb_")) localStorage.removeItem(key);
    }
    $("#settings-note").textContent = "Saved keys deleted from this browser. Reload to reconnect.";
    Store.logActivity({ kind: "settings", text: "Deleted saved AI keys." });
  });
  $("#delete-mine").addEventListener("click", () => {
    if (!confirm("Delete your profile, bookings, passport and activity from this device? Signed records you exported stay yours.")) return;
    Store.deleteEverything();
    $("#settings-note").textContent = "Profile and passport deleted from this device.";
    render();
  });
}

function viewActivity(view) {
  const entries = Store.activity();
  view.innerHTML = `
    <p class="eyebrow">Activity</p><h1>What Eranos did, on this device.</h1>
    <p>Consent decisions, contacted desks, checks and errors. Never secrets,
    never your key, never booking codes.</p>
    ${entries.length ? `<div class="panel"><div class="table-wrap"><table class="plain"><thead><tr><th>When</th><th>What</th></tr></thead>
      <tbody>${entries.map((e) => `<tr><td class="mono">${esc(e.at.replace("T", " ").slice(0, 16))}</td><td>${esc(e.text)}</td></tr>`).join("")}</tbody></table></div></div>
      <p><button class="ghost" id="clear-activity">Clear activity</button></p>`
    : `<div class="panel tint"><p>Nothing yet. Searches and consent decisions will be listed here.</p></div>`}`;
  $("#clear-activity")?.addEventListener("click", () => { Store.clearActivity(); render(); });
}

function viewConformance(view) {
  const s = App.search();
  const request = partnerRequest(s);
  view.innerHTML = `
    <p class="eyebrow">Conformance</p><h1>How Eranos meets the open agentic web spec.</h1>
    <p>Seven checks, shown honestly. Stage 1 is the judges' own
    <span class="mono">conformance/check_site.mjs</span>; these demos are the human tour.</p>
    <div class="panel"><div class="table-wrap"><table class="plain"><thead><tr><th>#</th><th>Check</th><th>See it</th></tr></thead><tbody>
      <tr><td>1</td><td>Two-agent network + manifest on an ordinary HTTPS host</td>
        <td><span class="mono">eranos_helper</span> + <span class="mono">shift_explainer</span> ·
        <a href="agent-manifest.json">manifest</a> · <a href="eranos_helper.network.json">network JSON</a> ·
        <a href="eranos_helper.hocon">source .hocon</a></td></tr>
      <tr><td>2</td><td>Default router, plus BYOK</td>
        <td>BYOK-first today: <a href="#/settings">connect Otari/OpenRouter</a>, then search.
        No publisher-funded proxy yet, so a keyless search uses the direct check instead. Said plainly, not hidden.</td></tr>
      <tr><td>3</td><td>Internal agent + grounded capability</td>
        <td><span class="mono">shift_explainer</span> explains verdicts; code decides them.
        Ask the assistant “why is that shift Ask first?” after a search.</td></tr>
      <tr><td>4</td><td>After approval, an exact named network from a second origin runs locally</td>
        <td><button class="ghost" id="demo-partner">${App.assistantReady ? "Ask Riverside's desk" : "Check Riverside directly (no assistant)"}</button>
        <span class="muted">${App.assistantReady
          ? `Consent card first; <span class="mono">riverside_foodbank_desk</span> runs in this tab.`
          : App.assistantFailed
          ? `The assistant could not load, so this runs the direct check instead: your permission first, then the public shift list. Connect a key to see the desk network run in this tab.`
          : `No AI key connected, so this runs the direct check instead: your permission first, then the public shift list. Connect a key to see <span class="mono">riverside_foodbank_desk</span> run in this tab.`}
        See <a href="#/activity">Activity</a>.</span></td></tr>
      <tr><td>5</td><td>Peer never gets the key and can't change the router</td>
        <td>Charity manifests name their own router, informationally. Partner calls run on
        your router with your key; the key goes only to that router. Check the network tab:
        no key in any request to a charity origin.</td></tr>
      <tr><td>6</td><td>Private context absent at the peer</td>
        <td>Your profile never enters private context at all. The exact request a desk receives:
        <span class="mono">“${esc(request)}”</span> (${request.length} chars, time + skills only).
        No name, phone, profile field or booking code.</td></tr>
      <tr><td>7</td><td>Visible errors</td>
        <td><p class="btn-row"><button class="ghost" data-demo="invalid">Invalid network</button>
        <button class="ghost" data-demo="cycle">Cycle a ↔ b</button>
        <button class="ghost" data-demo="budget">5th charity (over budget)</button>
        <button class="ghost" data-demo="unknown">Unknown desk (denied origin)</button>
        <button class="ghost" data-demo="tampered">Tampered record</button>
        <button class="ghost" data-demo="revoked">Revoked key</button></p>
        <p role="status" id="demo-note"></p></td></tr>
    </tbody></table></div></div>`;
  $("#demo-partner").addEventListener("click", () => {
    Store.saveSearch({ ...App.search(), charities: ["riverside-foodbank"] });
    if (App.assistantReady) askViaAssistant();
    else askDirectly();
  });
  view.querySelectorAll("[data-demo]").forEach((b) => b.addEventListener("click", async () => {
    const note = $("#demo-note");
    const show = (cls, text) => { note.innerHTML = `<span class="tag ${cls}">${esc(text)}</span>`; };
    try {
      if (b.dataset.demo === "budget") {
        const refusal = charityLimitRefusal(CHARITIES.map((c) => c.slug), "a-fifth-charity");
        show(refusal ? "error" : "meets", refusal
          ? `Real limit check refused a 5th charity: "${refusal}" (runtime budget is also 4 partner calls per message, 1 per partner).`
          : "Limit check allowed a 5th charity — that would be a bug.");
      } else if (b.dataset.demo === "unknown") {
        const { manifestAllowsPeer } = await import("./runtime/engine.js");
        const manifest = await (await fetch("agent-manifest.json")).json();
        const allowed = manifestAllowsPeer("https://unknown-desk.example", manifest);
        if (!allowed) Store.logActivity({ kind: "blocked", text: "Conformance demo: runtime peer check refused https://unknown-desk.example (not in allowed_peers)." });
        show(allowed ? "meets" : "error", allowed
          ? "Runtime peer check ALLOWED unknown-desk.example — that would be a bug."
          : "Runtime peer check refused https://unknown-desk.example: not in this site's allowed_peers. No call was made.");
      } else if (b.dataset.demo === "tampered") {
        const tampered = structuredClone(SAMPLE_ENVELOPE);
        tampered.record.hours += 1;
        const result = await verifyRecord(tampered);
        show(result.status === "genuine" ? "meets" : "error",
          `Sample record with hours changed ${SAMPLE_ENVELOPE.record.hours} → ${tampered.record.hours}: ${result.headline || result.reason}`);
      } else if (b.dataset.demo === "revoked") {
        const keyDoc = await fetchKeyDoc(SAMPLE_ENVELOPE.record.charity_origin);
        if (!keyDoc) { show("ask_first", "Could not reach Riverside's key document, so this can't be checked right now."); return; }
        const revokedDoc = structuredClone(keyDoc);
        for (const k of revokedDoc.keys) k.revoked_at = new Date().toISOString();
        const result = await verifyEnvelope(SAMPLE_ENVELOPE, revokedDoc);
        show(result.status === "genuine" ? "meets" : "error",
          `Sample record checked against a locally-revoked copy of Riverside's key (no live key revoked): ${result.reason}`);
      } else {
        const { AgentNetwork, validateNetwork } = await import("./runtime/kernel.js");
        if (b.dataset.demo === "invalid") {
          const cfg = await (await fetch("conformance/invalid.network.json")).json();
          const { errors } = validateNetwork(new AgentNetwork(cfg, cfg.name));
          show(errors.length ? "error" : "meets", errors.length
            ? `Runtime validator refused the invalid network: ${errors.join(" ")}`
            : "Runtime validator accepted the invalid network — that would be a bug.");
        } else {
          const [a, bb] = await Promise.all(["conformance/cycle_a.network.json", "conformance/cycle_b.network.json"]
            .map(async (f) => (await fetch(f)).json()));
          const { errors } = validateNetwork(new AgentNetwork({ name: "cycle", tools: [...a.tools, ...bb.tools] }, "cycle"));
          const { consumeAgentBudget } = await import("./runtime/runner.js");
          const composition = { agentCalls: 0, maxAgentCalls: 24, deadline: Date.now() + 90000 };
          let reason = null;
          while (!reason) reason = consumeAgentBudget(composition);
          show("ask_first", `Cycle fixtures validate with ${errors.length} errors. Running the a↔b loop needs an AI key; the runtime budget that stops it is real — after ${composition.agentCalls} agent calls it refuses: "${reason}".`);
        }
      }
    } catch (e) {
      show("error", `Demo failed to run: ${e.message}`);
    }
  }));
}

function viewAbout(view) {
  view.innerHTML = `
    <p class="eyebrow">About &amp; privacy</p><h1>Everyone brings something to the table.</h1>
    <div class="panel">
      <p>In ancient Greece, an <em>eranos</em> was a shared table: everyone brought something.
      Eranos brings that to volunteering. Your agent asks each charity's own volunteer desk
      for open shifts, with your permission every time. There's no central platform.</p>
      <h2>Privacy, plainly</h2>
      <ul>
        <li>Your messages and the page data you share go to the AI model provider you choose.</li>
        <li>Your profile stays on this device. Charities only see a time window and skills until you sign up in their own window.</li>
        <li>Signed records live on your device. A verify link keeps the record in the part of the link that is never sent to a server.</li>
        <li>Sample charities and people are fictional.</li>
      </ul>
      <h2>Honest limits</h2>
      <ul>
        <li>A signed record proves the charity signed it, not that the hours happened.</li>
        <li>If a charity's key leaks, it revokes the key and re-issues records; old ones stop verifying.</li>
        <li>The volunteer name on a record is self-typed at sign-up.</li>
        <li>Requirement checks are only as good as your profile and the charity's listed requirements. “Ask first” exists for everything code can't settle.</li>
      </ul>
      <h2>For charities</h2>
      <p>Any charity can add a volunteer desk to its own site with the free desk template
      (about 20 minutes): publish shifts, take sign-ups in your own window, sign hours
      records your volunteers keep. No platform owns the record.</p>
      <p><a class="btn ghost" href="verify/">Verify a record</a>
      <a class="btn ghost" href="#/conformance">Conformance demos</a></p>
    </div>`;
}

// ---------- router ----------
const NAV = { "": "find", results: "find", shift: "find", "sign-up": "find",
  mine: "mine", passport: "passport", settings: "settings", activity: "activity",
  conformance: "conformance", about: "about" };

let lastRoute = null;
function render() {
  const view = $("#view");
  if (!view) return;
  const parts = location.hash.replace(/^#\/?/, "").split("/").filter(Boolean).map(decodeURIComponent);
  const route = parts[0] || "";
  document.querySelectorAll("[data-nav]").forEach((a) =>
    a.toggleAttribute("aria-current", a.dataset.nav === (NAV[route] || "find")));
  document.querySelectorAll("[data-nav]").forEach((a) => {
    if (a.dataset.nav === (NAV[route] || "find")) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  });
  profileCard();
  if (route === "") viewFind(view);
  else if (route === "results") viewResults(view);
  else if (route === "shift") viewShift(view, parts[1], parts[2]);
  else if (route === "sign-up") viewSignUp(view, parts[1], parts[2]);
  else if (route === "mine") viewMine(view);
  else if (route === "passport") viewPassport(view);
  else if (route === "settings") viewSettings(view);
  else if (route === "activity") viewActivity(view);
  else if (route === "conformance") viewConformance(view);
  else if (route === "about") viewAbout(view);
  else view.innerHTML = `<h1>Not found.</h1><p><a href="#/">Find shifts</a></p>`;
  // Phone: a view change must open at the top, not wherever the previous
  // view (or the assistant consent cards) left the scroll. In-place
  // rerenders of the same route keep the visitor's place.
  if (route !== lastRoute) {
    lastRoute = route;
    // Sidebar beside the page (desktop): scroll to the very top so the
    // logo is never cut off. Menu above the page (phone, <=820px):
    // scroll to the view top as before.
    if (window.matchMedia("(min-width: 821px)").matches) window.scrollTo(0, 0);
    else view.scrollIntoView({ block: "start" });
    const heading = view.querySelector("h1");
    if (heading) { heading.tabIndex = -1; heading.focus({ preventScroll: true }); }
  }
}

if (typeof window !== "undefined") {
  window.addEventListener("hashchange", render);
  $("#menu-btn")?.addEventListener("click", () => {
    const nav = $("#side-nav");
    const open = nav.classList.toggle("open");
    $("#menu-btn").setAttribute("aria-expanded", String(open));
  });
  render();
  App.watchSlyData();
  // First visit: an inline invitation on Find shifts, not a modal — the
  // assistant and the conformance checker must be usable immediately.
}
