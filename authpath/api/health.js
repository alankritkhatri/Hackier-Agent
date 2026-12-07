// GET /api/health → which keys are configured (never their values).
import { MODEL } from "./_lib/agent.js";
import { sendJson } from "./_lib/http.js";
import { missingKeys } from "./_lib/errors.js";

export default function handler(_req, res) {
  const missing = missingKeys();
  sendJson(res, 200, { ok: true, live: !missing, missing: missing || null, model: MODEL, context7_key: Boolean(process.env.CONTEXT7_API_KEY) });
}
