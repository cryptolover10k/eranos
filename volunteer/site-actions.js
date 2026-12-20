// Eranos site actions (spec §4.1). Local only: the bridge shares none of
// these (no bridge/bridge-actions.js), so a peer can never call them.
// The private profile is read inside check_shifts from Eranos-origin
// localStorage and never returned; only verdicts leave the action.
import { App } from "./app.js";

class SiteActions {
  static registerActions(actions) {
    actions.register({
      name: "get_search",
      description: "Read the visitor's current search from the page: time window, skills and chosen charities. No profile data. Changes nothing.",
      effect: "read",
      inputSchema: { type: "object", additionalProperties: false, properties: {} },
      execute: () => App.getSearch(),
    });
    actions.register({
      name: "check_shifts",
      description: "Fetch one charity's public shift list and check each shift's requirements against the visitor's private profile on their device. Returns verdicts (Meets, Ask first, Doesn't meet) and check lines. The profile itself is never returned. Call after that charity answers.",
      effect: "read",
      inputSchema: {
        type: "object", additionalProperties: false, required: ["charity"],
        properties: {
          charity: { type: "string", description: "Charity slug: riverside-foodbank, paws-shelter, pagemates or commons-garden." },
        },
      },
      execute: (args) => App.checkShifts(args.charity),
    });
    actions.register({
      name: "record_results",
      description: "Store the search outcome for the Results screen: which charities answered, declined or could not be reached. Validates its input; deletes nothing.",
      effect: "write",
      inputSchema: {
        type: "object", additionalProperties: false, required: ["charities"],
        properties: {
          charities: {
            type: "array", maxItems: 4,
            items: {
              type: "object", additionalProperties: false, required: ["slug", "status"],
              properties: {
                slug: { type: "string" },
                status: { type: "string", enum: ["answered", "declined", "unreachable", "no_shifts"] },
              },
            },
          },
        },
      },
      execute: (args) => App.recordResults(args),
    });
    actions.register({
      name: "save_booking",
      description: "Store a booking summary for My shifts after a charity sign-up window succeeds. Never include a booking code: the page attaches it privately. Overwrites nothing silently.",
      effect: "write",
      inputSchema: {
        type: "object", additionalProperties: false, required: ["charity", "shiftId"],
        properties: {
          charity: { type: "string", description: "Charity slug." },
          shiftId: { type: "string" },
          shiftTitle: { type: "string" },
          start: { type: "string" },
          where: { type: "string" },
        },
      },
      execute: (args) => App.saveBooking(args),
    });
    actions.register({
      name: "save_records",
      description: "Add collected signed hours records to the Hours passport. Takes no arguments: the page reads the records from private context, verifies each signature, and saves only genuine ones. No model sees the records.",
      effect: "write",
      inputSchema: { type: "object", additionalProperties: false, properties: {} },
      execute: () => App.saveRecords(),
    });
  }
}
export const registerActions = SiteActions.registerActions;
