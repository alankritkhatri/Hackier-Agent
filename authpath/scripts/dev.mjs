// Local server that behaves like Vercel for this app: static files from the project root, and
// /api/<name> routed to api/<name>.js. No Vercel CLI or login needed. Usage: npm run dev
import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { extname, join, normalize, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
try {
  process.loadEnvFile(join(ROOT, ".env"));
} catch {
  console.warn("No .env found: copy .env.example to .env and add your keys (the seed guides work without them).");
}
const PORT = Number(process.env.PORT) || 3000;
const TYPES = { ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".json": "application/json; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon", ".webmanifest": "application/manifest+json" };
const PRIVATE = /^(\.env|\.git|node_modules|scripts|api|package)/; // never serve these as static files

createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  try {
    const api = url.pathname.match(/^\/api\/([a-z-]+)\/?$/);
    if (api) {
      const mod = await import(pathToFileURL(join(ROOT, "api", `${api[1]}.js`)).href).catch(() => null);
      if (!mod) return res.writeHead(404).end("Not found");
      return await mod.default(req, res);
    }
    let path = normalize(decodeURIComponent(url.pathname)).replace(/^[/\\]+/, "");
    if (!path || path.endsWith(sep)) path = join(path, "index.html");
    const file = resolve(ROOT, path);
    if (!file.startsWith(ROOT + sep) || PRIVATE.test(path)) return res.writeHead(404).end("Not found");
    const info = await stat(file).catch(() => null);
    if (!info?.isFile()) return res.writeHead(404).end("Not found");
    res.writeHead(200, { "content-type": TYPES[extname(file)] || "application/octet-stream", "cache-control": "no-cache" });
    res.end(await readFile(file));
  } catch (err) {
    console.error(err);
    if (!res.headersSent) res.writeHead(500).end("Server error");
  }
}).listen(PORT, () => console.log(`AuthPath on http://localhost:${PORT}`));
