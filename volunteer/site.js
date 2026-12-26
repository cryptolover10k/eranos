// Mounts the assistant. The page works without it (app.js direct flow).
// The consent card is the runtime's UI (DECISIONS conflict 2): we style it
// with Eranos tokens, focus it, and log the decision to Activity. The
// Sends / Keeps here explanation lives in the page copy around the chat.
import { App } from "./app.js";
import { Store } from "./lib/store.mjs";

export class AssistantMount {
  static GREETING = "I help you find volunteer shifts by asking charities' own volunteer desks. Tell me when you're free and what you can help with, or use the sentence builder above. Each charity is contacted only after you agree.";
  static DIALOGS = {};

  static async start() {
    const status = document.querySelector("#assistant-status");
    const siteBase = new URL("./", import.meta.url).href;
    try {
      const { boot } = await import("./runtime/index.js");
      const booted = await boot("#agent-app", {
        originUrl: siteBase,
        sandboxWorkerUrl: new URL("runtime/sandbox-worker.js", siteBase).href,
      });
      AssistantMount.engine = booted.engine;
      App.engine = booted.engine;
      AssistantMount.defaultConsent = booted.engine.onConsent;
      booted.engine.onConsent = AssistantMount.consent;
      const needsKey = !booted.engine.mockLLM && !booted.engine.publisherFundedLLM
        && (!booted.engine.byokKey || booted.engine.byokKey === "demo");
      App.assistantReady = !needsKey;
      App.assistantFailed = false;
      status.textContent = needsKey
        ? "Assistant needs your AI provider key. Connect Otari or OpenRouter in AI model settings below — or check shifts directly, no assistant needed."
        : "Assistant connected. Your key goes only to the router you chose.";
      const modelLine = document.querySelector("#model-line");
      if (modelLine) {
        modelLine.innerHTML = needsKey
          ? `<a href="#/settings">Model: connect your key</a>`
          : `<a href="#/settings">Model: your connected key</a>`;
      }
      if (!needsKey) {
        const first = document.querySelector("#ns-msgs .ns-msg.bot");
        if (first) first.textContent = AssistantMount.GREETING;
      }
      App.rerender();
      return booted.engine;
    } catch (e) {
      // Distinct from needs-key: the page branches its copy and primary
      // actions on this, so nobody is told to connect a key to a runtime
      // that never loaded.
      App.assistantReady = false;
      App.assistantFailed = true;
      status.textContent = "The assistant could not load. You can still use the page directly — check shifts, sign up on a charity's page, and verify records.";
      const modelLine = document.querySelector("#model-line");
      if (modelLine) modelLine.innerHTML = `<a href="#/settings">Model: assistant could not load</a>`;
      console.error("Assistant startup failed", e);
      App.rerender();
      return null;
    }
  }

  static async consent(info) {
    const answer = AssistantMount.defaultConsent(info);
    AssistantMount.focusConsentCard();
    const decision = await answer;
    const label = info?.label || info?.host || "a charity";
    Store.logActivity({ kind: "consent",
      text: `${decision === "decline" ? "Declined" : "Allowed"} contacting ${label}${info?.host ? ` (${info.host})` : ""}.` });
    if (decision === "decline") {
      // Reflect the decline on the Results screen when we can name the charity.
      const slug = { "Riverside Food Bank": "riverside-foodbank", "Paws Shelter": "paws-shelter",
        "Pagemates": "pagemates", "Commons Garden": "commons-garden" }[info?.label];
      if (slug) App.setStatus(slug, "declined");
    }
    return decision;
  }

  static focusConsentCard() {
    const cards = document.querySelectorAll("#ns-msgs .ns-consent");
    const card = cards[cards.length - 1];
    const title = card?.querySelector(".ns-consent-title");
    if (!title) return;
    card.setAttribute("role", "group");
    card.setAttribute("aria-label", title.textContent);
    const active = document.activeElement;
    if (active && active !== document.body && !active.closest("#agent-app")) return;
    title.tabIndex = -1;
    title.focus();
  }
}

if (typeof window !== "undefined") {
  AssistantMount.start();
}
