// Serves web/ on this computer only: node web/tools/serve.mjs, then open the address it prints.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const PORT = Number(process.env.PORT) || 8099;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2", ".mp3": "audio/mpeg" };

createServer(async (req, res) => {
  try {
    const path = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
    const file = normalize(ROOT + (path === "/" ? "index.html" : path.slice(1)));
    if (!file.startsWith(normalize(ROOT + sep))) throw new Error("outside web/");
    const body = await readFile(file);
    res.writeHead(200, { "content-type": TYPES[extname(file)] || "text/plain", "cache-control": "no-store" });
    res.end(body);
  } catch {
    res.writeHead(404).end("not found");
  }
}).listen(PORT, "127.0.0.1", () => console.log(`Racket: http://127.0.0.1:${PORT}/ (add ?demo=1 for demo rooms)`));
