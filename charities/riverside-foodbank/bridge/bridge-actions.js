// Actions shared with other agent sites through the action bridge.
// Reads return exactly what the public Volunteer page shows, so they are
// shared with every caller; writes are exact-origin only (windows.js).
import { CollectWindow, SignUpWindow } from "./windows.js";

async function getJson(path) {
  const res = await fetch(new URL(path, import.meta.url));
  if (!res.ok) return { ok: false, reason: "The desk could not answer just now." };
  return res.json();
}

export async function registerActions(actions) {
  actions.register({
    name: "list_open_shifts",
    description: "List this charity's open volunteer shifts with times, places left, skills and requirements. Changes nothing. Call it before answering about shifts.",
    effect: "read",
    availability: "bridge",
    callerOrigins: ["*"],
    inputSchema: {
      type: "object", additionalProperties: false,
      properties: {
        from: { type: "string", description: "Earliest date YYYY-MM-DD, if given." },
        to: { type: "string", description: "Latest date YYYY-MM-DD, if given." },
        skills: { type: "array", items: { type: "string" }, description: "Skills offered, e.g. cooking." },
      },
    },
    execute: (args) => {
      const q = new URLSearchParams();
      if (args.from) q.set("from", args.from);
      if (args.to) q.set("to", args.to);
      if (args.skills?.length) q.set("skills", args.skills.join(","));
      return getJson(`../api/shifts?${q}`);
    },
  });
  actions.register({
    name: "get_desk_info",
    description: "Read this charity's address, contact route and what to bring. Changes nothing.",
    effect: "read",
    availability: "bridge",
    callerOrigins: ["*"],
    inputSchema: { type: "object", additionalProperties: false, properties: {} },
    execute: () => getJson("../api/desk-info"),
  });
  actions.register(await SignUpWindow.definition());
  actions.register(await CollectWindow.definition());
}
