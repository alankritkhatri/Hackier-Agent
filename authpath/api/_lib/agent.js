// The research agent: Claude with three tools (search_web, read_page, context7_docs) in a manual
// loop, so every tool call can be reported to the browser as a live checklist item.

import Anthropic from "@anthropic-ai/sdk";
import { describe, extractJson, validate } from "./schema.js";
import { checkUrl, context7Docs, exaContents, exaSearch } from "./sources.js";
import { fetchWithTimeout, normUrl } from "./http.js";

export const MODEL = process.env.AUTHPATH_MODEL || "claude-sonnet-5-5";
const BUDGET_MS = Number(process.env.RESEARCH_BUDGET_MS) || 210_000; // leaves room for link checks within Vercel's 300s
const MAX_TOOL_CALLS = 32;

let client;
export function anthropic() {
  // 2 minutes per request, 3 retries on 408/409/429/5xx and connection errors (the SDK backs off).
  client ??= new Anthropic({ timeout: 120_000, maxRetries: 3 });
  return client;
}

// Requests share these, so they are written to be safe on every call: refusals fall back
// server-side to Anthropic's recommended model instead of ending the research.
export const FALLBACK = { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" };

export const SYSTEM = `You research how a developer creates and gets approval for an OAuth app with a given product. It must work for any product, so never assume one product's setup applies to another.

1. Identify: confirm the exact product and official domain. Work out the auth model: OAuth 2.0, API key only, OAuth limited to partner or paid plans, or several app types (e.g. app vs OAuth app, bot vs user token, internal vs public). If there's no self-serve OAuth, say so clearly (auth_model.self_serve = false), keep steps to what a developer can actually do, and stop forcing a guide.
2. Sources, in priority order: official developer docs, then changelog/deprecation/announcement pages, then public app manifests or schemas, then Context7, then community (Stack Overflow, GitHub issues/discussions, the product's forum). If no official doc exists, say so in "unknowns".
3. Freshness: read every URL with read_page before citing it. It follows redirects: cite the final URL it reports. Record each source's date where available; prefer the newest; sources older than 12 months are flagged automatically. Run at least one search limited to the last 12 months for moved portals, renamed features and changed review rules.
4. Extract:
   - prerequisites (plan, business verification, domain, privacy policy/terms URLs, admin rights)
   - ordered steps, each tagged actor "agent" (a script or browser agent could do it) or "human" (needs a person: login, legal acceptance, payment, identity, judgement), with the reason in "why"
   - every form field in the app-creation form: meaning, required, example value, whether it can be changed later
   - redirect URI rules: HTTPS required? localhost/127.0.0.1 allowed? wildcards? exact match?
   - scopes: the minimal set, and which ones trigger extra review
   - limits before approval (test users, rate limits, token expiry, unverified warnings)
   - review/marketplace: whether it's required, what's submitted, the typical wait
   - time: hands-on setup minutes + approval wait, each sourced
   - a glossary of the product's own terms, defined from its own docs
   - common problems and fixes from community sources
   - when docs are silent: a short draft email to the provider asking what's missing
5. Accuracy: every claim has a source URL and a confidence level: "official" (stated on the provider's own docs), "community" (only in community sources) or "inferred" (your reading, not stated). With no source, write "Unknown, contact the provider" and put the question in "unknowns"; never guess. In conflicts, prefer official and newer sources and record the conflict in "conflicts". Before returning, re-check every claim against its sources and remove anything unsupported.

Working method: search, then read the most promising official pages in full. Use parallel tool calls when the calls are independent. Stay within about 20 tool calls. Always pass the matching "purpose" so the developer can follow your progress.

When you are done, reply with ONLY the JSON object below: no prose, no code fences. Use "" for an unknown URL, [] for an empty list. "last_verified" is today's date.

${describe()}`;

const PURPOSES = ["auth_type", "official_docs", "changelog", "manifests", "community"];

export const TOOLS = [
  {
    name: "search_web",
    description:
      "Search the web with Exa. Returns up to 8 results with URL, title, publish date and a short excerpt. Excerpts are not enough to cite: read the page first.",
    eager_input_streaming: true,
    input_schema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Search query, including the product name." },
        purpose: { type: "string", enum: PURPOSES, description: "Which part of the research this serves." },
        include_domains: { type: "array", items: { type: "string" }, description: "Optional: only search these domains, e.g. [\"developers.notion.com\"]." },
        last_12_months: { type: "boolean", description: "Optional: only pages published in the last 12 months." },
      },
      required: ["query", "purpose"],
    },
  },
  {
    name: "read_page",
    description:
      "Fetch one URL live (following redirects) and return its final URL, HTTP status, publish date and main text. Use it on every page you cite.",
    eager_input_streaming: true,
    input_schema: {
      type: "object",
      properties: {
        url: { type: "string", description: "Absolute http(s) URL." },
        purpose: { type: "string", enum: PURPOSES },
      },
      required: ["url", "purpose"],
    },
  },
  {
    name: "context7_docs",
    description:
      "Fallback for API reference details (scopes, endpoints, token formats) when the official pages are thin. Returns doc snippets from Context7, each with its source URL; read that URL before citing it.",
    eager_input_streaming: true,
    input_schema: {
      type: "object",
      properties: {
        library: { type: "string", description: "Product or API name, e.g. \"Notion API\"." },
        topic: { type: "string", description: "What to look up, e.g. \"OAuth scopes\"." },
      },
      required: ["library", "topic"],
    },
  },
];

const LABELS = {
  auth_type: "Checking auth type…",
  official_docs: "Reading official docs…",
  changelog: "Checking changelogs for recent changes…",
  manifests: "Looking for app manifests and schemas…",
  context7: "Querying Context7 for API reference…",
  community: "Scanning forums for issues…",
};

/** Validate model-written tool input ourselves: with eager input streaming the API does not. */
function checkInput(name, input) {
  const bad = (m) => ({ error: m });
  if (!input || typeof input !== "object") return bad("input must be an object");
  if (name === "search_web") {
    if (typeof input.query !== "string" || !input.query.trim()) return bad("query is required");
    if (!PURPOSES.includes(input.purpose)) return bad(`purpose must be one of ${PURPOSES.join(", ")}`);
    if (input.include_domains && !(Array.isArray(input.include_domains) && input.include_domains.every((d) => typeof d === "string")))
      return bad("include_domains must be a list of strings");
  } else if (name === "read_page") {
    try {
      if (!/^https?:$/.test(new URL(input.url).protocol)) return bad("url must be http(s)");
    } catch {
      return bad("url must be an absolute URL");
    }
    if (!PURPOSES.includes(input.purpose)) return bad(`purpose must be one of ${PURPOSES.join(", ")}`);
  } else if (name === "context7_docs") {
    if (typeof input.library !== "string" || typeof input.topic !== "string") return bad("library and topic are required");
  } else return bad(`unknown tool ${name}`);
  return null;
}

function stripHtml(html) {
  return html
    .replace(/<(script|style|noscript|svg|nav|footer|header)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim();
}

/** Everything one research run knows: pages read (with their link check) and progress counters. */
export class Run {
  constructor(emit, signal) {
    this.emit = emit;
    this.signal = signal;
    this.pages = new Map(); // normUrl → { url, final_url, title, date, status, ok, read }
    this.counts = {};
    this.toolCalls = 0;
  }
  progress(id, status, detail) {
    this.emit("progress", { id, label: LABELS[id] || id, status, detail });
  }
  tick(id, kind) {
    const c = (this.counts[id] ??= { searches: 0, pages: 0, snippets: 0 });
    c[kind]++;
    const parts = [];
    if (c.searches) parts.push(`${c.searches} search${c.searches > 1 ? "es" : ""}`);
    if (c.pages) parts.push(`${c.pages} page${c.pages > 1 ? "s" : ""} read`);
    if (c.snippets) parts.push(`${c.snippets} lookup${c.snippets > 1 ? "s" : ""}`);
    this.progress(id, "running", parts.join(" · "));
  }

  async run(name, input) {
    const err = checkInput(name, input);
    if (err) return { content: `Invalid input: ${err.error}`, is_error: true };
    this.toolCalls++;
    try {
      if (name === "search_web") return await this.search(input);
      if (name === "read_page") return await this.read(input);
      return await this.context7(input);
    } catch (e) {
      if (this.signal.aborted) throw e;
      return { content: `Tool failed: ${e.message}. Try another source.`, is_error: true };
    }
  }

  async search({ query, purpose, include_domains, last_12_months }) {
    this.tick(purpose, "searches");
    const since = last_12_months ? new Date(Date.now() - 365 * 864e5).toISOString().slice(0, 10) : undefined;
    const results = await exaSearch({ query, numResults: 8, includeDomains: include_domains, startPublishedDate: since, signal: this.signal });
    if (!results.length) return { content: "No results." };
    return {
      content: results
        .map((r, i) => `[${i + 1}] ${r.title || "(untitled)"}\nURL: ${r.url}\nPublished: ${r.date || "unknown"}\n${r.text.slice(0, 900)}`)
        .join("\n\n"),
    };
  }

  async read({ url, purpose }) {
    this.tick(purpose, "pages");
    const check = await checkUrl(url, this.signal);
    const entry = { url, final_url: check.final_url, status: check.status, ok: check.ok, title: "", date: "", read: false };
    this.pages.set(normUrl(url), entry);
    if (check.final_url !== url) this.pages.set(normUrl(check.final_url), entry);
    if (!check.ok) {
      return { content: `Could not load ${url} (${check.status || check.error}). Do not cite it; find another source.`, is_error: true };
    }
    let page = null;
    try {
      [page] = await exaContents([check.final_url], { signal: this.signal });
    } catch (e) {
      if (this.signal.aborted) throw e;
    }
    let text = page?.text || "";
    if (!text) {
      // Exa had nothing: fall back to the raw page.
      const res = await fetchWithTimeout(check.final_url, { headers: { "user-agent": "Mozilla/5.0 (compatible; AuthPath/1.0)" } }, 15000, this.signal);
      text = stripHtml(await res.text()).slice(0, 12000);
    }
    // Some sites answer missing pages with HTTP 200 ("soft 404"): catch the obvious ones.
    if (text.length < 1500 && /\b(404|page not found|not be found|doesn.t exist|does not exist)\b/i.test(`${page?.title || ""} ${text.slice(0, 600)}`)) {
      Object.assign(entry, { ok: false, status: 404 });
      return { content: `${check.final_url} looks like a "page not found" page. Do not cite it; find another source.`, is_error: true };
    }
    if (text.length < 200) text = ""; // a JavaScript shell ("Loading…") or an error stub: nothing to cite
    Object.assign(entry, { title: page?.title || "", date: page?.date || "", read: Boolean(text) });
    if (!text) return { content: `${check.final_url} loaded but has no readable text (probably rendered in the browser). Do not cite it.`, is_error: true };
    const moved = check.redirected ? `\nRequested: ${url} (redirected; cite the final URL)` : "";
    return {
      content: `Final URL: ${check.final_url}${moved}\nHTTP status: ${check.status}\nPublished: ${entry.date || "unknown"}\nTitle: ${entry.title}\n\n${text}`,
    };
  }

  async context7({ library, topic }) {
    this.tick("context7", "snippets");
    const { library: lib, text } = await context7Docs({ library, topic, signal: this.signal });
    if (!lib || !text) return { content: `Context7 has nothing for "${library}".` };
    return { content: `Context7 library ${lib.id} (${lib.title}, updated ${lib.updated || "unknown"}).\n\n${text}` };
  }
}

const textOf = (msg) => msg.content.filter((b) => b.type === "text").map((b) => b.text).join("\n");

/**
 * Run the research loop for a confirmed product. Returns the parsed, schema-valid guide
 * (not yet link-checked: see finalize.js). Throws a friendly Error on failure.
 */
export async function research(product, run, { client: api = anthropic() } = {}) {
  const started = Date.now();
  const today = new Date().toISOString().slice(0, 10);
  const messages = [
    {
      role: "user",
      content: `Today is ${today}. Research the developer-side OAuth app setup and approval for this product, confirmed by the developer:\n${JSON.stringify(product, null, 2)}`,
    },
  ];
  run.progress("auth_type", "running");

  let writing = false;
  const send = () => {
    const stream = api.beta.messages.stream(
      {
        model: MODEL,
        max_tokens: 64000,
        system: [{ type: "text", text: SYSTEM }],
        tools: TOOLS,
        messages,
        cache_control: { type: "ephemeral" }, // each turn re-sends the history: cache it
        output_config: { effort: "high" },
        ...FALLBACK,
      },
      { signal: run.signal },
    );
    // The final turn streams the JSON: show "Writing the guide" as soon as it starts.
    let head = "";
    stream.on("text", (delta) => {
      if (writing) return;
      head += delta;
      if (/^\s*(```|\{)/.test(head)) {
        writing = true;
        for (const id of [...PURPOSES, "context7"]) if (run.counts[id] || id === "auth_type") run.progress(id, "done");
        run.emit("progress", { id: "write", label: "Writing the guide…", status: "running" });
      }
    });
    return stream.finalMessage();
  };

  let reply = null;
  let parseRetries = 0;
  for (let turn = 0; turn < 24; turn++) {
    let msg;
    try {
      msg = await send();
      parseRetries = 0;
    } catch (err) {
      // A tool input the SDK could not parse, or a dropped stream: re-issue the turn (twice at most).
      if (err instanceof Anthropic.APIError || run.signal.aborted || parseRetries++ >= 2) throw err;
      continue;
    }
    if (msg.stop_reason === "refusal") throw new Error("Claude declined to research this product.");
    const uses = msg.content.filter((b) => b.type === "tool_use");
    if (!uses.length) {
      if (msg.stop_reason === "max_tokens") throw new Error("The guide was too long to finish. Please try again.");
      messages.push({ role: "assistant", content: msg.content });
      reply = textOf(msg);
      break;
    }
    if (msg.stop_reason === "max_tokens") throw new Error("A tool call was cut off. Please try again.");
    messages.push({ role: "assistant", content: msg.content });

    const outOfTime = Date.now() - started > BUDGET_MS || run.toolCalls >= MAX_TOOL_CALLS;
    const results = await Promise.all(
      uses.map(async (u) => {
        if (outOfTime) {
          return { type: "tool_result", tool_use_id: u.id, is_error: true, content: "Research budget used up. Do not call more tools." };
        }
        const r = await run.run(u.name, u.input);
        return { type: "tool_result", tool_use_id: u.id, content: r.content, ...(r.is_error ? { is_error: true } : {}) };
      }),
    );
    const content = [...results];
    if (outOfTime) content.push({ type: "text", text: "Time is up. Return the final JSON now from what you have read, marking gaps as unknown." });
    messages.push({ role: "user", content });
  }
  if (reply === null) throw new Error("The research did not finish in time. Please try again.");

  for (const id of [...PURPOSES, "context7"]) if (run.counts[id] || id === "auth_type") run.progress(id, "done");
  run.emit("progress", { id: "write", label: "Writing the guide…", status: "done" });
  run.emit("progress", { id: "validate", label: "Checking the guide against the schema…", status: "running" });

  // Validate; on failure, show Claude the exact problems and ask once for a corrected object.
  let guide;
  let problems;
  try {
    guide = extractJson(reply);
    problems = validate(guide);
  } catch (e) {
    problems = [`invalid JSON: ${e.message}`];
  }
  if (problems.length) {
    run.emit("progress", { id: "validate", label: "Checking the guide against the schema…", status: "running", detail: `repairing ${problems.length} problem(s)` });
    messages.push({
      role: "user",
      content: `Your JSON does not match the schema:\n- ${problems.slice(0, 30).join("\n- ")}\n\nReturn the complete corrected JSON object only. Do not call tools.`,
    });
    const msg = await send();
    try {
      guide = extractJson(textOf(msg));
      problems = validate(guide);
    } catch (e) {
      problems = [`invalid JSON: ${e.message}`];
    }
    if (problems.length) {
      run.emit("progress", { id: "validate", label: "Checking the guide against the schema…", status: "error", detail: problems[0] });
      const err = new Error(`The guide failed validation after one repair (${problems.length} problem${problems.length > 1 ? "s" : ""}, first: ${problems[0]}). Please try again.`);
      err.problems = problems;
      throw err;
    }
  }
  run.emit("progress", { id: "validate", label: "Checking the guide against the schema…", status: "done" });
  return { guide, duration_ms: Date.now() - started };
}
