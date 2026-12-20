import { deskFromSiteRoot, netlifyHandler } from "../../lib/http.mjs";
let handler;
export async function handler(event) {
  if (!handler) handler = netlifyHandler(await deskFromSiteRoot(new URL("../../", import.meta.url)));
  return handler(event);
}
