// Turns a guide into two prompts, one per hand-off:
//   1. web setup: the provider's website/console, for a browser agent (Claude Cowork) or done by hand;
//   2. code: the OAuth code in the developer's repo, for a coding agent.
// The console comes first: it produces the client ID and the registered redirect URI the code needs.
import template from "../templates/coding-agent-prompt.md?raw";
import webTemplate from "../templates/web-setup-prompt.md?raw";
import { localhostText } from "./guide";
import type { Guide, Step } from "./types";

export const AGENTS = ["Claude Code", "Cursor", "Codex"] as const;
export type Agent = (typeof AGENTS)[number];
export const STACKS = ["Auto-detect", "Next.js", "Express", "Python FastAPI", "Django"] as const;
export type Stack = (typeof STACKS)[number];

export interface PromptOptions {
  agent: Agent;
  stack: Stack;
  redirectUri: string;
}

const AGENT_NOTE: Record<Agent, string> = {
  "Claude Code": " Plan first, then make the changes in this repo.",
  Cursor: " Work in Agent mode and edit the files in this workspace directly.",
  Codex: " Make the changes in this repo and run the project's checks when done.",
};

/** Values the guide does not know. Shown to the agent as "unknown" so it asks instead of guessing. */
const isUnknown = (v: string) => !v.trim() || /^(unknown|n\/a|contact provider|not stated|none found)\.?$/i.test(v.trim());

/** Fields listed in the "unknown" warning, by their placeholder. */
const LABELS: Record<string, string> = {
  appType: "App type",
  authType: "Auth type",
  authorizeUrl: "Authorize URL",
  tokenUrl: "Token URL",
  clientAuthMethod: "Client auth method",
  refreshUrl: "Refresh URL",
  revokeUrl: "Revoke URL",
  requiredParams: "Required params",
  pkce: "PKCE",
  scopeSeparator: "Scope separator",
  redirectRules: "Redirect URI rules",
  tokenBehavior: "Token behavior",
  refreshNote: "Refresh tokens",
  testCall: "Test API call",
  sdk: "Official SDK",
};

/** Drop a trailing period, so a value can sit before one in the template. */
const stop = (v: string) => v.trim().replace(/\.+$/, "");

export const slug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "provider";
const envPrefix = (name: string) => name.toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^_|_$/g, "") || "PROVIDER";

/** Example callback URL: on localhost, unless the provider doesn't allow localhost redirect URIs. */
export const defaultRedirect = (g: Guide) =>
  g.oauth.localhost_redirect === "no"
    ? `https://your-app.example.com/api/auth/${slug(g.product.name)}/callback`
    : `http://localhost:3000/api/auth/${slug(g.product.name)}/callback`;

/** Does this redirect URI point at the developer's own machine? */
export const isLocalRedirect = (uri: string) => /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/|$)/i.test(uri.trim());

function values(g: Guide, o: PromptOptions): Record<string, string> {
  const oa = g.oauth;
  const reviewScopes = oa.scopes.filter((s) => s.needs_review).map((s) => s.name);
  const tokenParts = [
    !isUnknown(oa.token_expiry) && `Access token lifetime: ${stop(oa.token_expiry)}.`,
    !isUnknown(oa.refresh_tokens) && `Refresh tokens: ${stop(oa.refresh_tokens)}.`,
  ].filter(Boolean);
  const gotchas = [
    ...g.steps.filter((s) => s.where === "code").flatMap((s) => s.gotchas),
    ...g.blockers.map((b) => (b.fix ? `${stop(b.issue)}. Fix: ${b.fix}` : b.issue)),
  ].filter((x, i, a) => x.trim() && a.indexOf(x) === i);
  const dates = g.sources.map((s) => s.accessed).filter((d) => /^\d{4}-\d{2}-\d{2}/.test(d)).sort();
  const P = envPrefix(g.product.name);
  return {
    provider: g.product.name,
    agentNote: AGENT_NOTE[o.agent],
    stack: o.stack === "Auto-detect" ? "auto (detect it from the repo)" : o.stack,
    appType: oa.app_type_name,
    authType: oa.grant_types.join(", "),
    providerPrompt: "",
    providerPromptUrl: "",
    authorizeUrl: oa.auth_url,
    tokenUrl: oa.token_url,
    clientAuthMethod: "",
    refreshUrl: /refresh/i.test(oa.grant_types.join(" ")) ? oa.token_url : "",
    revokeUrl: "",
    requiredParams: "",
    pkce: oa.pkce,
    scopes: oa.scopes.map((s) => s.name).join(", "),
    scopeSeparator: "",
    reviewScopesNote: reviewScopes.length
      ? `these need provider review before public launch: ${reviewScopes.join(", ")}.`
      : "none of these are marked as needing provider review.",
    redirectUri: o.redirectUri.trim(),
    redirectRules: oa.redirect_uri_rules,
    localhost: stop(localhostText(g).long),
    localhostWarning:
      oa.localhost_redirect === "no" && isLocalRedirect(o.redirectUri)
        ? `${g.product.name} does not accept localhost redirect URIs, but the URI above is on localhost. Stop and ask me for a public HTTPS URL.`
        : "",
    tokenBehavior: tokenParts.join(" "),
    envVars: [`${P}_CLIENT_ID`, `${P}_CLIENT_SECRET`, `${P}_REDIRECT_URI`].join(", "),
    refreshNote: stop(oa.refresh_tokens),
    testCall: "",
    // Standard OAuth 2.0 errors (RFC 6749), plus the provider's own when the guide lists them.
    commonErrors: "invalid_grant, invalid_client, access_denied, redirect URI mismatch, expired access token",
    sdk: "",
    gotchas: gotchas.map((x) => `- ${x}`).join("\n"),
    codeSteps: g.steps
      .filter((s) => s.where === "code")
      .map((s, i) => `${i + 1}. ${s.title}${s.detail ? `: ${stop(s.detail)}.` : ""}${s.source ? ` (docs: ${s.source})` : ""}`)
      .join("\n"),
    sources: g.sources.map((s) => s.url).filter(Boolean).join(", "),
    checkedAt: dates.length ? dates[dates.length - 1].slice(0, 10) : "",
  };
}

/** {{#if key}}…{{/if}} is dropped when key is empty; {{key}} becomes its value, or "unknown". */
function render(tpl: string, v: Record<string, string>): string {
  return tpl
    .replace(/{{#if (\w+)}}([\s\S]*?){{\/if}}\n?/g, (_, k: string, body: string) => (v[k]?.trim() ? body : ""))
    .replace(/{{(\w+)}}/g, (_, k: string) => (k in v && (k === "agentNote" || !isUnknown(v[k])) ? v[k] : "unknown"))
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function buildAgentPrompt(g: Guide, o: PromptOptions): { text: string; unknown: string[] } {
  const v = values(g, o);
  const unknown = Object.keys(LABELS)
    .filter((k) => isUnknown(v[k] ?? "") && !(k === "scopeSeparator" && !v.scopes))
    .map((k) => LABELS[k]);
  return { text: render(template, v) + "\n", unknown };
}

// ------------------------------------------------------------ web setup prompt (console / browser agent)

export const WEB_AGENTS = ["Claude Cowork", "ChatGPT agent", "Perplexity Comet", "Gemini in Chrome", "Other browser agent"] as const;
export type WebAgent = (typeof WEB_AGENTS)[number];

export interface WebPromptOptions {
  agent: WebAgent;
  appName: string;
  redirectUri: string;
}

const WEB_NOTE: Record<WebAgent, string> = {
  "Claude Cowork": " Work through the steps in order, and check each page matches before you fill it in.",
  "ChatGPT agent": " Work through the steps in order, and check each page matches before you fill it in.",
  "Perplexity Comet": " Work through the steps in order, and check each page matches before you fill it in.",
  "Gemini in Chrome": " Work through the steps in order, and check each page matches before you fill it in.",
  "Other browser agent": " Work through the steps in order, one page at a time.",
};

const tri = (v: string) => (v === "yes" ? "yes" : v === "no" ? "no" : "unknown");

/** One console step as instructions: the page, what to do, its form fields, and what to watch out for. */
function consoleStep(s: Step, i: number, appName: string): string {
  const out = [`### ${i + 1}. ${s.title}`];
  if (s.console_url) out.push(`Open: ${s.console_url}`);
  if (s.detail) out.push(s.detail.trim());
  if (s.fields.length) {
    out.push("", "| Field | Fill in | Required | Can change later |", "|---|---|---|---|");
    for (const f of s.fields) {
      const isName = /\bname\b/i.test(f.name) && appName.trim();
      const value = isName ? appName.trim() : f.example ? `ask me (e.g. ${f.example})` : "ask me";
      const later = f.changeable_later === "no" ? "**no: confirm with me first**" : tri(f.changeable_later);
      out.push(`| ${f.name}${f.meaning ? ` (${f.meaning})` : ""} | ${value} | ${tri(f.required)} | ${later} |`);
    }
  }
  for (const x of s.gotchas) out.push(`- Watch out: ${x}`);
  return out.join("\n");
}

/** The prompt for the provider's website: console steps to do, review steps to prepare, stop points, and a report. */
export function buildWebPrompt(g: Guide, o: WebPromptOptions): { text: string; steps: number } {
  const consoleSteps = g.steps.filter((s) => s.where === "console");
  const reviewSteps = g.steps.filter((s) => s.where === "review");
  const m = g.marketplace;
  const base = values(g, { agent: "Claude Code", stack: "Auto-detect", redirectUri: o.redirectUri });
  const review = [
    ...reviewSteps.map((s) => `- ${s.title}${s.detail ? `: ${stop(s.detail)}.` : ""}`),
    ...(m.exists && m.requirements.length ? [`- Have ready for ${m.name}: ${m.requirements.join("; ")}`] : []),
  ];
  const v: Record<string, string> = {
    ...base,
    agentNote: WEB_NOTE[o.agent],
    appName: o.appName.trim(),
    consoleUrl: consoleSteps.find((s) => s.console_url)?.console_url || g.product.developer_portal || "",
    consoleSteps: consoleSteps.length
      ? consoleSteps.map((s, i) => consoleStep(s, i, o.appName)).join("\n\n")
      : "The guide has no console steps. Ask me what to do.",
    reviewSteps: review.join("\n"),
    gotchas: g.blockers.map((b) => `- ${b.fix ? `${stop(b.issue)}. Fix: ${b.fix}` : b.issue}`).join("\n"),
  };
  return { text: render(webTemplate, v) + "\n", steps: consoleSteps.length };
}

export function downloadPrompt(g: Guide, text: string, kind: "coding-agent" | "web-setup" = "coding-agent") {
  const blob = new Blob([text], { type: "text/markdown;charset=utf-8" });
  const a = Object.assign(document.createElement("a"), {
    href: URL.createObjectURL(blob),
    download: `${slug(g.product.name)}-${kind}-prompt.md`,
  });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
