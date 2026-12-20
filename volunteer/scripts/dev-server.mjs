#!/usr/bin/env node
// Local dev server for the volunteer site: static files with the same
// public-file CORS headers production sends. Dev only.
// Usage: node scripts/dev-server.mjs [--port 8090] [--host 127.0.0.1] [--root .]
import { readFile, stat } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join, normalize } from "node:path";

const args = Object.fromEntries(process.argv.slice(2).reduce((a, v, i, arr) => {
  if (v.startsWith("--")) a.push([v.slice(2), arr[i + 1]]);
  return a;
}, []));
const root = args.root || new URL("../", import.meta.url).pathname;
const port = Number(args.port || 8090);
const host = args.host || "127.0.0.1";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript",
  ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml",
  ".png": "image/png", ".woff2": "font/woff2", ".hocon": "text/plain", ".md": "text/plain" };
const PUBLIC_CORS = [/agent-manifest\.json$/, /\.network\.json$/, /links\.json$/, /agent-mcp\.json$/, /\.well-known\//];

createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  let path = normalize(join(root, decodeURIComponent(url.pathname)));
  if (!path.startsWith(normalize(root))) { res.writeHead(403); return res.end(); }
  try {
    if ((await stat(path)).isDirectory()) path = join(path, "index.html");
    const data = await readFile(path);
    const headers = { "content-type": TYPES[extname(path)] || "application/octet-stream" };
    if (PUBLIC_CORS.some((re) => re.test(url.pathname))) headers["access-control-allow-origin"] = "*";
    if (url.pathname.endsWith("runtime/sandbox-worker.js")) {
      headers["content-security-policy"] = "default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'";
    }
    res.writeHead(200, headers);
    res.end(data);
  } catch {
    res.writeHead(404, { "content-type": "text/plain" });
    res.end("Not found");
  }
}).listen(port, host, () => console.log(`Eranos volunteer dev server http://${host}:${port}/ (root ${root})`));
