# Hackier

Hackier researches how to register an OAuth app with a third-party provider (Notion, Box, Mercury…) and get it approved, then turns what it finds into a step-by-step guide. Every step cites the page it came from, and code checks the citations before you see them.

A guide has:

- **Steps**, grouped by where they happen: on the provider's website, in your code, then test and launch. Each step has its source, a quoted sentence from that source, the form fields that need a decision, and warnings for things you can't undo.
- **Code snippets** for code steps, in Python, TypeScript, Go, Java, C#, PHP and Ruby (plus cURL for plain HTTP calls).
- **Two agent prompts** to copy: one for a browser agent (Claude Cowork, ChatGPT agent…) to set up the app in the provider's console, one for a coding agent (Claude Code, Cursor, Codex) to add the OAuth code.
- **Support contacts**: support emails and a few support staff's public LinkedIn profiles.
- **A chat** that answers questions about the guide, searching the pages it was written from.

```
frontend/   React + TypeScript (Vite)       the single-page app
backend/    FastAPI + Pydantic AI           Exa search, Firecrawl, Kimi, Postgres (pgvector)
```

## Setup

### Requirements

- Python 3.13 or 3.14 (**not 3.15**: see [Limitations](#limitations)) and [uv](https://docs.astral.sh/uv/)
- Node.js 20+
- API keys: [Exa](https://dashboard.exa.ai), [Firecrawl](https://firecrawl.dev/app/api-keys), [Kimi](https://platform.kimi.ai)
- Postgres, optional but recommended. [Supabase](https://supabase.com/dashboard) works out of the box. pgvector is needed for the chat's page search.

### Run locally

```bash
cd backend
cp .env.example .env          # fill in EXA_API_KEY, FIRECRAWL_API_KEY, KIMI_API_KEY, DATABASE_URL
uv run fastapi dev            # http://localhost:8000 (API)

cd ../frontend
npm install
npm run dev                   # http://localhost:5173 (passes /api through to :8000)
```

Leave `VITE_API_URL` empty in `frontend/.env` when you work locally. With it empty, the dev server passes `/api` to port 8000. If you put a deployed URL there, local searches go to the deployed backend.

Without uv: `python -m venv .venv`, activate it, `pip install -r requirements.txt`, then `fastapi dev`.

### Run as one process

```bash
cd frontend && npm run build  # writes frontend/dist
cd ../backend && uv run fastapi run
```

When `frontend/dist` exists, the backend serves it too, so http://localhost:8000 is the whole app. Rebuild after any frontend change: port 8000 shows the last build, not your source.

### Check it's working

```bash
curl http://localhost:8000/api/health
# {"ok":true,"live":true,"missing":[],"model":"kimi-k3","search":"exa","scrape":"firecrawl","db":true}
```

| Field | `false` / non-empty means |
|---|---|
| `live` | A required key is not set. Searches are refused and the app shows its built-in Notion sample. |
| `missing` | The names of the unset keys. |
| `db` | `DATABASE_URL` is empty or unreachable. Guides still work but aren't saved or cached. |

`/api/health` only checks that the keys are set, not that they work. `/docs` lists every endpoint.

### Deploy

The backend and the frontend deploy separately.

**Backend on FastAPI Cloud** (or any host that runs `fastapi run`), from `backend/`:

- `pyproject.toml` names the app (`[tool.fastapi] entrypoint = "app.main:app"`), and `.python-version` pins Python 3.14.
- Set these environment variables on the host. `.env` is not deployed.
  - `EXA_API_KEY`, `FIRECRAWL_API_KEY`, `KIMI_API_KEY`
  - `DATABASE_URL`
  - `CORS_ORIGINS`: the frontend's address, as a **JSON list**: `["https://hackier.example.com"]`. A plain comma-separated value stops the backend from starting.

**Frontend on Vercel** (or any static host), from `frontend/`:

- Build with `npm run build` and serve `dist/`.
- Set `VITE_API_URL` to the backend's address, e.g. `https://hackier-agent.fastapicloud.dev`. It is fixed into the build, so redeploy after you change it.

If the browser console says "blocked by CORS policy", the frontend's address is missing from the backend's `CORS_ORIGINS`.

### Configuration

All backend settings are environment variables, or lines in `backend/.env`.

| Variable | Default | What it does |
|---|---|---|
| `EXA_API_KEY`, `FIRECRAWL_API_KEY`, `KIMI_API_KEY` | none | Required for live research |
| `DATABASE_URL` | empty | Postgres URL. Supabase: Connect → **Session pooler** URI (works on IPv4) |
| `CORS_ORIGINS` | `["http://localhost:5173"]` | Frontends allowed to call the API (JSON list) |
| `CACHE_DAYS` | `7` | A saved guide younger than this is served instead of researched again |
| `KIMI_MODEL` | `kimi-k3` | Model behind every agent |
| `KIMI_REASONING_EFFORT` | `medium` | `low`, `medium`, `high` or `max`, used when writing the guide |
| `KIMI_RPM`, `KIMI_CONCURRENCY` | `3`, `1` | Kimi requests per minute, and requests at once (match your tier) |
| `MAX_FOLLOWUP_SEARCHES` | `1` | Extra searches the research agent may run on top of the fixed plan |
| `FIRECRAWL_CONCURRENCY` | `8` | Pages Firecrawl reads at once (match your plan) |
| `PAGE_CHARS`, `TOTAL_CHARS` | `6000`, `90000` | Page text kept per page, and per guide |

## How a guide is made

1. **Identify** the product the developer means: 1 Exa search, then a typed agent picks between candidates.
2. **Check OAuth**: does the product let third-party apps use OAuth at all? This also starts the research searches in the background, so pages are often ready when research begins.
3. **Cache**: a saved guide for the same product younger than `CACHE_DAYS` is served instead.
4. **Gather**: 6 fixed Exa searches (setup, scopes, marketplace, review, changelog, community), official domains first. Exa returns page text; Firecrawl reads only the pages Exa returned too little text for.
5. **Write**: the research agent writes the guide from those pages. It streams to the browser as a draft while it's written, and may run up to `MAX_FOLLOWUP_SEARCHES` more searches for gaps.
6. **Verify**, with plain code, no model:
   - each step's quote must really be on its cited page, or the quote is dropped and the step is marked *uncertain*;
   - scope names must appear in the docs;
   - URLs in code snippets must appear in the docs, or be the guide's own OAuth endpoints;
   - the authorize and token endpoints must answer.
7. **Support contacts** are looked up while the guide is written (see below).
8. **Save**: the guide, every page read, and chunks of those pages with embeddings for the chat.

## Key decisions

**Only cite what was read.** The agent may only cite pages it was given or fetched itself. A validator removes any other URL, and the verify step checks every quoted sentence against its page. A guide that says "uncertain" is better than one that sounds sure and is wrong.

**Checks are code, not another model.** Quotes, scope names, snippet URLs and endpoints are checked with string matching and HTTP requests. A model asked to review a model's claims can invent agreement; a substring search can't.

**Exa finds pages, Firecrawl only fills gaps.** Exa's search returns page text, so most pages need no second fetch. Firecrawl renders JavaScript, so it reads the docs portals that build their pages in the browser. Using it only where Exa came back thin keeps cost and time down.

**Two hand-offs, website first.** The work is split into what happens on the provider's website (a person or a browser agent) and what happens in your code (a coding agent), with a prompt for each. The website comes first because it produces the client ID and redirect URI the code needs. The browser prompt stops before anything only you should do: legal terms, payment, identity checks, submitting for review.

**Research survives a dropped connection.** Proxies on hosting platforms cut long streams, and a guide takes minutes. A research job is shared per product and keeps running if the browser disconnects. The browser reconnects by itself and catches up on progress, instead of paying for the research twice. A failed job is never reused, so "Try again" really tries again.

**Streams over polling.** Every long job streams server-sent events: progress rows, the guide as a draft while it's written, then the result. Each Kimi request goes through a rate-limited transport that fits the account tier and shows each pause in the UI, so a wait doesn't look like a hang.

**Embeddings run locally.** The chat's page search uses a small embedding model (bge-small, 384 dimensions) running on the CPU through fastembed. That means no extra API key and no cost per call. It mixes vector search with Postgres full-text search, so exact terms (error codes, scope names) and paraphrases both match.

**Support emails are found first, guessed only if needed, and marked.** An address counts as found only if it appears on the provider's own pages and is at the provider's own domain. If fewer than 2 are found, common addresses (`support@`, `help@`) are added, but only at a domain that receives email (it has MX records). For LinkedIn support staff, a published address is used when there is one. Otherwise the address is built from their name and the company's email format, learned from published addresses or from email-format sites. Every guess is labelled as a guess in the UI, with the format used.

**Works without keys or a database.** Without keys, the app runs a demo with a built-in Notion guide. Without a database, research still works but nothing is cached or saved.

## Limitations

- **Guides are only as good as the provider's public docs.** Providers that put setup behind a login, a sales call or a partner form (Mercury, for example) get thinner guides, with more steps marked *uncertain* or "contact provider".
- **Code snippets are model-written.** Their URLs are checked against the docs, but the code itself isn't run or compiled. Read it before you use it, especially the token handling.
- **The OAuth check is about existence, not quality.** It says whether third-party OAuth exists; it doesn't judge whether the flow suits your use case.
- **Guessed emails can bounce.** They're checked for a mail-accepting domain, not a real mailbox. A guess is wrong when a company's staff use a mail domain other than its official one (Notion's staff, for example, use `makenotion.com`).
- **Support people are public profiles.** The provider doesn't vouch for them, and their job titles can be out of date.
- **Research is slow and paid.** A guide takes a few minutes, and costs about 6 Exa searches, a handful of Firecrawl reads and several Kimi requests. With 8 snippet languages per code step, more of that time goes to writing. Kimi's lower tiers (3 requests a minute) are the usual bottleneck.
- **Caching is per product name.** Two products with the same name and different websites can share a cached guide. "Research again" forces a new one.
- **Shared research jobs live in one process's memory.** Reconnecting to a running job works within one server instance. Behind several replicas, a reconnect that lands on another instance starts a new research.
- **Python 3.15 isn't supported yet.** `onnxruntime`, needed for the embeddings, has no 3.15 build, so `requires-python` is capped below 3.15.
- **The embedding model downloads on first use** (about 70 MB into `backend/.cache/fastembed`). That makes the first chat search slow, and it needs disk space on the host.
- **No accounts.** Saved guides are visible to anyone with the link, and the "recently researched" list is shared by everyone using the same backend.

## API

| Route | Returns |
|---|---|
| `GET /api/health` | `{ ok, live, missing, model, search, scrape, db }` |
| `POST /api/identify` `{ query }` | Stream: progress, then the matching product(s) |
| `POST /api/check` `{ product }` | Stream: progress, then whether the product offers OAuth |
| `POST /api/research` `{ product, refresh?, notes? }` | Stream: progress, `partial` drafts, then `{ id, created_at, cached, guide }` |
| `POST /api/chat` | Stream: the chat's answer about a guide |
| `GET /api/chat/history` | A browser session's earlier chat messages for a guide |
| `GET /api/suggest?q=` | Search-bar suggestions `[{ name, domain }]` |
| `GET /api/guides?limit=8` | Latest guide per product |
| `GET /api/guides/{id}` | One saved guide (share links are `/g/{id}`) |

## Project layout

### Backend (`backend/app/`)

| File | Role |
|---|---|
| `main.py` | Routes, streaming with shared reconnectable jobs, serves `frontend/dist` |
| `pipeline.py` | The identify, OAuth-check and research jobs |
| `agents.py` | The Pydantic AI agents (identify, OAuth check, research), the `search_docs` tool, the rules for writing guides |
| `verify.py` | Code checks on a finished guide: quotes, scopes, snippet URLs, endpoints |
| `support.py` | Support emails and support people, found or guessed |
| `chat.py`, `rag.py`, `embed.py` | The guide chat, retrieval over source pages, local embeddings |
| `draft.py` | Streams the guide as a draft while it's written |
| `schemas.py` | Pydantic models shared by the agents, the API and the database |
| `db.py` | Postgres tables and queries |
| `exa.py`, `firecrawl.py`, `suggest.py` | Search, page reading, search-bar suggestions |
| `config.py`, `ratelimit.py`, `progress.py`, `urls.py` | Settings, Kimi pacing, progress events, URL helpers |

### Frontend (`frontend/src/`)

| File | Role |
|---|---|
| `App.tsx` | View state, routing (`/g/:id`), the identify → check → research flow |
| `components/SearchView.tsx` | Search bar with suggestions, recent guides |
| `components/FlowView.tsx` | Product confirmation, live research progress, the "live research is off" notice |
| `components/ResultView.tsx` | The guide: grouped steps, support contacts, sources, export |
| `components/AgentPrompt.tsx` | The two agent prompts and their options; screen recordings of provider consoles |
| `components/CodeTabs.tsx` | Code snippets with language tabs |
| `components/GuideChat.tsx` | The chat |
| `lib/api.ts` | Backend calls, stream parsing, automatic reconnect, demo mode |
| `lib/guide.ts` | Cleaning up guide JSON from the server, Markdown export |
| `lib/agentPrompt.ts`, `templates/*.md` | Builds the two agent prompts from a guide |

### Database

Tables are created on first start, with row-level security turned on and no policies, so Supabase's public API can't read them; only the backend can.

| Table | Holds |
|---|---|
| `providers` | One row per product |
| `guides` | Every guide, as JSON, with model, duration and pages read |
| `sources` | Every page read, by URL, with its text |
| `guide_sources` | Which pages each guide was written from, and whether it cites them |
| `source_chunks` | Page text in chunks, with embeddings and full-text indexes, for the chat |
| `chat_messages` | Chat history per guide and browser session |
