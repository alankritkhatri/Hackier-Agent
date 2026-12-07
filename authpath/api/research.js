// POST /api/research { product } → server-sent events:
//   progress { id, label, status: running|done|error, detail? }   (the live checklist)
//   result   { guide }                                             (schema-valid, link-checked)
//   error    { message }
// Closing the connection cancels the research.

import { MODEL, research, Run } from "./_lib/agent.js";
import { finalize } from "./_lib/finalize.js";
import { openSse, readBody, sendJson } from "./_lib/http.js";
import { friendly, missingKeys } from "./_lib/errors.js";

export const config = { maxDuration: 300 };

export default async function handler(req, res) {
  if (req.method !== "POST") return sendJson(res, 405, { error: "Use POST." });
  const missing = missingKeys();
  if (missing) return sendJson(res, 503, { error: `${missing} not set on the server. See README → Setup.` });

  let product;
  try {
    product = (await readBody(req)).product;
  } catch {
    return sendJson(res, 400, { error: "Send JSON: { \"product\": { … } }" });
  }
  if (!product || typeof product.name !== "string" || !product.name.trim()) return sendJson(res, 400, { error: "product.name is required." });
  product = {
    name: product.name.slice(0, 100),
    official_domain: String(product.official_domain || "").slice(0, 100),
    portal_url: String(product.portal_url || "").slice(0, 300),
    description: String(product.description || "").slice(0, 300),
  };

  const sse = openSse(res);
  const ctrl = new AbortController();
  res.on("close", () => ctrl.abort(new Error("client disconnected")));

  try {
    const run = new Run(sse.emit, ctrl.signal);
    const { guide, duration_ms } = await research(product, run);
    await finalize(guide, { pages: run.pages, signal: ctrl.signal, onProgress: (p) => sse.emit("progress", p) });
    guide.meta = { generated: true, hand_checked: false, model: MODEL, duration_ms, tool_calls: run.toolCalls };
    sse.emit("result", { guide });
  } catch (err) {
    if (!ctrl.signal.aborted) {
      console.error("research failed", err);
      sse.emit("error", { message: friendly(err) });
    }
  } finally {
    sse.close();
  }
}
