// Starts the local dev server without API keys and checks routing, static files and key handling.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const PORT = 3999;
const base = `http://127.0.0.1:${PORT}`;
let server;

before(async () => {
  const env = { ...process.env, PORT: String(PORT), ANTHROPIC_API_KEY: "", EXA_API_KEY: "" };
  server = spawn(process.execPath, [fileURLToPath(new URL("./dev.mjs", import.meta.url))], { env, stdio: "pipe" });
  for (let i = 0; i < 50; i++) {
    try {
      await fetch(base);
      return;
    } catch {
      await new Promise((r) => setTimeout(r, 100));
    }
  }
  throw new Error("dev server did not start");
});
after(() => server?.kill());

test("serves the app and the seed guides", async () => {
  const html = await (await fetch(`${base}/`)).text();
  assert.match(html, /<title>AuthPath/);
  for (const p of ["/app.js", "/styles.css", "/favicon.svg", "/guides/index.json", "/guides/notion.json"]) {
    assert.equal((await fetch(base + p)).status, 200, p);
  }
});

test("never serves secrets or server code as static files", async () => {
  for (const p of ["/.env", "/.env.example", "/package.json", "/scripts/dev.mjs", "/api/_lib/agent.js", "/%2e%2e/backend/.env", "/..%2f..%2fbackend%2f.env", "/guides/..%2f.env"]) {
    assert.equal((await fetch(base + p)).status, 404, p);
  }
});

test("reports missing keys instead of failing obscurely", async () => {
  const h = await (await fetch(`${base}/api/health`)).json();
  assert.equal(h.live, false);
  assert.match(h.missing, /ANTHROPIC_API_KEY/);
  const r = await fetch(`${base}/api/identify`, { method: "POST", headers: { "content-type": "application/json" }, body: '{"query":"slack"}' });
  assert.equal(r.status, 503);
  assert.match((await r.json()).error, /not set on the server/);
});
