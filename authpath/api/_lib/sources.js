// Research sources: Exa (search + page contents), Context7 (API reference fallback), and a direct
// link check that follows redirects so every cited URL is the final one.

import { fetchWithTimeout, requestJson, UpstreamError } from "./http.js";

const EXA = "https://api.exa.ai";
const C7 = "https://context7.com/api/v2";
const UA = "Mozilla/5.0 (compatible; AuthPath/1.0; +https://github.com/)";

const exaHeaders = () => {
  if (!process.env.EXA_API_KEY) throw new UpstreamError("Exa", "EXA_API_KEY is not set");
  return { "x-api-key": process.env.EXA_API_KEY };
};

/** Web search. Each result carries a short text excerpt; read_page fetches the full page. */
export async function exaSearch({ query, numResults = 6, includeDomains, startPublishedDate, chars = 1200, signal }) {
  const body = { query, numResults, type: "auto", contents: { text: { maxCharacters: chars } } };
  if (includeDomains?.length) body.includeDomains = includeDomains;
  if (startPublishedDate) body.startPublishedDate = startPublishedDate;
  const data = await requestJson("Exa", `${EXA}/search`, { headers: exaHeaders(), body, timeoutMs: 25000, signal });
  return (data.results || [])
    .filter((r) => r.url)
    .map((r) => ({ url: r.url, title: r.title || "", date: (r.publishedDate || "").slice(0, 10), text: (r.text || "").trim() }));
}

/** Clean page text for known URLs. livecrawl "fallback" fetches the live page when Exa's copy is missing. */
export async function exaContents(urls, { chars = 12000, signal } = {}) {
  const data = await requestJson("Exa", `${EXA}/contents`, {
    headers: exaHeaders(),
    body: { urls, text: { maxCharacters: chars }, livecrawl: "fallback" },
    timeoutMs: 30000,
    signal,
  });
  return (data.results || []).map((r) => ({ url: r.url, title: r.title || "", date: (r.publishedDate || "").slice(0, 10), text: (r.text || "").trim() }));
}

const c7Headers = () => (process.env.CONTEXT7_API_KEY ? { authorization: `Bearer ${process.env.CONTEXT7_API_KEY}` } : {});

/** Context7: find the library, then pull the doc snippets most relevant to `topic`. */
export async function context7Docs({ library, topic, signal }) {
  const q = new URLSearchParams({ libraryName: library, query: topic });
  const found = await requestJson("Context7", `${C7}/libs/search?${q}`, { method: "GET", headers: c7Headers(), timeoutMs: 15000, signal });
  const lib = (found.results || [])[0];
  if (!lib) return { library: null, text: "" };
  const p = new URLSearchParams({ libraryId: lib.id, query: topic, type: "txt" });
  const res = await fetchWithTimeout(`${C7}/context?${p}`, { headers: c7Headers() }, 20000, signal);
  if (!res.ok) throw new UpstreamError("Context7", `${res.status} ${(await res.text()).slice(0, 200)}`, res.status);
  return { library: { id: lib.id, title: lib.title, updated: (lib.lastUpdateDate || "").slice(0, 10) }, text: (await res.text()).slice(0, 10000) };
}

/**
 * Fetch a URL the way a browser would, following redirects. Returns the final URL and status.
 * A 403/429 from bot protection still proves the page exists, so it counts as reachable.
 */
const LOGIN_WALL = /(^|\.)(accounts\.google\.com|login\.microsoftonline\.com)$|\/(login|signin|sign-in|sign_in|session|sso)(\/|$|\?)/i;

/** Did the page really move? Ignores query-only changes (e.g. ?hl=xx) and redirects to a login page. */
export function movedTo(url, finalUrl) {
  try {
    const a = new URL(url);
    const b = new URL(finalUrl);
    if (LOGIN_WALL.test(b.hostname) || LOGIN_WALL.test(b.pathname)) return null; // a console behind sign-in, not a move
    const key = (x) => x.hostname.replace(/^www\./, "") + x.pathname.replace(/\/+$/, "");
    return key(a) === key(b) ? null : finalUrl;
  } catch {
    return null;
  }
}

export async function checkUrl(url, signal) {
  try {
    const res = await fetchWithTimeout(
      url,
      { redirect: "follow", headers: { "user-agent": UA, accept: "text/html,*/*", "accept-language": "en-US,en;q=0.9" } },
      12000,
      signal,
    );
    res.body?.cancel().catch(() => {});
    const moved = movedTo(url, res.url || url);
    const reachable = res.ok || res.status === 403 || res.status === 429;
    return { url, final_url: moved || url, status: res.status, redirected: Boolean(moved), ok: reachable };
  } catch (err) {
    if (signal?.aborted) throw err;
    return { url, final_url: url, status: 0, redirected: false, ok: false, error: err.message };
  }
}

/** Run `fn` over `items` with at most `limit` in flight. Keeps input order. */
export async function pool(items, limit, fn) {
  const out = new Array(items.length);
  let i = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) {
      const k = i++;
      out[k] = await fn(items[k], k);
    }
  });
  await Promise.all(workers);
  return out;
}
