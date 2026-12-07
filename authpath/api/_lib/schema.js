// The guide schema, written once and used twice: rendered into the agent's prompt, and used to
// validate what comes back. Tri-state answers use "yes" | "no" | "unknown" so an honest
// "unknown, contact the provider" never has to be forced into a boolean.

const str = { t: "string" };
const strOrEmpty = { t: "string", empty: true };
const url = { t: "url" };
const urlOrEmpty = { t: "url", empty: true };
const urls = { t: "array", of: url };
const tri = { t: "enum", values: ["yes", "no", "unknown"] };
const confidence = { t: "enum", values: ["official", "community", "inferred"] };
const obj = (fields) => ({ t: "object", fields });
const arr = (of, min = 0) => ({ t: "array", of, min });

export const GUIDE = obj({
  product: str,
  official_domain: str,
  portal_url: urlOrEmpty,
  auth_model: obj({
    kind: { t: "enum", values: ["oauth2", "oauth2_partner_only", "oauth2_paid_plan_only", "api_key_only", "multiple_app_types", "none"] },
    self_serve: { t: "boolean" },
    summary: str,
    app_types: arr(obj({ name: str, when_to_use: str })),
    sources: urls,
    confidence,
  }),
  app_type_recommended: strOrEmpty,
  difficulty: obj({ score: { t: "integer", min: 0, max: 4 }, reason: str }),
  time: obj({ setup_minutes: str, approval_wait: str, sources: urls, confidence }),
  localhost: obj({ allowed: tri, notes: strOrEmpty, source: urlOrEmpty, confidence }),
  redirect_uri_rules: obj({
    https_required: tri,
    localhost_allowed: tri,
    loopback_ip_allowed: tri,
    wildcards_allowed: tri,
    exact_match: tri,
    notes: strOrEmpty,
    sources: urls,
    confidence,
  }),
  prerequisites: arr(obj({ item: str, detail: strOrEmpty, sources: urls, confidence })),
  steps: arr(
    obj({
      title: str,
      detail: str,
      actor: { t: "enum", values: ["agent", "human"] },
      why: str,
      fields: arr(obj({ name: str, meaning: str, required: tri, example: strOrEmpty, editable_later: tri })),
      sources: urls,
      confidence,
    }),
  ),
  scopes: arr(obj({ name: str, purpose: str, triggers_review: tri, source: urlOrEmpty, confidence })),
  pre_approval_limits: arr(obj({ limit: str, detail: strOrEmpty, source: urlOrEmpty, confidence })),
  review: obj({ required: { t: "enum", values: ["yes", "no", "optional", "unknown"] }, process: str, wait: str, source: urlOrEmpty, confidence }),
  glossary: arr(obj({ term: str, definition: str, source: url })),
  common_issues: arr(obj({ issue: str, fix: str, source: url, confidence })),
  changes_last_12_months: arr(obj({ date: strOrEmpty, change: str, source: url })),
  conflicts: arr(obj({ topic: str, positions: arr(obj({ claim: str, source: url, date: strOrEmpty }), 2), resolution: str })),
  unknowns: arr(str),
  provider_email_draft: strOrEmpty,
  sources: arr(obj({ url, title: str, date: strOrEmpty, kind: { t: "enum", values: ["official", "changelog", "manifest", "context7", "community"] } }), 1),
  last_verified: strOrEmpty,
});

const isUrl = (v) => {
  try {
    return /^https?:$/.test(new URL(v).protocol);
  } catch {
    return false;
  }
};

/** Returns a list of human-readable problems, empty when `value` matches `spec`. */
export function validate(value, spec = GUIDE, path = "guide", errors = []) {
  if (errors.length >= 40) return errors;
  const fail = (msg) => errors.push(`${path}: ${msg}`);
  switch (spec.t) {
    case "string":
      if (typeof value !== "string") fail("expected a string");
      else if (!spec.empty && !value.trim()) fail("must not be empty");
      break;
    case "url":
      if (typeof value !== "string") fail("expected a URL string");
      else if (value === "" ? !spec.empty : !isUrl(value)) fail(`not a valid http(s) URL: ${JSON.stringify(value).slice(0, 80)}`);
      break;
    case "boolean":
      if (typeof value !== "boolean") fail("expected true or false");
      break;
    case "integer":
      if (!Number.isInteger(value) || value < spec.min || value > spec.max) fail(`expected an integer from ${spec.min} to ${spec.max}`);
      break;
    case "enum":
      if (!spec.values.includes(value)) fail(`expected one of ${spec.values.join(" | ")}, got ${JSON.stringify(value)}`);
      break;
    case "array":
      if (!Array.isArray(value)) fail("expected an array");
      else {
        if (value.length < (spec.min || 0)) fail(`needs at least ${spec.min} item(s)`);
        value.forEach((v, i) => validate(v, spec.of, `${path}[${i}]`, errors));
      }
      break;
    case "object":
      if (!value || typeof value !== "object" || Array.isArray(value)) fail("expected an object");
      else for (const [k, s] of Object.entries(spec.fields)) {
        if (!(k in value)) fail(`missing field "${k}"`);
        else validate(value[k], s, `${path}.${k}`, errors);
      }
      break;
  }
  return errors;
}

/** A compact, readable rendering of the schema for the system prompt. */
export function describe(spec = GUIDE, indent = "") {
  const next = indent + "  ";
  switch (spec.t) {
    case "string":
      return spec.empty ? "string (may be empty)" : "string";
    case "url":
      return spec.empty ? 'URL or ""' : "URL";
    case "boolean":
      return "true | false";
    case "integer":
      return `integer ${spec.min}-${spec.max}`;
    case "enum":
      return spec.values.map((v) => `"${v}"`).join(" | ");
    case "array":
      return `[ ${describe(spec.of, indent)} ]${spec.min ? ` (at least ${spec.min})` : ""}`;
    case "object":
      return `{\n${Object.entries(spec.fields).map(([k, s]) => `${next}"${k}": ${describe(s, next)}`).join(",\n")}\n${indent}}`;
  }
}

/** Pull the first JSON object out of a model reply, tolerating ```json fences or stray prose. */
export function extractJson(text) {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.indexOf("{");
  const end = body.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("the reply contains no JSON object");
  return JSON.parse(body.slice(start, end + 1));
}
