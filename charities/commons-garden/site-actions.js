// Local site actions for the charity's own assistant. The bridge versions
// (bridge/bridge-actions.js) share the same names with other agent sites.
import { App } from "./app.js";

class SiteActions {
  static registerActions(actions) {
    actions.register({
      name: "list_open_shifts",
      description: "List this charity's open volunteer shifts with times, places left and requirements. Changes nothing. Call it before answering about shifts.",
      effect: "read",
      inputSchema: {
        type: "object", additionalProperties: false,
        properties: {
          from: { type: "string", description: "Earliest date YYYY-MM-DD, if the visitor gave one." },
          to: { type: "string", description: "Latest date YYYY-MM-DD, if the visitor gave one." },
          skills: { type: "array", items: { type: "string" }, description: "Skills the visitor offered, e.g. cooking." },
        },
      },
      execute: (args) => App.page.listShifts(args),
    });
    actions.register({
      name: "get_desk_info",
      description: "Read this charity's address, contact route and what to bring. Changes nothing.",
      effect: "read",
      inputSchema: { type: "object", additionalProperties: false, properties: {} },
      execute: () => App.page.deskInfo(),
    });
  }
}
export const registerActions = SiteActions.registerActions;
