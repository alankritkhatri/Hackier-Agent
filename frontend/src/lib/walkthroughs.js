// "Screen recording" player for a guide's steps.
// Every step becomes a chapter: a simplified, animated illustration of the screen you would use,
// with a cursor that moves, clicks and types, a camera that zooms in on the action, and subtitles
// taken from the step's own text. Scenes are generated from templates chosen by what the step says
// (create something, configure, credentials, redirect URLs, scopes, review, consent screen, plan,
// contact form, docs page, or a terminal for agent steps). Nothing here is a real screenshot: the
// player labels itself as an illustration, and non-essential text is drawn as grey placeholder bars
// so it does not invent UI copy. Hand-written scenes in OVERRIDES win over the templates.
(function () {
  "use strict";

  const W = 960; // virtual screen size; the canvas is scaled to fit the player
  const H = 600;

  // ---------------------------------------------------------------- helpers
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const hostOf = (u) => {
    try {
      return new URL(u).hostname.replace(/^www\./, "");
    } catch {
      return "";
    }
  };
  const rootOf = (u) => hostOf(u).split(".").slice(-2).join(".");
  const shortUrl = (u) => {
    try {
      const x = new URL(u);
      return (x.hostname.replace(/^www\./, "") + x.pathname).replace(/\/$/, "");
    } catch {
      return "";
    }
  };
  const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
  const clip = (s, n) => (s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s);
  const plural = (w) => (/s$/i.test(w) ? w : /[^aeiou]y$/i.test(w) ? w.slice(0, -1) + "ies" : w + "s");
  const known = (v) => v && v !== "contact provider";
  const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

  function sentences(text) {
    const safe = String(text || "").replace(/\b(e\.g|i\.e|etc|vs|approx)\./gi, (m) => m.replace(/\./g, "․"));
    return (safe.match(/[^.!?]+(?:[.!?]+(?=\s|$)|$)/g) || []).map((s) => s.replace(/․/g, ".").trim()).filter(Boolean);
  }

  // Placeholder text bars: used wherever real copy is unknown.
  const bars = (n, widths = ["88%", "72%", "80%", "56%"]) =>
    `<div class="rb">${Array.from({ length: n }, (_, i) => `<i style="width:${widths[i % widths.length]}"></i>`).join("")}</div>`;

  // ---------------------------------------------------------------- chrome
  const LOCK = '<svg viewBox="0 0 24 24" width="11" height="11" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2" fill="currentColor"/><path d="M8 11V8a4 4 0 0 1 8 0v3" fill="none" stroke="currentColor" stroke-width="2"/></svg>';
  const browser = (url, body) => `
    <div class="rw">
      <div class="rw__bar">
        <span class="rw__dots"><i></i><i></i><i></i></span>
        <span class="rw__arrows">‹ ›</span>
        <span class="rw__url">${LOCK}<span data-k="url">${esc(url)}</span></span>
      </div>
      <div class="rw__page">${body}</div>
    </div>`;
  const terminal = (title, body) => `
    <div class="rw rw--term">
      <div class="rw__bar"><span class="rw__dots"><i></i><i></i><i></i></span><span class="rw__title">${esc(title)}</span></div>
      <div class="rt">${body}</div>
    </div>`;

  function logo(c, cls = "") {
    const src = c.host ? `https://www.google.com/s2/favicons?domain=${encodeURIComponent(c.host)}&sz=64` : "";
    return `<span class="ra-logo ${cls}" data-letter="${esc(c.letter)}">${src ? `<img src="${esc(src)}" alt="" onerror="this.parentNode.textContent=this.parentNode.dataset.letter">` : esc(c.letter)}</span>`;
  }

  // A generic web-app shell: top bar, side nav, main area.
  const shell = (c, nav, active, main) => `
    <div class="ra">
      <div class="ra__top">${logo(c)}<b>${esc(c.P)}</b><span class="ra__search"></span><span class="ra__avatar">Y</span></div>
      <div class="ra__body">
        <div class="ra__nav">${nav.map((n) => `<span class="${n === active ? "is-on" : ""}">${esc(n)}</span>`).join("")}</div>
        <div class="ra__main">${main}</div>
      </div>
    </div>`;

  const toast = (text) => `<div class="wt-toast" data-k="toast" hidden>✓ ${esc(text)}</div>`;
  const show = (k) => (q) => (q(k).hidden = false);

  // ---------------------------------------------------------------- templates
  // Each returns { url, body, frames } (or { html, frames } for a non-browser window).
  // Frame: { at: key to point at, click, type: [key, text], run(q), zoom: number, say }.
  const T = {
    plan(c) {
      const price = (c.detail.match(/\$\s?\d[\d,.]*(?:\s*(?:\/|per)\s*(?:month|mo|year|yr|user|seat|rep|member))?/i) || [])[0];
      const name = (c.detail.match(/\b([A-Z][a-zA-Z]+)\s+(?:plan\s+)?(?:starts at|costs|is priced)/) || [])[1];
      // Only the plan and price the step names are labelled. Neighbouring tiers are unlabelled grey
      // bars: inventing "Free" or "Enterprise" could contradict the guide (e.g. "no public signup").
      const tile = (i) =>
        i === 1
          ? `<div class="ra-plan is-hot" data-k="plan1"><div class="ra-plan__n">${name ? esc(name) : bars(1, ["50%"])}</div>
              <div class="ra-plan__p">${price ? esc(price) : bars(1, ["40%"])}</div>${bars(3)}
              <span class="wt-btn wt-btn--primary" data-k="choose1">Choose</span></div>`
          : `<div class="ra-plan ra-plan--ghost">${bars(1, ["45%"])}${bars(1, ["30%"])}${bars(3)}<span class="ra-plan__btn"></span></div>`;
      return {
        url: `${c.host}/billing`,
        body: shell(c, ["Home", "Billing", "Settings"], "Billing", `
          <div class="ra-h">Plans</div>${bars(1, ["38%"])}
          <div class="ra-plans">${[0, 1, 2].map(tile).join("")}</div>
          <div class="wt-modal" data-k="modal" hidden><div class="wt-h">Confirm ${name ? esc(name) : "plan"}</div>
            <div class="ra-kv"><span>Plan</span><b>${name ? esc(name) : "—"}</b><span>Price</span><b>${price ? esc(price) : "—"}</b></div>
            <div class="wt-actions"><span class="wt-btn">Cancel</span><span class="wt-btn wt-btn--primary" data-k="ok">Subscribe</span></div></div>
          ${toast("Subscription active")}`),
        frames: [
          { at: "plan1", zoom: 1.35 },
          { at: "choose1", click: true, run: show("modal") },
          { at: "ok", click: true, zoom: 1.5, run: (q) => ((q("modal").hidden = true), (q("toast").hidden = false)) },
        ],
      };
    },

    create(c) {
      const obj = c.obj || "app";
      const objs = plural(obj);
      const name = c.quoted || "Your App";
      const purpose = (c.title.match(/\bfor\s+(.{3,40})$/i) || [])[1];
      const row = `<div class="ra-item" data-k="row">${logo({ ...c, host: "", letter: name.charAt(0).toUpperCase() }, "ra-logo--app")}<b>${esc(name)}</b><span class="ra-pill ra-pill--ok">Active</span>${bars(1, ["30%"])}</div>`;
      const frames = [
        { at: "new", click: true, run: show("form") },
        { at: "name", click: true, zoom: 1.6, type: ["name", name] },
      ];
      if (purpose) frames.push({ at: "desc", click: true, zoom: 1.6, type: ["desc", cap(purpose)] });
      frames.push(
        { at: "save", click: true, zoom: 1.5, run: (q) => { q("form").hidden = true; q("empty").remove(); q("list").insertAdjacentHTML("beforeend", row); q("toast").hidden = false; } },
        { at: "row", zoom: 1.3 },
      );
      return {
        url: `${c.host}/${objs.toLowerCase().replace(/\s+/g, "-")}`,
        body: shell(c, ["Home", cap(objs), "Settings", "Developers"], cap(objs), `
          <div class="ra-head"><div><div class="ra-h">${esc(cap(objs))}</div>${bars(1, ["60%"])}</div><span class="wt-btn wt-btn--primary" data-k="new">+ New ${esc(obj)}</span></div>
          <div class="ra-list" data-k="list"><div class="wt-empty" data-k="empty">No ${esc(objs)} yet</div></div>
          <div class="wt-modal" data-k="form" hidden><div class="wt-h">New ${esc(obj)}</div>
            <label class="wt-field"><span>Name</span><span class="wt-input" data-k="name"></span></label>
            <label class="wt-field"><span>Description</span><span class="wt-input" data-k="desc"></span></label>
            <div class="wt-actions"><span class="wt-btn">Cancel</span><span class="wt-btn wt-btn--primary" data-k="save">Create</span></div></div>
          ${toast(`${cap(obj)} created`)}`),
        frames,
      };
    },

    configure(c) {
      let labels = [];
      for (const m of c.detail.matchAll(/\((?:e\.g\.?,?|for example,?|such as)\s*([^)]+)\)/gi)) labels.push(...m[1].split(/,\s*|\s+or\s+|\s+and\s+/));
      const phrase = c.title.replace(/^(configure|set up|set|enable|turn on|adjust|define|choose|update|add)\s+(the\s+)?/i, "").replace(/\s+(on|in|for|of|to)\s+the\s+.+$/i, "");
      if (labels.length < 2) labels = phrase.split(/,\s*|\s+and\s+/);
      labels = labels.map((l) => cap(l.replace(/['"“”‘’]/g, "").trim())).filter((l) => l.length > 1 && l.length < 40).slice(0, 3);
      const heading = cap(phrase) || "Settings";
      // "…rules on the router" → the "Routers" section; otherwise plain Settings.
      const where = (c.title.match(/\b(?:on|in|for)\s+(?:the|your)\s+([a-z][\w-]*(?:\s+[a-z][\w-]*)?)$/i) || [])[1];
      const section = where ? cap(plural(where)) : "Settings";
      return {
        url: `${c.host}/${section.toLowerCase().replace(/\s+/g, "-")}`,
        body: shell(c, ["Home", ...(where ? [section] : []), "Settings", "Developers"], section, `
          <div class="ra-head"><div><div class="ra-h">${esc(clip(heading, 48))}</div>${bars(1, ["50%"])}</div></div>
          <div class="ra-card">${labels
            .map((l, i) => `<div class="ra-set"><div><b>${esc(l)}</b>${bars(1, ["70%"])}</div><span class="ra-sw" data-k="t${i}"></span></div>`)
            .join("")}${labels.length < 3 ? `<div class="ra-set"><div>${bars(2, ["40%", "64%"])}</div><span class="ra-sw"></span></div>` : ""}</div>
          <div class="ra-foot"><span class="wt-btn wt-btn--primary" data-k="save">Save changes</span></div>
          ${toast("Changes saved")}`),
        frames: [
          ...labels.map((_, i) => ({ at: `t${i}`, click: true, zoom: 1.45, run: (q) => q(`t${i}`).classList.add("is-on") })),
          { at: "save", click: true, zoom: 1.3, run: show("toast") },
        ],
      };
    },

    redirect(c) {
      const uri = "https://yourapp.com/oauth/callback";
      return {
        url: `${c.host}/apps/your-app/oauth`,
        body: shell(c, ["Basic info", "OAuth & permissions", "Distribution"], "OAuth & permissions", `
          <div class="ra-h">Redirect URLs</div>${bars(1, ["64%"])}
          <div class="ra-card">
            <div class="ra-inline"><span class="wt-input ra-grow" data-k="in"></span><span class="wt-btn" data-k="add">Add</span></div>
            <div class="ra-list ra-list--tight" data-k="list"></div>
          </div>
          <div class="ra-foot"><span class="wt-btn wt-btn--primary" data-k="save">Save URLs</span></div>
          ${toast("Redirect URLs saved")}`),
        frames: [
          { at: "in", click: true, zoom: 1.6, type: ["in", uri] },
          { at: "add", click: true, zoom: 1.5, run: (q) => { q("list").insertAdjacentHTML("beforeend", `<div class="ra-item ra-item--mono" data-k="row">${esc(uri)}<span class="ra-x">×</span></div>`); q("in").textContent = ""; } },
          { at: "save", click: true, zoom: 1.3, run: show("toast") },
        ],
      };
    },

    scopes(c) {
      const all = c.g.oauth.scopes.slice(0, 5);
      const low = c.all;
      let pick = all.map((s, i) => (low.includes(s.name.toLowerCase()) ? i : -1)).filter((i) => i >= 0);
      if (!pick.length) pick = all.map((s, i) => (s.sensitivity !== "restricted" ? i : -1)).filter((i) => i >= 0).slice(0, 2);
      const review = pick.some((i) => all[i].needs_review);
      const rows = all.length
        ? all.map((s, i) => `<div class="ra-check" data-k="s${i}"><span class="ra-box"></span><code>${esc(clip(s.name, 34))}</code><span class="ra-pill ra-pill--${s.sensitivity}">${esc(s.sensitivity)}</span></div>`).join("")
        : [0, 1, 2].map((i) => `<div class="ra-check" data-k="s${i}"><span class="ra-box"></span>${bars(1, ["40%"])}</div>`).join("");
      if (!all.length) pick = [0, 1];
      return {
        url: `${c.host}/apps/your-app/scopes`,
        body: shell(c, ["Basic info", "Scopes", "Distribution"], "Scopes", `
          <div class="ra-h">Scopes</div>${bars(1, ["58%"])}
          <div class="ra-card">${rows}</div>
          <div class="ra-banner" data-k="warn" hidden>Some selected scopes need review before other users can install the app.</div>
          <div class="ra-foot"><span class="wt-btn wt-btn--primary" data-k="save">Save scopes</span></div>
          ${toast("Scopes saved")}`),
        frames: [
          ...pick.map((i) => ({ at: `s${i}`, click: true, zoom: 1.45, run: (q) => q(`s${i}`).classList.add("is-on") })),
          { at: "save", click: true, zoom: 1.3, run: (q) => { q("toast").hidden = false; if (review) q("warn").hidden = false; } },
        ],
      };
    },

    credentials(c) {
      const kind = /bearer|access token|\btoken\b/.test(c.all) ? "Bearer token" : /api key/.test(c.all) ? "API key" : "";
      const gen = /generat|issue|create|regenerat|copy/.test(c.all);
      const field = (label, k, value, secret) => `
        <div class="ra-cred"><span class="ra-cred__k">${esc(label)}</span>
          <span class="ra-cred__v wt-mono" data-k="${k}">${esc(value)}</span>
          ${secret ? `<span class="wt-btn" data-k="${k}-show">Show</span>` : ""}<span class="wt-btn" data-k="${k}-copy">Copy</span></div>`;
      const fields = kind
        ? field(kind, "sec", gen ? "Not generated yet" : "••••••••••••••••••••", true)
        : field("Client ID", "id", "your-client-id-1a2b3c", false) + field("Client secret", "sec", "••••••••••••••••••••", true);
      const frames = [];
      if (kind && gen) frames.push({ at: "gen", click: true, zoom: 1.4, run: (q) => (q("sec").textContent = "••••••••••••••••••••") });
      frames.push(
        { at: "sec-show", click: true, zoom: 1.55, run: (q) => (q("sec").textContent = "xxxx-xxxx-xxxx-9f2c") },
        { at: "sec-copy", click: true, zoom: 1.55, run: show("toast") },
      );
      return {
        url: `${c.host}/apps/your-app/credentials`,
        body: shell(c, ["Basic info", "Credentials", "OAuth & permissions"], "Credentials", `
          <div class="ra-head"><div><div class="ra-h">${kind ? esc(kind) : "App credentials"}</div>${bars(1, ["54%"])}</div>${kind && gen ? `<span class="wt-btn wt-btn--primary" data-k="gen">Generate ${esc(kind.toLowerCase())}</span>` : ""}</div>
          <div class="ra-card">${fields}</div>
          <div class="ra-banner ra-banner--muted">Keep secrets out of source control. Store them as environment variables.</div>
          ${toast("Copied to clipboard")}`),
        frames,
      };
    },

    review(c) {
      const m = c.g.marketplace;
      const reqs = m.requirements.slice(0, 4).map((r) => clip(r, 58));
      const rows = (reqs.length ? reqs : [null, null, null, null])
        .map((r, i) => `<div class="ra-check" data-k="r${i}"><span class="ra-box"></span>${r ? `<span>${esc(r)}</span>` : bars(1, ["46%"])}</div>`)
        .join("");
      const n = reqs.length || 4;
      return {
        url: `${c.host}/apps/your-app/submit`,
        body: shell(c, ["Basic info", "Listing", "Submit"], "Submit", `
          <div class="ra-head"><div><div class="ra-h">Submit${m.exists && known(m.name) ? ` to ${esc(clip(m.name, 30))}` : " for review"}</div>${bars(1, ["48%"])}</div><span class="ra-pill" data-k="status">Draft</span></div>
          <div class="ra-card">${rows}</div>
          <div class="ra-foot"><span class="wt-btn wt-btn--primary" data-k="submit">Submit for review</span></div>
          ${toast("Submitted for review")}`),
        frames: [
          ...Array.from({ length: n }, (_, i) => ({ at: `r${i}`, click: true, zoom: 1.35, run: (q) => q(`r${i}`).classList.add("is-on") })),
          { at: "submit", click: true, zoom: 1.4, run: (q) => { q("toast").hidden = false; const s = q("status"); s.textContent = "In review"; s.classList.add("ra-pill--sensitive"); } },
          { at: "status", zoom: 1.6 },
        ],
      };
    },

    consent(c) {
      const o = c.g.oauth;
      const auth = known(o.auth_url) && shortUrl(o.auth_url) ? shortUrl(o.auth_url) : `${c.host}/oauth/authorize`;
      const scopes = o.scopes.slice(0, 3);
      const callback = "yourapp.com/oauth/callback?code=…";
      return {
        url: `${auth}?client_id=…`,
        body: `
          <div class="rc" data-k="consent">
            <div class="rc__logos">${logo(c, "ra-logo--lg")}<span class="rc__link">⇄</span><span class="ra-logo ra-logo--lg ra-logo--app">Y</span></div>
            <div class="rc__h"><b>Your App</b> wants to access your ${esc(c.P)} account</div>
            <div class="rc__list">${scopes.length ? scopes.map((s) => `<div>✓ <code>${esc(clip(s.name, 36))}</code></div>`).join("") : bars(3, ["70%", "60%", "66%"])}</div>
            <div class="rc__btns"><span class="wt-btn">Cancel</span><span class="wt-btn wt-btn--primary" data-k="allow">Allow access</span></div>
          </div>
          <div class="rc rc--done" data-k="done" hidden><div class="rc__ok">✓</div><div class="rc__h">Connected to ${esc(c.P)}</div>${bars(1, ["50%"])}</div>`,
        frames: [
          { at: "consent", zoom: 1.2 },
          { at: "allow", click: true, zoom: 1.5, run: (q) => { q("consent").hidden = true; q("done").hidden = false; } },
          { at: "url", zoom: 1.6, type: ["url", callback] },
        ],
      };
    },

    contact(c) {
      return {
        url: `${c.host}/contact`,
        body: `
          <div class="rf">
            <div class="rf__side">${logo(c, "ra-logo--lg")}<div class="ra-h">Contact ${esc(c.P)}</div>${bars(3)}</div>
            <div class="rf__form" data-k="form">
              <label class="wt-field"><span>Name</span><span class="wt-input" data-k="n"></span></label>
              <label class="wt-field"><span>Work email</span><span class="wt-input" data-k="e"></span></label>
              <label class="wt-field"><span>Message</span><span class="wt-input wt-input--area" data-k="m"></span></label>
              <span class="wt-btn wt-btn--primary" data-k="send">Send</span>
            </div>
            <div class="rf__form rc--done" data-k="done" hidden><div class="rc__ok">✓</div><div class="rc__h">Message sent</div>${bars(1, ["60%"])}</div>
          </div>`,
        frames: [
          { at: "n", click: true, zoom: 1.5, type: ["n", "Jane from Your App"] },
          { at: "e", click: true, zoom: 1.5, type: ["e", "jane@yourapp.com"] },
          { at: "m", click: true, zoom: 1.5, type: ["m", clip(`Hi! Question about: ${c.title}`, 70)] },
          { at: "send", click: true, zoom: 1.3, run: (q) => { q("form").hidden = true; q("done").hidden = false; } },
        ],
      };
    },

    docs(c) {
      const sents = c.sents.slice(0, 4);
      const gotcha = c.st.gotchas[0];
      return {
        url: shortUrl(c.st.source) || `${c.host}/docs`,
        body: `
          <div class="rd">
            <div class="rd__top">${logo(c)}<b>${esc(c.P)}</b><span class="rd__tag">Docs</span><span class="ra__search"></span></div>
            <div class="rd__body">
              <div class="rd__toc">${bars(7, ["70%", "55%", "80%", "62%", "48%", "74%", "58%"])}</div>
              <div class="rd__main">
                <div class="rd__h">${esc(c.title)}</div>
                ${sents.map((s, i) => `<p data-k="s${i}"><mark>${esc(s)}</mark></p>`).join("") || bars(4)}
                ${gotcha ? `<div class="rd__note" data-k="note"><b>Note</b> ${esc(clip(gotcha, 160))}</div>` : bars(2)}
              </div>
            </div>
          </div>`,
        frames: [
          ...sents.map((s, i) => ({ at: `s${i}`, zoom: 1.35, say: s, run: (q) => q(`s${i}`).classList.add("is-hl") })),
          ...(gotcha ? [{ at: "note", zoom: 1.35, say: `Watch out: ${gotcha}`, run: (q) => q("note").classList.add("is-hl") }] : []),
        ],
      };
    },

    terminal(c) {
      const o = c.g.oauth;
      const tok = known(o.token_url) && /^https?:/.test(o.token_url) ? o.token_url : "$TOKEN_URL";
      const slug = c.P.toUpperCase().replace(/[^A-Z0-9]+/g, "_");
      const lines = /exchange|authorization code|\bcode\b|refresh token/.test(c.all)
        ? {
            cmd: [`curl -X POST ${tok} \\`, "  -d grant_type=authorization_code \\", "  -d code=$CODE -d redirect_uri=$REDIRECT_URI \\", "  -u $CLIENT_ID:$CLIENT_SECRET"],
            out: ['{ "access_token": "••••••••", "token_type": "bearer" }'],
          }
        : /bearer|\btoken\b|api key/.test(c.all)
          ? { cmd: ["cat .env"], out: [`${slug}_TOKEN=••••••••••••••••`, ...(/mcp|server url|endpoint|base url/.test(c.all) ? [`${slug}_URL=https://…`] : [])] }
          : { cmd: ["cat .env"], out: ["CLIENT_ID=your-client-id", "CLIENT_SECRET=••••••••••••", "REDIRECT_URI=https://yourapp.com/oauth/callback"] };
      return {
        html: terminal("~/your-app — zsh", `
          <div class="rt__c"># ${esc(c.title)}</div>
          ${lines.cmd.map((_, i) => `<div class="rt__l"><span class="rt__p">${i ? "" : "$"}</span><span data-k="c${i}"></span></div>`).join("")}
          <div class="rt__out" data-k="out" hidden>${lines.out.map((l) => `<div>${esc(l)}</div>`).join("")}</div>
          <div class="rt__l"><span class="rt__p">$</span><span class="rt__cur"></span></div>`),
        frames: [
          ...lines.cmd.map((l, i) => ({ at: `c${i}`, zoom: 1.25, type: [`c${i}`, l], fastType: true })),
          { at: "out", zoom: 1.3, run: show("out") },
        ],
      };
    },
  };

  // Which template fits a step. Title wins over detail; agent-only steps go to the terminal.
  const RULES = [
    ["docs", /^(read|check|learn|understand|note|be aware|review the (docs|documentation))\b/],
    ["redirect", /redirect|callback url/],
    ["scopes", /scope|permission|capabilit/],
    ["review", /submit|review|publish|listing|marketplace|verif|approv|assessment|gallery|directory|go live|launch/],
    ["consent", /authori[sz]e|consent|oauth flow|install (the|your) app|connect (a|your) (test )?(workspace|account)/],
    ["credentials", /client id|client secret|secret|credential|api key|\btokens?\b|bearer|\bkeys?\b/],
    ["plan", /subscri|\bplan\b|pricing|billing|purchase|customer|licen[cs]e|upgrade|\bpaid\b/],
    ["contact", /contact|e-?mail the|support team|book a demo|request access|apply|waitlist|sales/],
    ["configure", /configur|\brules?\b|setting|enable|toggle|routing|webhook|turn on|adjust/],
    ["create", /create|register|\bnew\b|\badd\b|set up|setup|sign up|make/],
  ];

  function chooseTemplate(c) {
    if (c.st.who === "agent" && !/dashboard|portal|console|click|\bui\b|page/.test(c.all)) return "terminal";
    for (const [id, re] of RULES) if (id === "docs" ? re.test(c.low) : re.test(c.low)) return id;
    for (const [id, re] of RULES) if (id !== "docs" && re.test(c.detail.toLowerCase())) return id;
    return "docs";
  }

  // "Create a dedicated inbound router for MCP use" → "inbound router"
  function objectOf(title) {
    const m = title.match(
      /\b(?:create|register|add|set up|make|build|configure|open)\s+(?:(?:a|an|the|your|new|dedicated|separate|public|private|custom|second)\s+)*([a-z0-9][\w-]*(?:\s+[a-z0-9][\w-]*){0,2}?)(?=\s+(?:for|in|on|with|to|under|from|and|that|so|via|using|inside)\b|[.,:;(]|$)/i,
    );
    const o = m && m[1].trim();
    return o && o.length < 30 && !/^(it|one|them|this)$/i.test(o) ? o.replace(/^[A-Z][a-z]/, (s) => s.toLowerCase()) : "";
  }

  function context(g, st) {
    const p = g.product;
    const host = rootOf(p.website) || rootOf(p.developer_portal) || p.name.toLowerCase().replace(/[^a-z0-9]+/g, "") + ".com";
    return {
      g,
      st,
      P: p.name,
      host,
      letter: p.name.trim().charAt(0).toUpperCase() || "?",
      title: st.title,
      detail: st.detail || "",
      low: st.title.toLowerCase(),
      all: `${st.title} ${st.detail}`.toLowerCase(),
      quoted: (st.detail.match(/['"“‘]([^'"”’]{3,40})['"”’]/) || [])[1],
      obj: objectOf(st.title),
      sents: sentences(st.detail),
    };
  }

  // ---------------------------------------------------------------- hand-written scenes
  // A hand-written scene only draws a better picture. Its subtitles still come from the step's own
  // text: `say: n` picks line n of the step's lines (detail sentences, then "Watch out:" gotchas),
  // so the player never states a path, rule or label the cited step does not.
  const OVERRIDES = {
    notion: {
      // Lines: 0 "Sign in… (My integrations) and choose New integration." 1 "Pick the workspace… name and logo."
      //        2 gotcha: only workspace owners can create…  3 gotcha: the owning workspace cannot be changed later.
      1: () => ({
        url: "notion.so",
        body: `
          <div class="wt-pane" data-k="list">
            <div class="wt-row">
              <div><div class="wt-h">My integrations</div>${bars(1, ["60%"])}</div>
              <span class="wt-btn wt-btn--primary" data-k="new">+ New integration</span>
            </div>
            <div class="wt-empty">${bars(1, ["40%"])}</div>
          </div>
          <div class="wt-modal" data-k="form" hidden>
            <div class="wt-h">New integration</div>
            <label class="wt-field"><span>Name</span><span class="wt-input" data-k="name"></span></label>
            <label class="wt-field"><span>Workspace</span>
              <span class="wt-input wt-select" data-k="ws">Select a workspace</span>
              <span class="wt-menu" data-k="wsmenu" hidden><span>Personal</span><span data-k="ws-acme">Acme HQ</span></span>
            </label>
            <label class="wt-field wt-field--row"><span>Logo</span><span class="wt-logo" data-k="logo">Upload</span></label>
            <div class="wt-actions"><span class="wt-btn">Cancel</span><span class="wt-btn wt-btn--primary" data-k="save">Save</span></div>
          </div>
          <div class="wt-toast" data-k="toast" hidden>✓ Integration created</div>`,
        frames: [
          { say: 0, at: "new", zoom: 1.3 },
          { say: 0, at: "new", click: true, zoom: 1.4, run: show("form") },
          { say: 1, at: "ws", click: true, zoom: 1.6, run: show("wsmenu") },
          { say: 3, at: "ws-acme", click: true, zoom: 1.6, run: (q) => { q("wsmenu").hidden = true; q("ws").textContent = "Acme HQ"; q("ws").classList.add("is-set"); } },
          { say: 1, at: "name", click: true, zoom: 1.6, type: ["name", "Your App"] },
          { say: 1, at: "logo", click: true, zoom: 1.6, run: (q) => { q("logo").textContent = "Y"; q("logo").classList.add("is-set"); } },
          { say: 2, at: "save", click: true, zoom: 1.4, run: (q) => { q("form").hidden = true; q("toast").hidden = false; } },
        ],
      }),
      // Lines: 0 "Internal integrations only work in the owning workspace and use a single secret."
      //        1 "To let other workspaces connect through OAuth, set the integration type to Public integration."
      //        2 gotcha: moving to public asks for extra company details (next step).
      2: () => ({
        url: "notion.so",
        body: `
          <div class="wt-split">
            <div class="wt-side">${bars(3, ["80%", "64%", "72%"])}</div>
            <div class="wt-pane">
              <div class="wt-h">Your App</div>
              <label class="wt-field wt-field--row"><span>Type</span>
                <span class="wt-input wt-select wt-select--sm" data-k="type">Internal</span>
                <span class="wt-menu wt-menu--right" data-k="typemenu" hidden><span>Internal</span><span data-k="type-public">Public</span></span>
              </label>
              <div data-k="internal">
                <label class="wt-field"><span>Secret</span><span class="wt-input wt-mono">••••••••••••••••••••</span></label>
              </div>
              <div data-k="public" hidden><div class="wt-need" data-k="need">Company details needed → next step</div></div>
            </div>
          </div>`,
        frames: [
          { say: 0, at: "internal", zoom: 1.3 },
          { say: 1, at: "type", click: true, zoom: 1.6, run: show("typemenu") },
          { say: 1, at: "type-public", click: true, zoom: 1.6, run: (q) => { q("typemenu").hidden = true; q("type").textContent = "Public"; q("type").classList.add("is-set"); q("internal").hidden = true; q("public").hidden = false; } },
          { say: 2, at: "need", zoom: 1.4, run: (q) => q("need").classList.add("is-hot") },
        ],
      }),
    },
  };

  // Build the chapter script for one step.
  function build(g, st) {
    const c = context(g, st);
    const override = OVERRIDES[g.product.name.trim().toLowerCase()]?.[st.n];
    const kind = override ? "custom" : chooseTemplate(c);
    const s = override ? override() : T[kind](c);
    const html = s.html || browser(s.url, s.body);
    // Subtitles are the step's own lines: detail sentences, then its gotchas. Templates that quote a
    // line themselves (the docs page) pass it as a string; everything else is assigned from this list.
    const said = [...(c.sents.length ? c.sents : [st.title]), ...st.gotchas.map((x) => `Watch out: ${x}`)];
    const frames = s.frames.length ? s.frames : [{}];
    frames.forEach((f, i) => {
      if (typeof f.say === "number") f.say = said[Math.min(f.say, said.length - 1)];
      else if (!f.say) f.say = said[Math.min(said.length - 1, Math.floor((i * said.length) / frames.length))];
    });
    return { kind, html, frames, title: st.title, who: st.who, n: st.n };
  }

  // ---------------------------------------------------------------- player
  const ICON = {
    play: '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M8 5v14l11-7z" fill="currentColor"/></svg>',
    pause: '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M7 5h3v14H7zM14 5h3v14h-3z" fill="currentColor"/></svg>',
    prev: '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M18 5v14l-9-7zM6 5h3v14H6z" fill="currentColor"/></svg>',
    next: '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M6 5v14l9-7zM15 5h3v14h-3z" fill="currentColor"/></svg>',
    replay: '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M4 12a8 8 0 1 0 2.4-5.7M4 4v4h4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  };
  const WHO = { agent: "Agent", human: "Human", both: "Human + agent" };
  const CURSOR = '<span class="rec-cursor"><svg viewBox="0 0 24 24" width="22" height="22"><path d="M5 3l14 8-6.5 1.5L9.5 19z" fill="#fff" stroke="#111" stroke-width="1.5" stroke-linejoin="round"/></svg></span>';

  // opts.step: play only that step (index into guide.steps). opts.compact: just the screen, no
  // title card, captions or control bar; it loops while visible. Used by each step card.
  function mount(root, guide, { onChapter = () => {}, step = null, compact = false } = {}) {
    const steps = step === null ? guide.steps : guide.steps.slice(step, step + 1);
    const chapters = steps.map((st) => build(guide, st));
    if (!chapters.length) return null;
    root.classList.toggle("rec--compact", compact);

    root.innerHTML = compact
      ? `
      <div class="rec__screen" aria-hidden="true">
        <div class="rec__canvas"><div class="rec__cam"></div></div>
        <div class="rec__card"><span class="rec__card-k"></span><span class="rec__card-t"></span><span class="rec__card-who"></span></div>
        <span class="rec__tag">Illustration</span>
        <div class="rec__sub"><span></span></div>
        <span class="rec__big">${ICON.play}</span>
      </div>`
      : `
      <div class="rec__screen" aria-hidden="true">
        <div class="rec__canvas"><div class="rec__cam"></div></div>
        <div class="rec__card"><span class="rec__card-k"></span><span class="rec__card-t"></span><span class="rec__card-who"></span></div>
        <span class="rec__tag">Illustration</span>
        <div class="rec__sub"><span></span></div>
        <span class="rec__big">${ICON.play}</span>
      </div>
      <div class="rec__controls">
        <button class="rec__btn" type="button" data-rec="toggle" aria-label="Play">${ICON.play}</button>
        <button class="rec__btn" type="button" data-rec="prev" aria-label="Previous step">${ICON.prev}</button>
        <button class="rec__btn" type="button" data-rec="next" aria-label="Next step">${ICON.next}</button>
        <div class="rec__segs">${chapters.map((c, i) => `<button class="rec__seg" type="button" data-rec-go="${i}" aria-label="Step ${i + 1}: ${esc(c.title)}"><i></i></button>`).join("")}</div>
        <span class="rec__count" aria-live="polite"></span>
      </div>
      <p class="rec__note">Illustration built from the guide's text, not a recording of ${esc(guide.product.name)}'s real screens. Use each step's source link for the real UI.</p>`;

    const screen = root.querySelector(".rec__screen");
    const canvas = root.querySelector(".rec__canvas");
    const cam = root.querySelector(".rec__cam");
    const card = root.querySelector(".rec__card");
    const sub = root.querySelector(".rec__sub span");
    const toggleBtn = root.querySelector('[data-rec="toggle"]');
    const big = root.querySelector(".rec__big");
    const segs = [...root.querySelectorAll(".rec__seg i")];
    const count = root.querySelector(".rec__count");

    let token = 0;
    let paused = true;
    let userPaused = false;
    let chapter = 0;
    let cursor;
    let ended = false;
    let running = false; // true while a play() loop is alive (even if paused)

    // Fit the 960×600 canvas to the player width.
    const fit = () => (canvas.style.transform = `scale(${screen.clientWidth / W})`);
    const ro = new ResizeObserver(fit);
    ro.observe(screen);
    fit();

    const q = (k) => cam.querySelector(`[data-k="${k}"]`);

    // Element position in canvas units, correct even while the camera is mid-zoom.
    function local(el) {
      const r = el.getBoundingClientRect();
      const c = cam.getBoundingClientRect();
      const s = c.width / W || 1;
      return { x: (r.left - c.left) / s, y: (r.top - c.top) / s, w: r.width / s, h: r.height / s };
    }

    function zoom(el, S = 1, instant = false) {
      cam.classList.toggle("no-anim", instant);
      if (!el || S <= 1) return (cam.style.transform = "none");
      const b = local(el);
      const cx = b.x + b.w / 2;
      const cy = b.y + b.h / 2;
      const tx = Math.min(0, Math.max(W - W * S, W / 2 - cx * S));
      const ty = Math.min(0, Math.max(H - H * S, H / 2 - cy * S));
      cam.style.transform = `translate(${tx}px, ${ty}px) scale(${S})`;
    }

    function place(x, y, instant) {
      cursor.classList.toggle("no-anim", !!instant);
      cursor.style.transform = `translate(${x}px, ${y}px)`;
    }

    function progress(frame) {
      const ch = chapters[chapter];
      const frac = frame < 0 ? 0 : (frame + 1) / ch.frames.length;
      segs.forEach((s, i) => (s.style.width = `${i < chapter ? 100 : i === chapter ? Math.round(frac * 100) : 0}%`));
      if (count) count.textContent = `Step ${chapter + 1} of ${chapters.length}`;
      onChapter(chapter, frac);
    }

    function render(i) {
      chapter = i;
      cam.innerHTML = chapters[i].html + CURSOR;
      cursor = cam.querySelector(".rec-cursor");
      zoom(null, 1, true);
      place(W * 0.62, H * 0.72, true);
      sub.textContent = "";
      progress(-1);
    }

    function setPaused(p) {
      paused = p;
      screen.classList.toggle("is-paused", p);
      if (toggleBtn) {
        toggleBtn.innerHTML = p ? (ended ? ICON.replay : ICON.play) : ICON.pause;
        toggleBtn.setAttribute("aria-label", p ? (ended ? "Replay" : "Play") : "Pause");
      }
      big.innerHTML = ended ? ICON.replay : ICON.play;
    }

    async function sleep(ms, t) {
      const end = performance.now() + ms;
      while (performance.now() < end || paused) {
        if (t !== token) throw "stop";
        await new Promise((r) => setTimeout(r, 40));
      }
      if (t !== token) throw "stop";
    }

    async function doFrame(f, i, t, fast) {
      const changed = sub.textContent !== f.say;
      sub.textContent = f.say;
      const el = f.at && q(f.at);
      if (el) {
        const b = local(el);
        // Frame the whole row or dialog around a small control, so its label stays in shot.
        const shot = el.closest(".ra-set, .ra-check, .ra-cred, .ra-plan, .wt-modal, .ra-inline, .wt-field, .ra-head") || el;
        zoom(shot, f.zoom || 1, fast);
        place(b.x + Math.min(b.w * 0.5, 48), b.y + b.h * 0.55, fast);
        if (!fast) await sleep(800, t);
      }
      if (f.click && el) {
        cursor.classList.remove("is-click");
        void cursor.offsetWidth;
        cursor.classList.add("is-click");
        el.classList.add("is-pressed");
        if (!fast) await sleep(240, t);
        el.classList.remove("is-pressed");
      }
      if (f.type) {
        const [k, text] = f.type;
        const box = q(k);
        box.classList.add("is-focus");
        if (fast) box.textContent = text;
        else {
          box.textContent = "";
          for (const ch of text) {
            box.textContent += ch;
            await sleep(f.fastType || text.length > 28 ? 22 : 50, t);
          }
        }
        box.classList.remove("is-focus");
        box.classList.add("is-set");
      }
      if (f.run) f.run(q);
      progress(i);
      if (!fast) await sleep(changed ? Math.min(4200, 900 + f.say.split(/\s+/).length * 200) : 900, t);
    }

    async function chapterCard(i, t) {
      const ch = chapters[i];
      card.querySelector(".rec__card-k").textContent = `Step ${i + 1} of ${chapters.length}`;
      card.querySelector(".rec__card-t").textContent = ch.title;
      card.querySelector(".rec__card-who").textContent = WHO[ch.who] || "";
      card.classList.add("is-on");
      await sleep(1500, t);
      card.classList.remove("is-on");
      await sleep(350, t);
    }

    async function play(from) {
      const t = ++token;
      ended = false;
      running = true;
      try {
        do {
          for (let i = from; i < chapters.length; i++) {
            render(i);
            if (!compact) await chapterCard(i, t);
            const ch = chapters[i];
            for (let k = 0; k < ch.frames.length; k++) await doFrame(ch.frames[k], k, t, false);
            zoom(null, 1);
            await sleep(compact ? 1600 : 1000, t);
          }
          from = 0;
        } while (compact);
        ended = true;
        setPaused(true);
      } catch (e) {
        if (e !== "stop") throw e;
      } finally {
        if (t === token) running = false; // a newer play() owns the flag otherwise
      }
    }

    // Show a chapter's end state without animation (reduced motion, or stepping while paused).
    function still(i) {
      token++;
      running = false;
      render(i);
      const ch = chapters[i];
      ch.frames.forEach((f, k) => doFrame(f, k, token, true).catch(() => {}));
      zoom(null, 1, true);
      sub.textContent = ch.frames[ch.frames.length - 1].say;
    }

    // A user action (play, a step, next/prev) always animates, even with "reduce motion" on:
    // the user asked to watch. Only the automatic start on scroll respects that setting.
    function userStarted() {
      userPaused = false;
      root.classList.add("rec--play");
    }

    function go(i, { autoplay = !paused } = {}) {
      i = Math.max(0, Math.min(chapters.length - 1, i));
      ended = false;
      if (autoplay) {
        setPaused(false);
        play(i);
      } else {
        setPaused(true);
        still(i);
      }
    }

    function toggle() {
      if (ended) {
        userStarted();
        return go(0, { autoplay: true });
      }
      if (paused) {
        userStarted();
        setPaused(false);
        if (!running) play(chapter); // nothing to resume yet: start from the current step
      } else {
        userPaused = true;
        setPaused(true);
      }
    }

    root.addEventListener("click", (e) => {
      const b = e.target.closest("[data-rec], [data-rec-go]");
      if (!b) return;
      if (b.dataset.recGo !== undefined) {
        userStarted();
        return go(Number(b.dataset.recGo), { autoplay: true });
      }
      const a = b.dataset.rec || "toggle";
      if (a === "toggle") return toggle();
      userStarted();
      if (a === "next") go(chapter + 1, { autoplay: true });
      else if (a === "prev") go(chapter - 1, { autoplay: true });
    });
    screen.addEventListener("click", toggle); // the big play icon is only a hint; the bar button is the control

    // Autoplay like a muted video: start when scrolled into view, pause when scrolled away.
    const io = new IntersectionObserver(
      ([entry]) => {
        if (userPaused || ended) return;
        if (entry.isIntersecting && entry.intersectionRatio > 0.45) {
          // Autoplay only when motion is welcome; once the user pressed play, resume freely.
          if (reduced() && !root.classList.contains("rec--play")) return;
          setPaused(false);
          if (!running) play(chapter);
        } else if (!entry.isIntersecting || entry.intersectionRatio < 0.2) setPaused(true);
      },
      { threshold: [0, 0.2, 0.45, 0.8] },
    );
    io.observe(screen);

    still(0);
    setPaused(true);

    return {
      go: (i) => {
        userStarted();
        go(i, { autoplay: true });
      },
      destroy() {
        token++;
        io.disconnect();
        ro.disconnect();
      },
    };
  }

  window.HackierWalk = { mount, _build: build };
})();
