// Serves dist/ with the same security headers Vercel applies (vercel.json), so the CSP can be tested locally.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
const dist = new URL("../dist", import.meta.url).pathname;
const cfg = JSON.parse(fs.readFileSync(new URL("../vercel.json", import.meta.url).pathname, "utf8"));
const headers = Object.fromEntries(cfg.headers[0].headers.map((h) => [h.key, h.value]));
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".woff2": "font/woff2" };
http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split("?")[0]);
  if (p === "/") p = "/index.html";
  const f = path.join(dist, p);
  if (!f.startsWith(dist) || !fs.existsSync(f)) { res.writeHead(404); return res.end("nf"); }
  res.writeHead(200, { ...headers, "Content-Type": types[path.extname(f)] || "application/octet-stream" });
  fs.createReadStream(f).pipe(res);
}).listen(4173, "127.0.0.1");
