# Hackier

Hackier researches how to register an OAuth app with a third-party provider (Notion, Slack, Gmail…) and get it approved. It turns what it finds into a step-by-step guide that cites its sources. It covers the provider side only, not your OAuth code.

```
frontend/   React + TypeScript (Vite)          the single-page app
backend/    FastAPI + Pydantic AI agents        Exa search, Firecrawl, Kimi, Supabase Postgres
```

## Run (development)

Create a Supabase project (https://supabase.com/dashboard), then:

```bash
cd backend
cp .env.example .env                       # add EXA_API_KEY, FIRECRAWL_API_KEY, KIMI_API_KEY and DATABASE_URL
uv run uvicorn app.main:app --reload --port 8000

cd ../frontend
npm install
npm run dev                                # http://localhost:5173 (proxies /api to :8000)
```

Without uv, use pip: `python -m venv .venv`, activate it, `pip install -r requirements.txt`, then `uvicorn app.main:app --reload --port 8000`. After adding a dependency with `uv add`, regenerate the file with `uv export --format requirements-txt --no-hashes --no-dev --no-emit-project -o requirements.txt`.

Without keys, or with the backend stopped, the app runs in **demo mode** with the bundled Notion sample.

## Run (one process)

```bash
cd frontend && npm run build               # writes frontend/dist
cd ../backend && uv run uvicorn app.main:app --port 8000
```

When `frontend/dist` exists, FastAPI serves it, so http://localhost:8000 is the whole app.

## How a guide is made

1. **Identify** (`POST /api/identify`): 1 Exa search, then `identify_agent` (Pydantic AI, typed `IdentifyResult`) picks the product. Picking a known provider in the search bar skips this.
2. **Cache check**: a guide for the same provider younger than `CACHE_DAYS` (7) is loaded from Postgres instead of researched again. "Research again" forces a new run.
3. **Gather** (`POST /api/research`): 6 fixed Exa searches (setup, scopes, marketplace, review, changelog on the provider's own domains, plus one community search) find the pages. Exa returns URLs only. The URLs are deduplicated, official first, then **Firecrawl** reads each one as markdown (it renders JavaScript, so client-side docs portals work). Pages that fail to load are skipped. Text is capped at 6k characters per page and ~90k in total.
4. **Write**: `research_agent` (Pydantic AI, output type `Guide`) writes the guide from those pages. It has one tool, `search_docs` (Exa search, then Firecrawl reads the new pages), for gaps, capped at `MAX_FOLLOWUP_SEARCHES` (2). An output validator removes any cited URL the agent did not actually read and marks that claim *uncertain*.
5. **Save**: the guide, its provider and every page read go to Postgres.

Both endpoints stream progress as server-sent events. Every Kimi request goes through a rate-limited HTTP transport (`KIMI_RPM`, `KIMI_CONCURRENCY`) that fits Kimi's Tier 0 limits and shows each pause in the UI. A typical guide costs 6 Exa searches, about 15-19 Firecrawl scrapes (one per unique page) and 1 Kimi request.

## Backend files

| File | Role |
|---|---|
| `app/main.py` | FastAPI routes, SSE streaming, serves `frontend/dist` |
| `app/agents.py` | The two Pydantic AI agents, the `search_docs` tool and the source-checking validator |
| `app/pipeline.py` | Identify and research jobs: cache check, Exa plan, agent run, save |
| `app/schemas.py` | Pydantic models: `Guide`, `Product`, `IdentifyResult`, API shapes |
| `app/db.py` | SQLAlchemy models and queries |
| `app/exa.py` | Exa client: search only, returns URLs (plus short snippets for the identify step) |
| `app/firecrawl.py` | Firecrawl client: reads each page Exa found as markdown |
| `app/ratelimit.py`, `app/progress.py`, `app/urls.py` | Kimi pacing, progress events, URL helpers |

## Database

| Table | Holds |
|---|---|
| `providers` | One row per product (by slug of its name) |
| `guides` | Every guide, full JSON in a `jsonb` column, plus model, difficulty, pages read, follow-up searches, duration |
| `sources` | Every page Firecrawl read, deduplicated by URL, with its text |
| `guide_sources` | Which pages each guide was written from, official or community, and whether the guide cites it |

The database is Supabase Postgres. For `DATABASE_URL`, use the **Session pooler** connection string from the dashboard (Connect → Session pooler): it works on IPv4 networks, unlike the direct connection. The transaction pooler (port 6543) also works; the backend turns off prepared-statement caching for it. SSL is turned on automatically.

Tables are created on startup, with row-level security enabled and no policies. Supabase's REST API therefore cannot read or write them with the public anon key; only the backend, which connects as the table owner, can. Any other Postgres URL (Neon, local) works too. If `DATABASE_URL` is empty or the database is unreachable, the app still works but nothing is saved: the health check reports `db: false`.

## API

| Route | Returns |
|---|---|
| `GET /api/health` | `{ live, model, search, scrape, db }` |
| `POST /api/identify` `{ query }` | SSE, then `IdentifyResult` |
| `POST /api/research` `{ product, refresh? }` | SSE, then `{ id, created_at, cached, guide }` |
| `GET /api/suggest?q=…` | Live search-bar suggestions `[{ name, domain }]` from an Exa fast web search for "<query> official website", one result per company, sites like GitHub or LinkedIn left out (cached in memory, empty on failure or without `EXA_API_KEY`) |
| `GET /api/guides?limit=8` | Latest guide per provider |
| `GET /api/guides/{id}` | One saved guide (share links are `/g/{id}`) |

## Frontend files

| File | Role |
|---|---|
| `src/App.tsx` | View state, routing (`/g/:id`, `#g=` links), identify and research flows |
| `src/components/SearchView.tsx` | Hero, search combobox with suggestions, recently researched guides |
| `src/components/FlowView.tsx` | Onboarding frame, product confirmation, live research progress |
| `src/components/ResultView.tsx` | The guide: summary, steps with the player, tabs, sources, export |
| `src/lib/api.ts` | Backend calls and SSE parsing; the demo-mode mock |
| `src/lib/guide.ts` | Normalizing guide JSON, Markdown export, share-link encoding |
| `src/lib/walkthroughs.js` | The animated step player, unchanged from the original app |
| `src/styles.css` | The original stylesheet, plus a few additions at the end |
| `public/logo.svg` | The logo (white). The header paints it in the text colour, so it shows in both themes |
| `public/favicon.svg` | Tab icon: the logo in dark ink, or white when the browser is in dark mode |
| `public/apple-touch-icon.png` | 180px icon for iOS home screens. The source logo files are in `assets/` |
