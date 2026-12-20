// Mounts the assistant on the Volunteer page. Page works without it.
export class AssistantMount {
  static GREETING = "I can list our open volunteer shifts and their requirements. Sign-up happens on this page, where you type your own name and phone.";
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
      const needsKey = !booted.engine.mockLLM && !booted.engine.publisherFundedLLM
        && (!booted.engine.byokKey || booted.engine.byokKey === "demo");
      status.textContent = needsKey
        ? "Assistant needs your AI provider key. Add it in AI model settings below."
        : "Assistant connected to this page.";
      if (!needsKey) {
        const first = document.querySelector("#ns-msgs .ns-msg.bot");
        if (first) first.textContent = AssistantMount.GREETING;
      }
      return booted.engine;
    } catch (e) {
      status.textContent = "The assistant could not load. You can still use the page directly.";
      console.error("Assistant startup failed", e);
      return null;
    }
  }
}
AssistantMount.start();
