// Guide model: normalize untrusted JSON, export to Markdown, and encode share links.
import { SNIPPET_LANGUAGES } from "./types";
import type { Confidence, EndpointCheck, Guide, Product, RawGuide, Sensitivity, SnippetLanguage, Tri, Where, Who } from "./types";

/** Markdown code-fence names, where they differ from ours. */
const FENCE: Partial<Record<SnippetLanguage, string>> = { curl: "bash", csharp: "csharp" };
import { shortUrl } from "./url";

const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : v == null || v === "" ? [] : [v]);

export const str = (v: unknown, d = "contact provider"): string =>
  v === undefined || v === null || v === ""
    ? d
    : typeof v === "string"
      ? v
      : typeof v === "boolean"
        ? v
          ? "Yes"
          : "No"
        : Array.isArray(v)
          ? v.join(", ")
          : String(v);

const oneOf = <T extends string>(v: unknown, allowed: readonly T[], d: T): T => {
  const s = String(v).toLowerCase() as T;
  return allowed.includes(s) ? s : d;
};
const check = (c: unknown) => oneOf<EndpointCheck>(c, ["ok", "not_found", "unreachable", "unchecked"], "unchecked");
const conf = (c: unknown) => oneOf<Confidence>(c, ["verified", "sourced", "uncertain"], "uncertain");
const who = (w: unknown) => oneOf<Who>(w, ["agent", "human", "both"], "human");
const sens = (s: unknown) => oneOf<Sensitivity>(s, ["basic", "sensitive", "restricted"], "sensitive");
const truthy = (v: unknown) => v === true || v === "true";

/** Where a step happens. Guides written before "where" existed get it from the step's title. */
function whereOf(x: any): Where { // eslint-disable-line @typescript-eslint/no-explicit-any
  if (["console", "code", "review"].includes(x?.where)) return x.where;
  const t = `${x?.title ?? ""}`;
  if (/\b(submit|review|listing|approv|verification|wait)/i.test(t)) return "review";
  if (/\b(implement|exchange|code|store|refresh|handle|callback|call the api|request|redirect users|sdk|env|test the (install|flow))/i.test(t)) return "code";
  return "console";
}

const LOCALHOST = /localhost|127\.0\.0\.1|\[::1\]|loopback/i;
const NEGATED = /\b(not|never|no|cannot|can't|isn't|aren't|disallowed|rejected|unsupported)\b[^.;]{0,40}(localhost|127\.0\.0\.1|loopback)|(localhost|127\.0\.0\.1|loopback)[^.;]{0,40}\b(not (allowed|supported|accepted|permitted)|disallowed|rejected|unsupported)\b/i;

/** Localhost redirect support: the agent's answer, or for older guides, read from the redirect rules text. */
function localhostOf(o: any): { localhost_redirect: Tri; localhost_note: string } { // eslint-disable-line @typescript-eslint/no-explicit-any
  const v = oneOf<Tri>(o.localhost_redirect, ["yes", "no", "unknown"], "unknown");
  const note = str(o.localhost_note, "");
  if (v !== "unknown" || o.localhost_redirect) return { localhost_redirect: v, localhost_note: note };
  const rules = str(o.redirect_uri_rules, "");
  if (!LOCALHOST.test(rules)) return { localhost_redirect: "unknown", localhost_note: "" };
  return { localhost_redirect: NEGATED.test(rules) ? "no" : "yes", localhost_note: "" };
}

/** How the guide page words localhost support: a short value, and a longer line for prompts and notes. */
export function localhostText(g: Guide): { short: string; long: string } {
  const { localhost_redirect: v, localhost_note: note } = g.oauth;
  if (v === "yes") return { short: "Supported", long: `Supported${note ? `: ${note}` : ""}` };
  if (v === "no")
    return {
      short: "Not supported",
      long: `Not supported${note ? `: ${note}` : ""}. Use a public HTTPS URL (a tunnel such as ngrok works for local testing)`,
    };
  return { short: "Not stated", long: "Not stated in the docs. Try http://localhost first; if it's rejected, use a public HTTPS URL" };
}

export function normalize(g: RawGuide | null | undefined, fallbackProduct: Partial<Product> = {}): Guide {
  g = g && typeof g === "object" ? g : {};
  const product = { ...fallbackProduct, ...(g.product || {}) };
  const s = g.summary || {};
  const o = g.oauth || {};
  const m = g.marketplace || {};
  const w = g.when_stuck || {};
  let diff = Number.parseInt(s.difficulty, 10);
  if (!Number.isFinite(diff)) diff = 2;
  diff = Math.max(0, Math.min(4, diff));
  /* eslint-disable @typescript-eslint/no-explicit-any */
  return {
    product: { name: str(product.name, "Unknown"), website: product.website || "", developer_portal: product.developer_portal || "", description: str(product.description, "") },
    summary: {
      difficulty: diff,
      difficulty_reason: str(s.difficulty_reason, ""),
      key_facts: arr(s.key_facts).map((x: any) => str(x, "")).filter(Boolean).slice(0, 4),
      setup_time: str(s.setup_time),
      approval_wait: str(s.approval_wait),
      cost: str(s.cost),
      works_before_approval: str(s.works_before_approval),
    },
    oauth: {
      app_type_name: str(o.app_type_name),
      auth_url: str(o.auth_url),
      token_url: str(o.token_url),
      grant_types: arr(o.grant_types).map(String),
      pkce: str(o.pkce),
      redirect_uri_rules: str(o.redirect_uri_rules),
      ...localhostOf(o),
      token_expiry: str(o.token_expiry),
      refresh_tokens: str(o.refresh_tokens),
      scopes: arr(o.scopes)
        .filter(Boolean)
        .map((x: any) => ({ name: str(x.name, "—"), description: str(x.description, ""), sensitivity: sens(x.sensitivity), needs_review: truthy(x.needs_review), found_in_docs: typeof x.found_in_docs === "boolean" ? x.found_in_docs : null })),
      auth_url_check: check(o.auth_url_check),
      token_url_check: check(o.token_url_check),
      endpoints_from_discovery: o.endpoints_from_discovery === true,
    },
    process: arr(g.process)
      .filter((x: any) => x && str(x.title, ""))
      .slice(0, 6)
      .map((x: any) => ({ title: str(x.title, ""), steps: arr(x.steps).map(Number).filter((k) => Number.isInteger(k) && k > 0) })),
    steps: arr(g.steps)
      .filter(Boolean)
      .map((x: any, i) => ({
        n: i + 1,
        title: str(x.title, `Step ${i + 1}`),
        detail: str(x.detail, ""),
        who: who(x.who),
        time: str(x.time, ""),
        gotchas: arr(x.gotchas).map(String).filter(Boolean),
        source: x.source || "",
        evidence: str(x.evidence, ""),
        confidence: conf(x.confidence),
        fields: arr(x.fields)
          .filter((f: any) => f && f.name)
          .slice(0, 12)
          .map((f: any) => ({
            name: String(f.name),
            meaning: str(f.meaning, ""),
            example: str(f.example, ""),
            required: oneOf<Tri>(f.required, ["yes", "no", "unknown"], "unknown"),
            changeable_later: oneOf<Tri>(f.changeable_later, ["yes", "no", "unknown"], "unknown"),
          })),
        where: whereOf(x),
        console_url: typeof x.console_url === "string" ? x.console_url : "",
        snippets: arr(x.snippets)
          .filter((s: any) => s && (SNIPPET_LANGUAGES as readonly string[]).includes(s.language) && str(s.code, "").trim())
          .filter((s: any, i: number, all: any[]) => all.findIndex((o: any) => o.language === s.language) === i)
          .sort((a: any, b: any) => SNIPPET_LANGUAGES.indexOf(a.language) - SNIPPET_LANGUAGES.indexOf(b.language))
          .map((s: any) => ({
            language: s.language,
            code: String(s.code).trimEnd(),
            urls_found: typeof s.urls_found === "boolean" ? s.urls_found : null,
          })),
      })),
    marketplace: {
      exists: truthy(m.exists),
      name: str(m.name, "Marketplace"),
      url: m.url || "",
      review_required: m.review_required,
      requirements: arr(m.requirements).map(String),
      review_time: str(m.review_time),
      limits_if_unlisted: str(m.limits_if_unlisted),
      source: m.source || "",
      confidence: conf(m.confidence),
    },
    glossary: arr(g.glossary)
      .filter((x: any) => x && x.term)
      .map((x: any) => ({ term: String(x.term), plain_meaning: str(x.plain_meaning, ""), provider_specific_name: str(x.provider_specific_name, "") })),
    blockers: arr(g.blockers)
      .filter((x: any) => x && x.issue)
      .map((x: any) => ({ issue: String(x.issue), fix: str(x.fix, "") })),
    when_stuck: { support_url: w.support_url || "", community_url: w.community_url || "", draft_email_to_provider: str(w.draft_email_to_provider, "") },
    conflicts: arr(g.conflicts)
      .filter((x: any) => x && str(x.topic, ""))
      .map((x: any) => ({
        topic: str(x.topic, ""),
        claims: arr(x.claims)
          .filter((c: any) => c && str(c.value, ""))
          .map((c: any) => ({ value: str(c.value, ""), source: str(c.source, "") })),
        advice: str(x.advice, ""),
      }))
      .filter((x: any) => x.claims.length >= 2),
    community_tips: arr(g.community_tips)
      .filter((x: any) => x && str(x.tip, "") && x.source)
      .map((x: any) => ({
        tip: str(x.tip, ""),
        source: String(x.source),
        kind: ["reddit", "github", "stackoverflow", "youtube", "blog", "forum"].includes(x.kind) ? x.kind : "blog",
      })),
    sources: arr(g.sources)
      .filter((x: any) => x && x.url)
      .map((x: any) => ({ title: str(x.title, shortUrl(x.url)), url: x.url, accessed: str(x.accessed, "") })),
    support: {
      emails: arr(g.support?.emails)
        .filter((x: any) => x && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(x.address)))
        .slice(0, 3)
        .map((x: any) => ({ address: String(x.address), label: str(x.label, ""), source: str(x.source, ""), guessed: x.guessed === true })),
      people: arr(g.support?.people)
        .filter((x: any) => x && x.name && /^https:\/\/([\w-]+\.)?linkedin\.com\/in\//.test(String(x.profile_url)))
        .slice(0, 3)
        .map((x: any) => ({
          name: String(x.name),
          role: str(x.role, ""),
          profile_url: String(x.profile_url),
          location: str(x.location, ""),
          email: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(x.email || "")) ? String(x.email) : "",
          email_source: str(x.email_source, ""),
          email_guessed: x.email_guessed === true,
          email_pattern: str(x.email_pattern, ""),
        })),
    },
  };
  /* eslint-enable @typescript-eslint/no-explicit-any */
}

export const WHO_LABEL: Record<Who, string> = { agent: "Agent", human: "Human", both: "Both" };

export const reviewRequired = (v: unknown) => (v === true || v === "true" ? "Yes" : v === false || v === "false" ? "No" : str(v));

export function toMarkdown(g: Guide, isSample: boolean): string {
  const s = g.summary;
  const o = g.oauth;
  const m = g.marketplace;
  const L: string[] = [];
  L.push(`# ${g.product.name} OAuth app guide`, "");
  if (isSample) L.push("> Sample guide: hand-written demo data. Verify against the sources.", "");
  L.push(g.product.description, "");
  L.push(`- Website: ${g.product.website || "n/a"}`, `- Developer portal: ${g.product.developer_portal || "n/a"}`, "");
  L.push("## Summary", "", "| Difficulty | Setup time | Approval wait | Cost |", "|---|---|---|---|");
  L.push(`| ${s.difficulty}/4 | ${s.setup_time} | ${s.approval_wait} | ${s.cost} |`, "");
  if (s.difficulty_reason) L.push(s.difficulty_reason, "");
  L.push(`**Works before approval:** ${s.works_before_approval}`, "");
  if (g.process.length) {
    L.push("## The whole process", "");
    g.process.forEach((ph, i) => L.push(`${i + 1}. ${ph.title}${ph.steps.length ? ` (steps ${ph.steps.join(", ")})` : ""}`));
    L.push("");
  }
  L.push("## Steps", "");
  g.steps.forEach((st) => {
    L.push(`### ${st.n}. ${st.title}`, "", `*${WHO_LABEL[st.who]}* · ${st.time || "time unknown"} · confidence: ${st.confidence}`, "", st.detail, "");
    if (st.gotchas.length) L.push("**Gotchas**", "", ...st.gotchas.map((x) => `- ${x}`), "");
    for (const sn of st.snippets) L.push("```" + (FENCE[sn.language] ?? sn.language), sn.code, "```", "");
    L.push(`Source: ${st.source || "contact provider"}`, "");
  });
  L.push("## OAuth details", "");
  L.push(`- App type: ${o.app_type_name}`, `- Authorization URL: \`${o.auth_url}\``, `- Token URL: \`${o.token_url}\``, `- Grant types: ${o.grant_types.join(", ") || "contact provider"}`);
  L.push(`- PKCE: ${o.pkce}`, `- Redirect URI rules: ${o.redirect_uri_rules}`, `- Localhost redirect URI: ${localhostText(g).long}`, `- Token expiry: ${o.token_expiry}`, `- Refresh tokens: ${o.refresh_tokens}`, "");
  if (o.scopes.length) {
    L.push("| Scope | Description | Sensitivity | Needs review |", "|---|---|---|---|");
    o.scopes.forEach((x) => L.push(`| \`${x.name}\` | ${x.description.replace(/\|/g, "\\|")} | ${x.sensitivity} | ${x.needs_review ? "yes" : "no"} |`));
    L.push("");
  }
  L.push("## Marketplace and review", "");
  if (m.exists) {
    L.push(`- Name: ${m.name}`, `- URL: ${m.url || "contact provider"}`, `- Review required: ${reviewRequired(m.review_required)}`, `- Review time: ${m.review_time}`, `- Limits if unlisted: ${m.limits_if_unlisted}`, `- Confidence: ${m.confidence}`);
    if (m.requirements.length) L.push("", "**Requirements**", "", ...m.requirements.map((r) => `- [ ] ${r}`));
  } else L.push("No public marketplace found.");
  L.push("");
  if (g.blockers.length) L.push("## Common blockers", "", ...g.blockers.map((b) => `- **${b.issue}**: ${b.fix}`), "");
  if (g.glossary.length)
    L.push("## Glossary", "", ...g.glossary.map((x) => `- **${x.term}**${x.provider_specific_name && x.provider_specific_name !== x.term ? ` (${x.provider_specific_name})` : ""}: ${x.plain_meaning}`), "");
  L.push("## When you're stuck", "", `- Support: ${g.when_stuck.support_url || "n/a"}`, `- Community: ${g.when_stuck.community_url || "n/a"}`, "");
  if (g.support.emails.length) L.push("**Support emails**", "", ...g.support.emails.map((e) => `- ${e.address}${e.label ? ` (${e.label})` : ""}${e.guessed ? ", guessed, not confirmed" : e.source ? `, listed on ${e.source}` : ""}`), "");
  if (g.support.people.length) L.push("**Support people (public profiles)**", "", ...g.support.people.map((x) => `- [${x.name}](${x.profile_url})${x.role ? `: ${x.role}` : ""}${x.email ? `, ${x.email}${x.email_guessed ? " (guessed)" : ""}` : ""}`), "");
  if (g.when_stuck.draft_email_to_provider) L.push("**Draft email**", "", "```", g.when_stuck.draft_email_to_provider, "```", "");
  if (g.sources.length) L.push("## Sources", "", ...g.sources.map((x, i) => `${i + 1}. [${x.title}](${x.url})${x.accessed ? ` (accessed ${x.accessed})` : ""}`), "");
  L.push("---", "Generated by Hackier.");
  return L.join("\n");
}

export function downloadMarkdown(g: Guide, isSample: boolean) {
  const blob = new Blob([toMarkdown(g, isSample)], { type: "text/markdown;charset=utf-8" });
  const a = Object.assign(document.createElement("a"), {
    href: URL.createObjectURL(blob),
    download: `${g.product.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "provider"}-oauth-guide.md`,
  });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// ------------------------------------------------------------ share links
// Saved guides are shared as /g/<id>. A guide that was not saved (the demo sample, or no database)
// travels in the URL hash instead (deflate + base64url), as before.

const b64url = {
  enc: (bytes: Uint8Array) => {
    let s = "";
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  },
  dec: (str: string) => Uint8Array.from(atob(str.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0)),
};

const pipe = async (bytes: Uint8Array, stream: CompressionStream | DecompressionStream) =>
  new Uint8Array(await new Response(new Blob([bytes as BlobPart]).stream().pipeThrough(stream)).arrayBuffer());

export async function encodeGuide(payload: unknown): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  if ("CompressionStream" in window) return "z" + b64url.enc(await pipe(bytes, new CompressionStream("deflate-raw")));
  return "j" + b64url.enc(bytes);
}

export async function decodeGuide(token: string): Promise<{ guide: RawGuide; sample?: boolean }> {
  let bytes = b64url.dec(token.slice(1));
  if (token[0] === "z") bytes = await pipe(bytes, new DecompressionStream("deflate-raw"));
  return JSON.parse(new TextDecoder().decode(bytes));
}
