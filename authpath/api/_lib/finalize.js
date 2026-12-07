// Deterministic checks after the agent writes a guide, so they don't depend on the model:
// every cited link is fetched (following redirects), moved links are rewritten to their final URL,
// claims whose sources are broken or were never read are downgraded to "inferred", and sources
// older than 12 months are flagged as stale. Used by /api/research and by scripts/verify-seeds.mjs.

import { baseDomain, normUrl } from "./http.js";
import { checkUrl, pool } from "./sources.js";

const URL_KEYS = new Set(["source", "url", "portal_url"]);
const URL_LIST_KEYS = new Set(["sources"]);

/** Visit every URL-valued field in the guide. `fn(url)` returns the replacement (or the same URL). */
function mapUrls(node, fn) {
  if (Array.isArray(node)) return node.forEach((n) => mapUrls(n, fn));
  if (!node || typeof node !== "object") return;
  for (const [k, v] of Object.entries(node)) {
    if (URL_KEYS.has(k) && typeof v === "string" && v) node[k] = fn(v);
    else if (URL_LIST_KEYS.has(k) && Array.isArray(v) && v.every((x) => typeof x === "string")) node[k] = v.map(fn);
    else mapUrls(v, fn);
  }
}

/** Every object that carries a confidence level and its sources. */
function claims(node, out = []) {
  if (Array.isArray(node)) node.forEach((n) => claims(n, out));
  else if (node && typeof node === "object") {
    if ("confidence" in node) out.push(node);
    for (const v of Object.values(node)) if (v && typeof v === "object") claims(v, out);
  }
  return out;
}

const claimUrls = (c) => [...(Array.isArray(c.sources) ? c.sources : []), ...(c.source ? [c.source] : [])].filter(Boolean);

/**
 * @param guide  schema-valid guide (mutated and returned)
 * @param pages  Map normUrl → link check of pages the agent read (empty for seeds: all checked live)
 */
export async function finalize(guide, { pages = new Map(), signal, onProgress = () => {}, today = new Date() } = {}) {
  const cited = new Set();
  mapUrls(guide, (u) => (cited.add(u), u));
  for (const s of guide.sources) cited.add(s.url);
  const list = [...cited];

  onProgress({ id: "links", label: "Verifying links…", status: "running", detail: `0 / ${list.length}` });
  let done = 0;
  const results = new Map();
  await pool(list, 6, async (u) => {
    const known = pages.get(normUrl(u));
    const r = known && known.status ? { url: u, final_url: known.final_url, status: known.status, ok: known.ok, redirected: known.final_url !== u } : await checkUrl(u, signal);
    results.set(u, { ...r, read: Boolean(known?.read) });
    onProgress({ id: "links", label: "Verifying links…", status: "running", detail: `${++done} / ${list.length}` });
  });

  // Rewrite moved links to where they ended up.
  const final = (u) => {
    const r = results.get(u);
    return r?.ok && r.redirected ? r.final_url : u;
  };
  mapUrls(guide, final);

  // A claim is only as good as its sources: none that load (or, for generated guides, none read) → inferred.
  const requireRead = pages.size > 0;
  const okUrl = (u) => {
    const r = [...results.values()].find((x) => x.url === u || x.final_url === u);
    return r && r.ok && (!requireRead || r.read);
  };
  let downgraded = 0;
  for (const c of claims(guide)) {
    if (c.confidence === "inferred") continue;
    if (!claimUrls(c).some(okUrl)) {
      c.confidence = "inferred";
      downgraded++;
    }
  }

  // Canonical source list: everything cited, deduplicated, annotated with its check.
  const officialBase = baseDomain(guide.official_domain || "");
  const byKey = new Map();
  for (const s of guide.sources) byKey.set(normUrl(s.url), { ...s });
  mapUrls(guide, (u) => {
    // The portal link is a destination, not evidence for a claim: it's checked but not listed.
    if (u !== guide.portal_url && !byKey.has(normUrl(u))) {
      const p = pages.get(normUrl(u));
      const title = p?.title || u.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "");
      byKey.set(normUrl(u), { url: u, title, date: p?.date || "", kind: baseDomain(u) === officialBase ? "official" : "community" });
    }
    return u;
  });
  const yearAgo = new Date(today.getTime() - 365 * 864e5);
  const broken = [];
  const stale = [];
  const moved = [];
  guide.sources = [...byKey.values()].map((s) => {
    const r = [...results.values()].find((x) => x.url === s.url || x.final_url === s.url) || {};
    const date = s.date || pages.get(normUrl(s.url))?.date || "";
    const old = date && !Number.isNaN(Date.parse(date)) && new Date(date) < yearAgo;
    if (!r.ok) broken.push(s.url);
    if (old) stale.push(s.url);
    if (r.redirected && r.ok) moved.push({ from: r.url, to: r.final_url });
    return { ...s, date, status: r.status ?? 0, ok: Boolean(r.ok), stale: Boolean(old) };
  });

  guide.checks = {
    links_checked: list.length,
    broken,
    stale,
    moved,
    downgraded_claims: downgraded,
    checked_at: today.toISOString(),
  };
  guide.last_verified = today.toISOString().slice(0, 10);
  onProgress({ id: "links", label: "Verifying links…", status: "done", detail: `${list.length - broken.length} of ${list.length} links load${moved.length ? ` · ${moved.length} moved` : ""}` });
  return guide;
}
