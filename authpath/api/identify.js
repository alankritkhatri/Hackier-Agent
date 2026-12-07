// POST /api/identify { query } → { status, candidates[] }
// One Exa search, then one Claude call with a strict JSON schema to name the product(s) it found.

import { anthropic, FALLBACK, MODEL } from "./_lib/agent.js";
import { baseDomain, readBody, sendJson } from "./_lib/http.js";
import { exaSearch } from "./_lib/sources.js";
import { friendly, missingKeys } from "./_lib/errors.js";

const RESULT_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["status", "candidates"],
  properties: {
    status: { type: "string", enum: ["found", "ambiguous", "not_found"] },
    candidates: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["name", "official_domain", "portal_url", "description"],
        properties: {
          name: { type: "string" },
          official_domain: { type: "string", description: "Bare domain, e.g. notion.com" },
          portal_url: { type: "string", description: "Developer portal or API docs URL from the results, or empty" },
          description: { type: "string", description: "One plain sentence about the product" },
        },
      },
    },
  },
};

const INSTRUCTIONS = `You identify which software product a developer means, so they can register an OAuth app with it.
You get web search results. Use only domains and URLs that appear in them; never invent one.
"found": one clear product. "ambiguous": list 2 or 3 likely products, most likely first. "not_found": nothing fits.
"portal_url" is the developer portal or API documentation URL if one appears in the results, otherwise "".`;

export default async function handler(req, res) {
  if (req.method !== "POST") return sendJson(res, 405, { error: "Use POST." });
  const missing = missingKeys();
  if (missing) return sendJson(res, 503, { error: `${missing} not set on the server. See README → Setup.` });

  let query;
  try {
    query = String((await readBody(req)).query || "").trim().slice(0, 200);
  } catch {
    return sendJson(res, 400, { error: "Send JSON: { \"query\": \"…\" }" });
  }
  if (query.length < 2) return sendJson(res, 400, { error: "Type a product name." });

  try {
    const looksLikeDomain = /^[\w-]+(\.[\w-]+)+$/.test(query.replace(/^https?:\/\//, "").split("/")[0]);
    const results = await exaSearch({
      query: `${query} official website developer API documentation`,
      numResults: 8,
      chars: 400,
      includeDomains: looksLikeDomain ? [baseDomain(query.replace(/^https?:\/\//, "").split("/")[0])] : undefined,
    });
    if (!results.length) return sendJson(res, 200, { status: "not_found", candidates: [] });

    const listing = results.map((r, i) => `[${i + 1}] ${r.title}\nURL: ${r.url}\n${r.text}`).join("\n\n");
    const msg = await anthropic().beta.messages.create({
      model: MODEL,
      max_tokens: 4000,
      system: INSTRUCTIONS,
      messages: [{ role: "user", content: `The developer typed: ${JSON.stringify(query)}\n\nSearch results:\n${listing}` }],
      output_config: { effort: "low", format: { type: "json_schema", schema: RESULT_SCHEMA } },
      ...FALLBACK,
    });
    if (msg.stop_reason === "refusal") return sendJson(res, 422, { error: "Claude declined this lookup. Try the product's exact name." });
    const text = msg.content.filter((b) => b.type === "text").map((b) => b.text).join("");
    const out = JSON.parse(text);

    // Keep only URLs whose domain came back from the search.
    const seen = new Set(results.map((r) => baseDomain(r.url)));
    out.candidates = out.candidates.slice(0, 3).map((c) => ({
      ...c,
      official_domain: c.official_domain.replace(/^https?:\/\//, "").replace(/\/.*$/, "").replace(/^www\./, ""),
      portal_url: c.portal_url && seen.has(baseDomain(c.portal_url)) ? c.portal_url : "",
    }));
    if (!out.candidates.length) out.status = "not_found";
    return sendJson(res, 200, out);
  } catch (err) {
    console.error("identify failed", err);
    return sendJson(res, 502, { error: friendly(err) });
  }
}
