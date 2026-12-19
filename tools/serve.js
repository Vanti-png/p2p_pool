// Local test server: node tools/serve.js [port]
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, resolve, sep } from "node:path";

const root = resolve(import.meta.dirname, "..", "app");
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".webp": "image/webp" };
const port = +(process.argv[2] ?? 8080);

const server = createServer(async (req, res) => {
  const reply = (code, type = "text/plain", body = "") =>
    res.writeHead(code, { "content-type": type, "cache-control": "no-store", "x-content-type-options": "nosniff" }).end(body);
  let path;
  try {
    path = new URL(req.url, "http://x").pathname.replace(/\/$/, "/index.html");
  } catch {
    return reply(400);
  }
  const file = join(root, path);
  if (!file.startsWith(root + sep)) return reply(403);
  try {
    reply(200, types[extname(file)] ?? "application/octet-stream", await readFile(file));
  } catch {
    reply(404);
  }
});
server.listen(port, "127.0.0.1", () => console.log(`http://localhost:${server.address().port}`));
