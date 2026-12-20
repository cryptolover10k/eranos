import { deskFromSiteRoot, vercelHandler } from "../../lib/http.mjs";
let handler;
export default async function (req, res) {
  if (!handler) handler = vercelHandler(await deskFromSiteRoot(new URL("../../", import.meta.url)));
  return handler(req, res);
}
