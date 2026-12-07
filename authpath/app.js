// AuthPath front end: vanilla JS, no build step.
// Views: search → confirm → research (live checklist over SSE) → guide.
// Routes: #/ · #/guide/<seed> · #/local/<id> (a guide generated in this browser) · #g=<data> (shared link)

const $ = (sel, el = document) => el.querySelector(sel);
const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
const viewEl = $("#view");

// ---------------------------------------------------------------- helpers

const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const safeUrl = (u) => (typeof u === "string" && /^https?:\/\/[^\s"'<>]+$/i.test(u) ? u : "");
const arr = (x) => (Array.isArray(x) ? x : []);
const hostOf = (u) => {
  try {
    return new URL(u).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
};
const shortUrl = (u) => {
  try {
    const x = new URL(u);
    const path = x.pathname.replace(/\/$/, "");
    return x.hostname.replace(/^www\./, "") + (path.length > 28 ? "/…" + path.slice(-24) : path);
  } catch {
    return u;
  }
};
const fmtDate = (d) => {
  if (!d || Number.isNaN(Date.parse(d))) return d || "";
  return new Date(d.length === 10 ? d + "T00:00:00" : d).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
};

const ICON = {
  search: '<svg class="icon" viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>',
  arrow: '<svg class="icon" viewBox="0 0 24 24"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
  back: '<svg class="icon" viewBox="0 0 24 24"><path d="M19 12H5M11 18l-6-6 6-6"/></svg>',
  check: '<svg class="icon" viewBox="0 0 24 24"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>',
  x: '<svg class="icon" viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg>',
  chev: '<svg class="icon chev" viewBox="0 0 24 24"><path d="m6 9 6 6 6-6"/></svg>',
  link: '<svg class="icon" viewBox="0 0 24 24"><path d="M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1 1"/><path d="M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1-1"/></svg>',
  copy: '<svg class="icon" viewBox="0 0 24 24"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h9"/></svg>',
  warn: '<svg class="icon" viewBox="0 0 24 24"><path d="M12 3 2 20h20L12 3Z"/><path d="M12 10v4M12 17.5v.01"/></svg>',
  info: '<svg class="icon" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.01"/></svg>',
  shield: '<svg class="icon" viewBox="0 0 24 24"><path d="M12 3 5 6v6c0 4.4 3 7.6 7 9 4-1.4 7-4.6 7-9V6l-7-3Z"/><path d="m9 12 2 2 4-4"/></svg>',
  user: '<svg class="icon" viewBox="0 0 24 24"><circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/></svg>',
  bot: '<svg class="icon" viewBox="0 0 24 24"><rect x="4" y="8" width="16" height="12" rx="3"/><path d="M12 4v4M9 14h.01M15 14h.01"/></svg>',
  clock: '<svg class="icon" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
  list: '<svg class="icon" viewBox="0 0 24 24"><path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01"/></svg>',
  globe: '<svg class="icon" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/></svg>',
};

function favicon(domain, cls = "") {
  const host = String(domain || "").replace(/^https?:\/\//, "").replace(/\/.*$/, "");
  const letter = esc((host || "?").charAt(0).toUpperCase());
  if (!/^[\w.-]+\.[a-z]{2,}$/i.test(host)) return `<span class="fav ${cls}">${letter}</span>`;
  return `<span class="fav ${cls}" data-letter="${letter}"><img src="https://www.google.com/s2/favicons?domain=${encodeURIComponent(host)}&sz=128" alt="" loading="lazy" /></span>`;
}
// Missing favicons fall back to the first letter.
document.addEventListener(
  "error",
  (e) => {
    const img = e.target;
    if (img instanceof HTMLImageElement && img.parentElement?.classList.contains("fav")) {
      img.parentElement.textContent = img.parentElement.dataset.letter || "?";
      img.parentElement.style.background = "var(--surface-3)";
    }
  },
  true,
);

function toast(msg) {
  const t = $("#toast");
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(toast.t);
  toast.t = setTimeout(() => t.classList.remove("show"), 2200);
}

async function copy(text, done = "Copied") {
  try {
    await navigator.clipboard.writeText(text);
    toast(done);
  } catch {
    prompt("Copy this:", text);
  }
}

function render(html, focus = true) {
  viewEl.innerHTML = `<div class="view">${html}</div>`;
  if (focus) window.scrollTo({ top: 0 });
}

// ---------------------------------------------------------------- theme & health

$("#theme-toggle").addEventListener("click", () => {
  const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  document.documentElement.dataset.theme = next;
  localStorage.setItem("authpath:theme", next);
});

const health = fetch("/api/health")
  .then((r) => (r.ok ? r.json() : { live: false }))
  .catch(() => ({ live: false }));
health.then((h) => {
  if (h.live) return;
  const pill = $("#status-pill");
  pill.textContent = "Demo: hand-checked guides only";
  pill.title = h.missing ? `${h.missing} not configured on the server` : "The API is unreachable";
  pill.hidden = false;
});

// ---------------------------------------------------------------- seeds & local guides

const seeds = fetch("/guides/index.json")
  .then((r) => (r.ok ? r.json() : []))
  .catch(() => []);

/** A seed matches when the candidate's name contains the seed's keyword (e.g. "gmail"). */
async function seedFor(product) {
  const name = String(product?.name || "").toLowerCase();
  return (await seeds).find((s) => s.match.some((m) => name.includes(m)));
}

const LOCAL_KEY = "authpath:guides";
const localGuides = () => {
  try {
    return JSON.parse(localStorage.getItem(LOCAL_KEY)) || [];
  } catch {
    return [];
  }
};
function saveLocal(guide) {
  const id = Math.random().toString(36).slice(2, 10);
  let list = [{ id, name: guide.product, domain: guide.official_domain, at: new Date().toISOString(), guide }, ...localGuides()].slice(0, 6);
  while (list.length) {
    try {
      localStorage.setItem(LOCAL_KEY, JSON.stringify(list));
      break;
    } catch {
      list = list.slice(0, -1); // storage full: drop the oldest
    }
  }
  return id;
}

// ---------------------------------------------------------------- share links (guide in the URL hash)

const b64url = (bytes) => {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};
const fromB64url = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

async function encodeGuide(guide) {
  const stream = new Blob([JSON.stringify(guide)]).stream().pipeThrough(new CompressionStream("deflate-raw"));
  return b64url(new Uint8Array(await new Response(stream).arrayBuffer()));
}
async function decodeGuide(data) {
  const stream = new Blob([fromB64url(data)]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return JSON.parse(await new Response(stream).text());
}

// ---------------------------------------------------------------- router

async function route() {
  const h = location.hash;
  try {
    if (h.startsWith("#g=")) {
      const guide = await decodeGuide(h.slice(3));
      if (!guide || typeof guide.product !== "string") throw new Error("not a guide");
      return renderGuide(guide, { kind: "shared" });
    }
    const seed = h.match(/^#\/guide\/([a-z0-9-]+)$/);
    if (seed) {
      const r = await fetch(`/guides/${seed[1]}.json`);
      if (!r.ok) throw new Error(`No hand-checked guide called “${seed[1]}”.`);
      return renderGuide(await r.json(), { kind: "seed", slug: seed[1] });
    }
    const local = h.match(/^#\/local\/([a-z0-9]+)$/);
    if (local) {
      const entry = localGuides().find((g) => g.id === local[1]);
      if (!entry) throw new Error("That guide was generated in another browser or has been cleared. Ask for its share link.");
      return renderGuide(entry.guide, { kind: "local" });
    }
  } catch (err) {
    return renderError("Can't open this guide", err.message === "not a guide" ? "The link is damaged or incomplete. Ask for it to be copied again." : err.message);
  }
  renderSearch();
}
window.addEventListener("hashchange", route);
route();

// ---------------------------------------------------------------- 1. search

async function renderSearch(prefill = "") {
  const recent = localGuides();
  render(`
    <section class="hero wrap">
      <div class="eyebrow"><b>New</b> Live research with Exa, Context7 and Claude</div>
      <h1>Get your OAuth app <em>created and approved</em> with any product</h1>
      <p class="lede">The exact developer-console steps, form fields, redirect rules, scopes and review process, with every claim linked to its source.</p>
      <form class="search" id="search" role="search" autocomplete="off">
        ${ICON.search}
        <label class="sr-only" for="q" hidden>Product</label>
        <input id="q" name="q" placeholder="Which product do you want to integrate?" value="${esc(prefill)}" maxlength="200" aria-label="Which product do you want to integrate?" />
        <kbd>/</kbd>
        <button class="btn btn--primary" type="submit"><span>Find it</span>${ICON.arrow}</button>
      </form>
      <p class="form-error" id="search-error" role="alert"></p>
      <div class="seeds" id="seeds"><span>Hand-checked:</span></div>
      ${
        recent.length
          ? `<div class="recent"><h2>Generated in this browser</h2><ul>${recent
              .map((g) => `<li><a href="#/local/${esc(g.id)}">${favicon(g.domain)}<span>${esc(g.name)}</span><time>${esc(fmtDate(g.at))}</time></a></li>`)
              .join("")}</ul></div>`
          : ""
      }
      <div class="features">
        <div class="feature">${ICON.list}<h3>Every field, every step</h3><p>Each step says whether an agent or a human must do it, and lists the form's fields with examples.</p></div>
        <div class="feature">${ICON.link}<h3>Sourced or flagged</h3><p>Claims carry a source and a confidence level. Gaps say “Unknown, contact the provider”.</p></div>
        <div class="feature">${ICON.clock}<h3>Checked for freshness</h3><p>Links are fetched live, redirects followed, and sources older than 12 months flagged.</p></div>
      </div>
    </section>`);

  const seedList = await seeds;
  $("#seeds").insertAdjacentHTML(
    "beforeend",
    seedList.map((s) => `<a class="chip" href="#/guide/${esc(s.slug)}">${favicon(s.domain)}${esc(s.product)}</a>`).join(""),
  );
  const input = $("#q");
  input.focus();
  $("#search").addEventListener("submit", (e) => {
    e.preventDefault();
    const q = input.value.trim();
    if (q.length < 2) return ($("#search-error").textContent = "Type a product name, e.g. Notion or Slack.");
    identify(q);
  });
}

document.addEventListener("keydown", (e) => {
  if (e.key === "/" && !/input|textarea/i.test(document.activeElement?.tagName)) {
    const q = $("#q");
    if (q) {
      e.preventDefault();
      q.focus();
    }
  }
});

async function identify(query) {
  const btn = $("#search button");
  const err = $("#search-error");
  btn.disabled = true;
  btn.innerHTML = '<span class="spinner"></span><span>Looking up</span>';
  err.textContent = "";
  try {
    const res = await fetch("/api/identify", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ query }) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `The server answered ${res.status}.`);
    renderConfirm(query, data);
  } catch (e) {
    const seed = await seedFor({ name: query });
    err.innerHTML = esc(e.message) + (seed ? ` <a href="#/guide/${esc(seed.slug)}">Open the hand-checked ${esc(seed.product)} guide</a>.` : "");
    btn.disabled = false;
    btn.innerHTML = `<span>Find it</span>${ICON.arrow}`;
  }
}

// ---------------------------------------------------------------- 2. confirm

async function renderConfirm(query, data) {
  const back = () => renderSearch(query);
  if (data.status === "not_found" || !arr(data.candidates).length) {
    render(`<div class="narrow empty">
      <div class="empty__icon">${ICON.search}</div>
      <h1>Couldn't find “${esc(query)}”</h1>
      <p>Try the product's exact name or its website, e.g. <code>linear.app</code>.</p>
      <div class="actions"><button class="btn btn--primary" id="back">${ICON.back}Search again</button></div></div>`);
    return $("#back").addEventListener("click", back);
  }

  const cands = data.candidates;
  const one = data.status === "found" || cands.length === 1;
  const card = (c, i) => `
    <article class="card candidate ${one ? "" : "candidate--pick"}" data-i="${i}">
      ${favicon(c.official_domain, "fav--lg")}
      <div>
        <h2>${esc(c.name)}</h2>
        <p>${esc(c.description)}</p>
        <dl class="kv">
          <dt>Official domain</dt><dd><a href="https://${esc(c.official_domain)}" target="_blank" rel="noopener">${esc(c.official_domain)}</a></dd>
          <dt>Developer portal</dt><dd>${safeUrl(c.portal_url) ? `<a href="${esc(c.portal_url)}" target="_blank" rel="noopener">${esc(shortUrl(c.portal_url))}</a>` : '<span class="muted">Not found yet: the research will look for it</span>'}</dd>
        </dl>
        ${one ? "" : `<div class="actions"><button class="btn btn--primary btn--sm" data-pick="${i}">This one</button></div>`}
      </div>
    </article>`;

  const seed = one ? await seedFor(cands[0]) : null;
  render(`<div class="narrow">
    <div class="page-head">
      <h1>${one ? "Is this the product?" : "Which one did you mean?"}</h1>
      <p>${one ? "Confirm it so the research targets the right developer docs." : `“${esc(query)}” matches more than one product.`}</p>
    </div>
    ${cands.map(card).join("")}
    ${
      seed
        ? `<div class="notice notice--green">${ICON.shield}<div><p><strong>A hand-checked ${esc(seed.product)} guide exists.</strong> It opens instantly; live research takes 1–3 minutes.</p>
           <div class="actions"><a class="btn btn--sm" href="#/guide/${esc(seed.slug)}">Open the hand-checked guide</a></div></div></div>`
        : ""
    }
    <div class="actions">
      ${one ? `<button class="btn btn--primary" data-pick="0">${ICON.check}Yes, that's it</button>` : ""}
      <button class="btn btn--ghost" id="not-it">${one ? "No, I meant…" : "None of these"}</button>
    </div></div>`);

  $$("[data-pick]").forEach((b) => b.addEventListener("click", (e) => (e.stopPropagation(), startResearch(cands[Number(b.dataset.pick)]))));
  if (!one) $$(".candidate--pick").forEach((c) => c.addEventListener("click", () => startResearch(cands[Number(c.dataset.i)])));
  $("#not-it").addEventListener("click", () => {
    renderSearch(query);
    setTimeout(() => {
      $("#q")?.select();
      $("#search-error").textContent = "Add a detail to narrow it down, e.g. “Mercury bank” or the product's website.";
    });
  });
}

// ---------------------------------------------------------------- 3. research (SSE)

let activeResearch = null;

async function startResearch(product) {
  activeResearch?.abort();
  const ctrl = new AbortController();
  activeResearch = ctrl;
  const started = Date.now();
  render(`<div class="narrow">
    <div class="research-head">
      ${favicon(product.official_domain, "fav--lg")}
      <div><h1>Researching ${esc(product.name)}</h1><p>Reading official docs first. This usually takes 1–3 minutes.</p></div>
      <button class="btn btn--ghost btn--sm" id="cancel">Cancel</button>
    </div>
    <div class="card"><ul class="checklist" id="checklist" aria-live="polite">
      <li class="check" data-id="start"><span class="spinner"></span><span class="check__label">Starting research…</span><span class="check__detail"></span></li>
    </ul></div>
    <div class="research-foot"><span id="elapsed">0s</span><span>Sources are fetched live, not from memory</span></div>
    <div class="skeleton" aria-hidden="true"><i style="width:72%"></i><i style="width:90%"></i><i style="width:56%"></i></div>
  </div>`);

  const timer = setInterval(() => {
    const el = $("#elapsed");
    if (!el) return clearInterval(timer);
    const s = Math.round((Date.now() - started) / 1000);
    el.textContent = s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`;
  }, 1000);
  $("#cancel").addEventListener("click", () => {
    ctrl.abort();
    clearInterval(timer);
    renderSearch(product.name);
  });

  const upsert = ({ id, label, status, detail }) => {
    const list = $("#checklist");
    if (!list) return;
    list.querySelector('[data-id="start"]')?.remove();
    let li = list.querySelector(`[data-id="${CSS.escape(id)}"]`);
    if (!li) {
      li = document.createElement("li");
      li.className = "check";
      li.dataset.id = id;
      li.innerHTML = '<span class="check__icon"></span><span class="check__label"></span><span class="check__detail"></span>';
      list.append(li);
    }
    li.className = `check check--${status}`;
    li.querySelector(".check__icon").outerHTML =
      status === "running" ? '<span class="check__icon spinner"></span>' : `<span class="check__icon tick ${status === "error" ? "tick--error" : ""}">${status === "error" ? ICON.x : ICON.check}</span>`;
    li.querySelector(".check__label").textContent = label || id;
    if (detail !== undefined && detail !== null) li.querySelector(".check__detail").textContent = detail;
  };

  const fail = (message) => {
    clearInterval(timer);
    if (activeResearch === ctrl) renderError("Research stopped", message, () => startResearch(product));
  };

  try {
    const res = await fetch("/api/research", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ product }),
      signal: ctrl.signal,
    });
    if (!res.ok || !res.body) {
      const data = await res.json().catch(() => ({}));
      return fail(data.error || `The server answered ${res.status}.`);
    }
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    let buf = "";
    let finished = false;
    while (!finished) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += value;
      let cut;
      while ((cut = buf.indexOf("\n\n")) >= 0) {
        const raw = buf.slice(0, cut);
        buf = buf.slice(cut + 2);
        const event = raw.match(/^event: (.*)$/m)?.[1];
        const data = raw.match(/^data: (.*)$/m)?.[1];
        if (!event || !data) continue;
        const payload = JSON.parse(data);
        if (event === "progress") upsert(payload);
        else if (event === "error") return fail(payload.message);
        else if (event === "result") {
          finished = true;
          clearInterval(timer);
          const id = saveLocal(payload.guide);
          location.hash = `#/local/${id}`;
        }
      }
    }
    if (!finished) fail("The connection closed before the guide was ready. The server may have hit its time limit.");
  } catch (err) {
    if (ctrl.signal.aborted) return;
    fail(err.message === "Failed to fetch" ? "Lost the connection to the server." : err.message);
  }
}

function renderError(title, message, retry) {
  render(`<div class="narrow empty">
    <div class="empty__icon">${ICON.warn}</div>
    <h1>${esc(title)}</h1>
    <p>${esc(message)}</p>
    <div class="actions">
      ${retry ? `<button class="btn btn--primary" id="retry">Try again</button>` : ""}
      <a class="btn" href="#/">Back to search</a>
    </div></div>`);
  if (retry) $("#retry").addEventListener("click", retry);
}

// ---------------------------------------------------------------- 4. guide

const AUTH = {
  oauth2: ["OAuth 2.0", "accent"],
  oauth2_partner_only: ["OAuth: partners only", "amber"],
  oauth2_paid_plan_only: ["OAuth: paid plans only", "amber"],
  api_key_only: ["API key only", "amber"],
  multiple_app_types: ["Several app types", "accent"],
  none: ["No public auth", "red"],
};
const DIFFICULTY = [
  ["Trivial", "var(--green)"],
  ["Easy", "var(--green)"],
  ["Moderate", "var(--amber)"],
  ["Hard", "var(--amber)"],
  ["Very hard", "var(--red)"],
];
const TRI = { yes: '<span class="yes">Yes</span>', no: '<span class="no">No</span>', unknown: '<span class="unknown">Unknown</span>', optional: '<span class="no">Optional</span>' };
const tri = (v) => TRI[v] || TRI.unknown;

function renderGuide(g, { kind, slug } = {}) {
  const checks = g.checks || {};
  const broken = new Set(arr(checks.broken));
  const stale = new Set(arr(checks.stale));
  const srcInfo = new Map(arr(g.sources).map((s) => [s.url, s]));

  const cite = (url, conf) => {
    const u = safeUrl(url);
    if (!u) return "";
    const s = srcInfo.get(url);
    const title = [s?.title, s?.date && `published ${s.date}`, stale.has(url) && "older than 12 months", broken.has(url) && "link no longer loads", conf && `confidence: ${conf}`]
      .filter(Boolean)
      .join(" · ");
    return `<a class="src src--${esc(conf || "inferred")} ${broken.has(url) ? "src--broken" : ""}" href="${esc(u)}" target="_blank" rel="noopener" title="${esc(title)}"><span>${esc(shortUrl(u))}</span></a>`;
  };
  const cites = (urls, conf) => {
    const list = arr(urls).filter(safeUrl);
    const label = conf ? `<span class="conf conf--${esc(conf)}">${esc(conf)}</span>` : "";
    return list.length || label ? `<div class="cites">${label}${list.map((u) => cite(u, conf)).join("")}</div>` : "";
  };

  const auth = g.auth_model || {};
  const [authLabel, authTone] = AUTH[auth.kind] || ["Auth model unknown", "amber"];
  const diff = Math.max(0, Math.min(4, Number(g.difficulty?.score) || 0));
  const [diffLabel, diffColor] = DIFFICULTY[diff];
  const lh = g.localhost?.allowed;
  const lhBadge = lh === "yes" ? '<span class="badge badge--green">localhost allowed</span>' : lh === "no" ? '<span class="badge badge--red">no localhost</span>' : '<span class="badge">localhost: unknown</span>';
  const meta = g.meta || {};
  const handChecked = kind === "seed" || meta.hand_checked;

  // ---- banners
  const banners = [];
  if (auth.self_serve === false)
    banners.push(`<div class="notice notice--red">${ICON.warn}<p><strong>No self-serve OAuth.</strong> ${esc(auth.summary)}</p></div>`);
  if (handChecked)
    banners.push(`<div class="notice notice--green">${ICON.shield}<p><strong>Hand-checked guide.</strong> A person checked these steps against the provider's docs on ${esc(fmtDate(g.last_verified))}. Links re-checked ${esc(fmtDate(checks.checked_at))}.</p></div>`);
  else
    banners.push(`<div class="notice notice--blue">${ICON.info}<p><strong>Generated from live sources</strong> on ${esc(fmtDate(g.last_verified))}${meta.model ? ` by ${esc(meta.model)}` : ""}. Every claim links to its source; check anything critical before you submit.</p></div>`);
  if (broken.size) banners.push(`<div class="notice notice--red">${ICON.warn}<p><strong>${broken.size} cited link${broken.size > 1 ? "s" : ""} no longer load${broken.size > 1 ? "" : "s"}.</strong> Claims that relied only on them are marked inferred. They're struck through below.</p></div>`);
  if (stale.size) banners.push(`<div class="notice notice--amber">${ICON.clock}<p><strong>${stale.size} source${stale.size > 1 ? "s are" : " is"} older than 12 months.</strong> The provider may have changed things since; hover a source chip to see its date.</p></div>`);
  if (arr(g.conflicts).length) banners.push(`<div class="notice notice--amber">${ICON.warn}<p><strong>Sources disagree on ${g.conflicts.length} point${g.conflicts.length > 1 ? "s" : ""}.</strong> <a href="#conflicts" data-jump>See the conflicts</a>.</p></div>`);

  // ---- sections
  const sections = [];
  const section = (id, title, count, body, sub = "") =>
    sections.push({ id, title, count, html: `<section class="section" id="${id}"><h2>${esc(title)}${count != null ? `<span class="count">${count}</span>` : ""}</h2>${sub ? `<p class="sub">${sub}</p>` : ""}${body}</section>` });

  section(
    "auth",
    "How auth works here",
    null,
    `<div class="card prose"><p>${esc(auth.summary)}</p>
      ${arr(auth.app_types).length ? `<div class="app-types">${auth.app_types.map((t) => `<div class="app-type ${g.app_type_recommended && t.name === g.app_type_recommended ? "rec" : ""}"><b>${esc(t.name)}${g.app_type_recommended && t.name === g.app_type_recommended ? ' <span class="badge badge--accent">Recommended</span>' : ""}</b><span>${esc(t.when_to_use)}</span></div>`).join("")}</div>` : ""}
      ${cites(auth.sources, auth.confidence)}</div>`,
  );

  if (arr(g.prerequisites).length)
    section(
      "prerequisites",
      "Prerequisites",
      g.prerequisites.length,
      `<ul class="list">${g.prerequisites.map((p) => `<li class="item item--check"><span class="box"></span><div><h3>${esc(p.item)}</h3>${p.detail ? `<p>${esc(p.detail)}</p>` : ""}${cites(p.sources, p.confidence)}</div></li>`).join("")}</ul>`,
      "Have these ready before you open the developer console.",
    );

  section(
    "steps",
    "Steps",
    arr(g.steps).length,
    arr(g.steps).length
      ? `<div class="legend"><span><span class="badge badge--blue">${ICON.bot}Agent</span> a script or browser agent can do it</span><span><span class="badge badge--amber">${ICON.user}Human</span> needs a person</span></div>
         <ol class="timeline">${g.steps
           .map(
             (s, i) => `<li class="step step--${s.actor === "agent" ? "agent" : "human"}">
          <span class="step__num">${i + 1}</span>
          <details ${i === 0 ? "open" : ""}>
            <summary><h3>${esc(s.title)}</h3>${ICON.chev}
              <div class="step__tags">${s.actor === "agent" ? `<span class="badge badge--blue">${ICON.bot}Agent</span>` : `<span class="badge badge--amber">${ICON.user}Human</span>`}${arr(s.fields).length ? `<span class="badge">${s.fields.length} field${s.fields.length > 1 ? "s" : ""}</span>` : ""}<span class="conf conf--${esc(s.confidence)}">${esc(s.confidence)}</span></div>
            </summary>
            <div class="step__body">
              <p>${esc(s.detail)}</p>
              ${s.why ? `<div class="why"><b>Why ${s.actor === "agent" ? "an agent" : "a human"}:</b><span>${esc(s.why)}</span></div>` : ""}
              ${
                arr(s.fields).length
                  ? `<div class="table-wrap"><table><thead><tr><th>Field</th><th>Meaning</th><th>Required</th><th>Example</th><th>Editable later</th></tr></thead><tbody>${s.fields
                      .map((f) => `<tr><td><b>${esc(f.name)}</b></td><td>${esc(f.meaning)}</td><td>${tri(f.required)}</td><td>${f.example ? `<code>${esc(f.example)}</code>` : '<span class="muted">—</span>'}</td><td>${tri(f.editable_later)}</td></tr>`)
                      .join("")}</tbody></table></div>`
                  : ""
              }
              ${cites(s.sources, s.confidence)}
            </div>
          </details></li>`,
           )
           .join("")}</ol>`
      : `<div class="card prose"><p class="muted">No self-serve steps: see “How auth works here”.</p></div>`,
  );

  const r = g.redirect_uri_rules;
  if (r)
    section(
      "redirects",
      "Redirect URI rules",
      null,
      `<div class="tiles">
        <div class="tile"><span>HTTPS required</span><b>${tri(r.https_required)}</b></div>
        <div class="tile"><span>localhost allowed</span><b>${tri(r.localhost_allowed)}</b></div>
        <div class="tile"><span>127.0.0.1 allowed</span><b>${tri(r.loopback_ip_allowed)}</b></div>
        <div class="tile"><span>Wildcards</span><b>${tri(r.wildcards_allowed)}</b></div>
        <div class="tile"><span>Exact match</span><b>${tri(r.exact_match)}</b></div>
      </div>
      ${r.notes || g.localhost?.notes ? `<div class="card prose" style="margin-top:8px">${r.notes ? `<p>${esc(r.notes)}</p>` : ""}${g.localhost?.notes ? `<p>${esc(g.localhost.notes)}</p>` : ""}${cites([...arr(r.sources), g.localhost?.source].filter(Boolean), r.confidence)}</div>` : cites(r.sources, r.confidence)}`,
    );

  if (arr(g.scopes).length)
    section(
      "scopes",
      "Scopes",
      g.scopes.length,
      `<div class="table-wrap"><table><thead><tr><th>Scope</th><th>Purpose</th><th>Extra review</th><th>Source</th></tr></thead><tbody>${g.scopes
        .map((s) => `<tr><td><code>${esc(s.name)}</code></td><td>${esc(s.purpose)}</td><td>${s.triggers_review === "yes" ? '<span class="badge badge--amber">Triggers review</span>' : tri(s.triggers_review)}</td><td>${cite(s.source, s.confidence) || `<span class="conf conf--${esc(s.confidence)}">${esc(s.confidence)}</span>`}</td></tr>`)
        .join("")}</tbody></table></div>`,
      "Ask for the smallest set that does the job: some scopes add review time.",
    );

  if (arr(g.pre_approval_limits).length)
    section(
      "limits",
      "Before approval",
      g.pre_approval_limits.length,
      `<ul class="list">${g.pre_approval_limits.map((l) => `<li class="item"><h3>${esc(l.limit)}</h3>${l.detail ? `<p>${esc(l.detail)}</p>` : ""}${cites([l.source], l.confidence)}</li>`).join("")}</ul>`,
      "What works, and what doesn't, until the app is approved.",
    );

  const rv = g.review;
  if (rv)
    section(
      "review",
      "Review",
      null,
      `<div class="card review"><span class="badge ${rv.required === "yes" ? "badge--amber" : rv.required === "no" ? "badge--green" : ""}">${rv.required === "yes" ? "Review required" : rv.required === "no" ? "No review needed" : rv.required === "optional" ? "Review optional" : "Review: unknown"}</span>
        <div><p style="margin:0">${esc(rv.process)}</p>${rv.wait ? `<p class="muted" style="margin:8px 0 0">${ICON.clock} Typical wait: ${esc(rv.wait)}</p>` : ""}${cites([rv.source], rv.confidence)}</div></div>`,
    );

  if (arr(g.glossary).length)
    section(
      "glossary",
      "Glossary",
      g.glossary.length,
      `<label class="glossary-search">${ICON.search}<input id="glossary-q" placeholder="Search ${g.glossary.length} terms" aria-label="Search the glossary" /></label>
       <dl class="glossary">${g.glossary.map((t) => `<div data-text="${esc(`${t.term} ${t.definition}`.toLowerCase())}"><dt>${esc(t.term)}</dt><dd>${esc(t.definition)} ${cite(t.source, "official")}</dd></div>`).join("")}</dl>
       <p class="muted" id="glossary-none" hidden>No matching terms.</p>`,
      `${esc(g.product)}'s own words, defined from its docs.`,
    );

  if (arr(g.common_issues).length)
    section(
      "issues",
      "Common issues",
      g.common_issues.length,
      `<ul class="list">${g.common_issues.map((i) => `<li class="item"><details class="issue"><summary>${esc(i.issue)}</summary><p class="fix">${esc(i.fix)}</p><div style="margin-left:22px">${cites([i.source], i.confidence)}</div></details></li>`).join("")}</ul>`,
      "What developers run into, mostly from community reports.",
    );

  if (arr(g.changes_last_12_months).length)
    section(
      "changes",
      "Recent changes",
      g.changes_last_12_months.length,
      `<ol class="changes">${g.changes_last_12_months.map((c) => `<li><time>${esc(c.date || "date unknown")}</time><p>${esc(c.change)}</p>${cites([c.source])}</li>`).join("")}</ol>`,
      "Moved portals, renamed features and changed rules in the last 12 months.",
    );

  if (arr(g.conflicts).length)
    section(
      "conflicts",
      "Conflicting sources",
      g.conflicts.length,
      `<div class="list">${g.conflicts.map((c) => `<div class="card conflict"><h3>${esc(c.topic)}</h3><ul>${arr(c.positions).map((p) => `<li>${esc(p.claim)} ${p.date ? `<span class="muted">(${esc(p.date)})</span>` : ""} ${cite(p.source)}</li>`).join("")}</ul><p class="resolution"><b>Going with:</b> ${esc(c.resolution)}</p></div>`).join("")}</div>`,
    );

  if (arr(g.unknowns).length || g.provider_email_draft)
    section(
      "unknowns",
      "Unknowns",
      arr(g.unknowns).length || null,
      `${arr(g.unknowns).length ? `<ul class="list">${g.unknowns.map((u) => `<li class="item"><p style="margin:0;color:var(--text)">${esc(u)}</p></li>`).join("")}</ul>` : ""}
       ${g.provider_email_draft ? `<h3 style="margin:18px 0 0;font-size:15px">Draft email to ${esc(g.product)}</h3><div class="email"><pre id="email">${esc(g.provider_email_draft)}</pre><button class="btn btn--sm" id="copy-email">${ICON.copy}Copy</button></div>` : ""}`,
      "What the docs don't say. Ask the provider rather than guess.",
    );

  section(
    "sources",
    "Sources",
    arr(g.sources).length,
    `<ul class="sources">${arr(g.sources)
      .map(
        (s) => `<li><span class="badge ${s.kind === "official" ? "badge--green" : s.kind === "community" ? "badge--amber" : "badge--blue"}">${esc(s.kind)}</span>
        <div style="min-width:0">${safeUrl(s.url) ? `<a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.title || shortUrl(s.url))}</a>` : esc(s.title)}<span class="url">${esc(s.url)}</span></div>
        <span class="right">${s.date ? `<span class="muted mono">${esc(s.date)}</span>` : ""}${s.stale ? '<span class="badge badge--amber">stale</span>' : ""}${s.ok === false ? '<span class="badge badge--red">broken</span>' : s.ok ? '<span class="badge badge--green">loads</span>' : ""}</span></li>`,
      )
      .join("")}</ul>
     ${arr(checks.moved).length ? `<p class="muted" style="font-size:13px;margin-top:10px">${checks.moved.length} link${checks.moved.length > 1 ? "s" : ""} had moved and now point to their final address.</p>` : ""}`,
  );

  // ---- page
  render(`<div class="wrap">
    <div class="banners">${banners.join("")}</div>
    <header class="card guide-head">
      <div class="guide-head__id">
        ${favicon(g.official_domain, "fav--lg")}
        <div style="min-width:0">
          <h1>${esc(g.product)}</h1>
          <div class="guide-head__links">
            ${g.official_domain ? `<a href="https://${esc(g.official_domain)}" target="_blank" rel="noopener">${ICON.globe} ${esc(g.official_domain)}</a>` : ""}
            ${safeUrl(g.portal_url) ? `<a href="${esc(g.portal_url)}" target="_blank" rel="noopener">${ICON.link} Developer portal</a>` : ""}
          </div>
          <div class="badges">
            <span class="badge badge--${authTone}">${esc(authLabel)}</span>
            ${lhBadge}
            ${g.app_type_recommended ? `<span class="badge">Use: ${esc(g.app_type_recommended)}</span>` : ""}
          </div>
        </div>
      </div>
      <div class="guide-head__side">
        <div class="meter" title="${esc(g.difficulty?.reason)}">
          <span class="meter__label">Difficulty</span>
          <div class="meter__bar" style="--meter:${diffColor}" role="img" aria-label="Difficulty ${diff} of 4">${[0, 1, 2, 3, 4].map((n) => `<i class="${n <= diff ? "on" : ""}"></i>`).join("")}</div>
          <span class="meter__text">${diff} · ${diffLabel}</span>
        </div>
        <div class="times">
          <div class="time-chip" title="Hands-on setup"><span>Setup</span><b>${esc(g.time?.setup_minutes || "Unknown")}</b></div>
          <div class="time-chip" title="Waiting for approval"><span>Approval wait</span><b>${esc(g.time?.approval_wait || "Unknown")}</b></div>
        </div>
        <div class="meta-row">
          <span>Last verified ${esc(fmtDate(g.last_verified))}</span>
          <button class="btn btn--sm" id="share">${ICON.link}Copy link</button>
        </div>
      </div>
    </header>
    ${g.difficulty?.reason ? `<p class="muted" style="margin:10px 4px 0;font-size:14px"><b style="color:var(--text-2)">Why ${diffLabel.toLowerCase()}:</b> ${esc(g.difficulty.reason)} ${cites(g.time?.sources, g.time?.confidence).replace('class="cites"', 'class="cites" style="display:inline-flex;margin:0 0 0 6px"')}</p>` : ""}
    <div class="guide-body">
      <nav class="toc" aria-label="On this page"><p>On this page</p>${sections.map((s) => `<a href="#${s.id}" data-jump>${esc(s.title)}${s.count ? `<small>${s.count}</small>` : ""}</a>`).join("")}</nav>
      <div>${sections.map((s) => s.html).join("")}</div>
    </div>
  </div>`);

  // ---- behaviour
  // In-page anchors must not change the route hash.
  $$("[data-jump]").forEach((a) =>
    a.addEventListener("click", (e) => {
      e.preventDefault();
      document.getElementById(a.getAttribute("href").slice(1))?.scrollIntoView({ behavior: "smooth", block: "start" });
    }),
  );
  const tocLinks = $$(".toc a");
  const io = new IntersectionObserver(
    (entries) => {
      for (const en of entries) if (en.isIntersecting) tocLinks.forEach((a) => a.classList.toggle("active", a.getAttribute("href") === `#${en.target.id}`));
    },
    { rootMargin: "-80px 0px -70% 0px" },
  );
  $$(".section").forEach((s) => io.observe(s));

  $("#glossary-q")?.addEventListener("input", (e) => {
    const q = e.target.value.trim().toLowerCase();
    let shown = 0;
    $$("dl.glossary > div").forEach((d) => {
      const hit = !q || d.dataset.text.includes(q);
      d.hidden = !hit;
      shown += hit;
    });
    $("#glossary-none").hidden = shown > 0;
  });
  $("#copy-email")?.addEventListener("click", () => copy(g.provider_email_draft, "Email copied"));
  $("#share").addEventListener("click", async () => {
    const base = location.origin + location.pathname;
    if (kind === "seed" && slug) return copy(`${base}#/guide/${slug}`, "Link copied");
    const link = `${base}#g=${await encodeGuide(g)}`;
    copy(link, link.length > 60000 ? "Link copied (it's long: some apps may cut it)" : "Link copied: the guide is inside the link");
  });
  document.title = `${g.product}: OAuth app setup · AuthPath`;
}
