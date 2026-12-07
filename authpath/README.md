# AuthPath

Tells a developer exactly how to create, and get approval for, an OAuth app with any third-party product. It covers the provider side: developer console, form fields, redirect rules, scopes and review. It does not write your OAuth code.

Type a product, confirm it's the right one, watch the research run as a live checklist, and get a step-by-step guide where every claim links to its source and carries a confidence level.

```
index.html, styles.css, app.js   the whole front end: vanilla JS, no build step
api/identify.js                  POST: which product did you mean?
api/research.js                  POST: research it, streamed as server-sent events
api/health.js                    GET: which keys are configured (never their values)
api/_lib/                        agent loop, schema, link checks, Exa/Context7 clients
guides/*.json                    hand-checked seed guides (notion, gmail, github)
scripts/                         local dev server, seed link checker, tests
```

## Setup

Requires Node 20.3 or later.

```bash
cd authpath
npm install
cp .env.example .env      # then fill in the keys
```

| Variable | Needed for | Where to get it |
|---|---|---|
| `ANTHROPIC_API_KEY` | Writing guides (Claude) | console.anthropic.com → API keys |
| `EXA_API_KEY` | Search and page contents | dashboard.exa.ai |
| `CONTEXT7_API_KEY` | Optional: higher Context7 rate limits | context7.com/dashboard |
| `AUTHPATH_MODEL` | Optional: defaults to `claude-sonnet-5-5` | |
| `RESEARCH_BUDGET_MS` | Optional: research time budget, default 210000 | |

Keys are only read on the server. `.env` is git-ignored; never commit it.

## Run locally

```bash
npm run dev               # http://localhost:3000
```

`scripts/dev.mjs` serves the static files and routes `/api/<name>` to `api/<name>.js`, the same way Vercel does, so no Vercel CLI or login is needed. Without keys the app runs in demo mode: the three hand-checked guides work, and live research says which key is missing.

```bash
npm test                  # offline: schema, link logic, agent loop with a fake Claude, dev server
npm run verify-seeds      # re-validate the seed guides and re-check every link (needs network)
```

## Deploy to Vercel

1. Import the repository in Vercel and set the **Root Directory** to `authpath`. Framework preset: **Other**. There is no build command.
2. Add `ANTHROPIC_API_KEY` and `EXA_API_KEY` (and optionally `CONTEXT7_API_KEY`) under Settings → Environment Variables.
3. Deploy. `vercel.json` gives `/api/research` up to 300 seconds, which needs a plan whose function limit allows it; research is budgeted to finish in about 210 seconds, plus link checks.

Or from the CLI: `cd authpath && vercel deploy`.

## How a guide is made

1. **Identify** (`/api/identify`): one Exa search, then one Claude call with a strict JSON schema names the product, or 2–3 candidates if it's ambiguous. Only domains that came back from the search are kept.
2. **Research** (`/api/research`, SSE): Claude (`claude-sonnet-5-5`) runs a tool loop with three tools:
   - `search_web`: Exa search, optionally limited to domains or to the last 12 months
   - `read_page`: fetches the URL live and follows redirects, then reads its text through Exa (falling back to the raw page). Pages that 404, are "page not found" in disguise, or are empty JavaScript shells are refused.
   - `context7_docs`: Context7 snippets for API reference details
   Each call carries a purpose, which drives the live checklist: auth type, official docs, changelogs, manifests, Context7, forums.
3. **Validate**: the reply is checked against the schema in `api/_lib/schema.js`. If it fails, Claude gets the exact list of problems once; if the repair also fails, the request fails with a clear message.
4. **Verify** (`api/_lib/finalize.js`, deterministic, no model):
   - every cited URL is fetched, and moved links are rewritten to their final address
   - claims whose sources are broken, or weren't read during the research, drop to `inferred`
   - sources older than 12 months are flagged
5. **Share**: the guide is saved in the browser and can be shared as a link that carries the whole guide, compressed, in the URL hash (`#g=…`). Nothing is stored on a server.

## Key product decisions

- **Every claim is sourced or flagged.** Confidence is `official`, `community` or `inferred`. Missing facts read "Unknown, contact the provider", go into `unknowns`, and feed a draft email to the provider.
- **Trust is enforced in code, not only in the prompt.** The model is told to cite only pages it read; `finalize.js` checks that it did and downgrades what it can't back.
- **Tri-state answers.** Fields like "localhost allowed" or "editable later" are `yes | no | unknown`, so an honest unknown never becomes a guessed boolean.
- **Agent or human, per step.** Each step says whether a script or browser agent could do it, or it needs a person (sign-in, legal acceptance, payment, judgement), and why.
- **No self-serve OAuth is a valid answer.** The guide says so up front instead of forcing steps.
- **Links, not a database.** Share links carry the guide itself, so there's no storage to run or secure. A guide is about 5 KB of URL.
- **Refusals fall back.** Claude requests use server-side fallbacks (`fallbacks: "default"`), so a refused request is retried on Anthropic's recommended model instead of failing.

Schema changes from the original brief: `auth_model` and `difficulty` are objects (they carry sources and a reason), and `redirect_uri_rules` was added alongside `localhost` to hold the HTTPS, loopback, wildcard and exact-match rules.

## Hand-checked vs generated

| | Hand-checked (`guides/*.json`) | Generated |
|---|---|---|
| Who wrote it | A person, from the providers' current docs | Claude, from pages it read during the run |
| Banner | Green "Hand-checked guide" | Blue "Generated from live sources" |
| `last_verified` | When a person last checked it | When it was generated |
| Links | Re-checked by `npm run verify-seeds` | Checked once, at generation |

The seeds were checked on 2026-12-06. They're worth re-checking when a provider ships changes: Notion moved its developer portal and rate limits in 2026, and GitHub requires expiring tokens for apps registered from January 5, 2027.

## Limitations

- **Research quality depends on public docs.** Steps behind a login, such as the exact console screens, can only be described as far as the docs describe them.
- **Freshness depends on dates.** Many docs pages have no publish date, so "stale" can only be flagged when a date exists.
- **Link checks prove a page loads, not that it still says the same thing.** Bot protection (403/429) counts as "loads".
- **Generated guides cost money.** Expect roughly 15–25 tool calls per guide, and 1–3 minutes.
- **Share links can be long.** Some chat apps cut very long URLs.
- **Local history is per browser.** "Generated in this browser" lives in localStorage.

## Next steps

- **Docs-change watcher:** re-run link checks and diff the cited pages on a schedule; flag guides whose sources changed.
- **Browser agent for console steps:** steps tagged `agent` are candidates for automation, starting with form filling once a person has signed in.
- **Dynamic client registration:** for providers that support RFC 7591 (OAuth Dynamic Client Registration), detect it and skip the console entirely.
- **Community sources at scale:** add GitHub Issues and Stack Overflow search as first-class tools for the "common issues" section.
- **Saved guides:** an optional server store with short share links, for guides too large for a URL.
