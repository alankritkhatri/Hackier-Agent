# Hackier

- **Live:** https://hackier.alankrit.dev
- **Repo:** https://github.com/alankritkhatri/Hackier-Agent
- **Ready-made guides:** https://hackier.alankrit.dev/guides
- **Time per new guide:** about 3–5 minutes. Rate limits on Kimi, Exa and Firecrawl add to it; higher plans would cut that down.
- If by any chance live guide generation or anything fails then press try again it will continue from there

Hackier researches how to register an OAuth app with a third-party provider (Notion, Box, Mercury…) and get it approved, then turns what it finds into a step-by-step guide. Every step cites the page it came from, and code checks the citations before you see them.

A guide has:

- **Steps**, grouped by where they happen: on the provider's website, in your code, then test and launch. Each step has its source, a quoted sentence from that source, the form fields that need a decision, and warnings for things you can't undo.
- **Two agent prompts for agent setup** to copy: one for a browser agent (Claude Cowork, ChatGPT agent…) to set up the app in the provider's console, one for a coding agent (Claude Code, Cursor, Codex) to add the OAuth code.
- **Manual setup stteps**, grouped by where they happen: on the provider's website, in your code, then test and launch. Each step has its source, a quoted sentence from that source, the form fields that need a decision, and warnings for things you can't undo.
- **Code snippets** for code steps, in Python, TypeScript, Go, Java, C#, PHP and Ruby (plus cURL for plain HTTP calls).
- **Support contacts**: support emails and a few support staff's public LinkedIn profiles.
- **support chatbot** that answers questions about the guide, searching the pages it was written from.

## Key decisions

- I gave both options to set up the OAuth app end to end: manually, and also via two agent prompts, one for code setup and another for platform setup via a Claude Cowork/ChatGPT work session.
- Used Exa for search, Firecrawl for scraping and Kimi K3 for reasoning and summarisation.
- Created a screen recording GIF of the platform for the Notion & Github guide, as an exact setup reference. Doing this for all apps that too realtime would be hard, but possible.
- I decided to ask the user if there is something particular they are looking for or somewhere where they are stuck before starting a new research guide
- I set up an OAuth app for GitHub and Notion myself before starting the project, to understand the pain points, use cases and problem statements.
- Built a chatbot as well, to help if anyone is stuck at some step or has particular questions about the whole guide.
- Researched support emails and key support people, with their LinkedIn profiles and emails, and a draft email for faster access to support.
- Setup steps in agent research pipeline to check if some key deatils have updated recently which arent documented widely
- Generated setup flow diagram for better readability and top down view of the process

## Limitations

- Research is slow and paid. A guide takes 3–6 minutes to generate and costs Exa searches, Firecrawl reads and several Kimi requests. Rate limiting makes this process slow, but it can be solved via plan upgrades.
- Guides are only as good as the provider's public docs. Providers that put setup behind a login, a sales call or a partner form (Mercury, for example) get thinner guides, with more steps marked uncertain.

## How an agent builds the guide

<details>
<summary><b>8 steps, from search to saved guide</b></summary>

1. **Identify** the product the developer means: 1 Exa search, then a typed agent picks between candidates.
2. **Check OAuth**: does the product let third-party apps use OAuth at all? This also starts the research searches in the background, so pages are often ready when research begins.
3. **Cache**: a saved guide for the same product younger than `CACHE_DAYS` is served instead.
4. **Gather**: 6 fixed Exa searches (setup, scopes, marketplace, review, changelog, community), official domains first. Exa returns page text; Firecrawl reads only the pages Exa returned too little text for.
5. **Write**: the research agent writes the guide from those pages. It streams to the browser as a draft while it's written, and may run up to `MAX_FOLLOWUP_SEARCHES` more searches for gaps.
6. **Verify**, with plain code, no model:
   - each step's quote must really be on its cited page, or the quote is dropped and the step is marked _uncertain_;
   - scope names must appear in the docs;
   - URLs in code snippets must appear in the docs, or be the guide's own OAuth endpoints;
   - the authorize and token endpoints must answer.
7. **Support contacts** are looked up while the guide is written (see below).
8. **Save**: the guide, every page read, and chunks of those pages with embeddings for the chat.

</details>

## Setup

<details>
<summary><b>Requirements</b></summary>

```
frontend/   React + TypeScript (Vite)       the single-page app
backend/    FastAPI + Pydantic AI           Exa search, Firecrawl, Kimi, Postgres (pgvector)
```

- Python 3.13 or 3.14 (**not 3.15**: see [Limitations](#limitations)) and [uv](https://docs.astral.sh/uv/)
- Node.js 20+
- API keys: [Exa](https://dashboard.exa.ai), [Firecrawl](https://firecrawl.dev/app/api-keys), [Kimi](https://platform.kimi.ai)
- Postgres, optional but recommended. [Supabase](https://supabase.com/dashboard) works out of the box. pgvector is needed for the chat's page search.

</details>

<details>
<summary><b>Run locally</b></summary>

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

<summary><b>Check it's working</b></summary>

```bash
curl http://localhost:8000/api/health
# {"ok":true,"live":true,"missing":[],"model":"kimi-k3","search":"exa","scrape":"firecrawl","db":true}
```

<details>
<summary><b>Backend</b> (<code>backend/app/</code>)</summary>

| File                                                  | Role                                                                                                           |
| ----------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `main.py`                                             | Routes, streaming with shared reconnectable jobs, serves `frontend/dist`                                       |
| `pipeline.py`                                         | The identify, OAuth-check and research jobs                                                                    |
| `agents.py`                                           | The Pydantic AI agents (identify, OAuth check, research), the `search_docs` tool, the rules for writing guides |
| `verify.py`                                           | Code checks on a finished guide: quotes, scopes, snippet URLs, endpoints                                       |
| `support.py`                                          | Support emails and support people, found or guessed                                                            |
| `chat.py`, `rag.py`, `embed.py`                       | The guide chat, retrieval over source pages, local embeddings                                                  |
| `draft.py`                                            | Streams the guide as a draft while it's written                                                                |
| `schemas.py`                                          | Pydantic models shared by the agents, the API and the database                                                 |
| `db.py`                                               | Postgres tables and queries                                                                                    |
| `exa.py`, `firecrawl.py`, `suggest.py`                | Search, page reading, search-bar suggestions                                                                   |
| `config.py`, `ratelimit.py`, `progress.py`, `urls.py` | Settings, Kimi pacing, progress events, URL helpers                                                            |

</details>

<details>
<summary><b>Frontend</b> (<code>frontend/src/</code>)</summary>

| File                                   | Role                                                                            |
| -------------------------------------- | ------------------------------------------------------------------------------- |
| `App.tsx`                              | View state, routing (`/g/:id`), the identify → check → research flow            |
| `components/SearchView.tsx`            | Search bar with suggestions, recent guides                                      |
| `components/FlowView.tsx`              | Product confirmation, live research progress, the "live research is off" notice |
| `components/ResultView.tsx`            | The guide: grouped steps, support contacts, sources, export                     |
| `components/AgentPrompt.tsx`           | The two agent prompts and their options; screen recordings of provider consoles |
| `components/CodeTabs.tsx`              | Code snippets with language tabs                                                |
| `components/GuideChat.tsx`             | The chat                                                                        |
| `lib/api.ts`                           | Backend calls, stream parsing, automatic reconnect, demo mode                   |
| `lib/guide.ts`                         | Cleaning up guide JSON from the server, Markdown export                         |
| `lib/agentPrompt.ts`, `templates/*.md` | Builds the two agent prompts from a guide                                       |

</details>

<details>
<summary><b>Database</b></summary>

Tables are created on first start, with row-level security turned on and no policies, so Supabase's public API can't read them; only the backend can.

| Table           | Holds                                                                    |
| --------------- | ------------------------------------------------------------------------ |
| `providers`     | One row per product                                                      |
| `guides`        | Every guide, as JSON, with model, duration and pages read                |
| `sources`       | Every page read, by URL, with its text                                   |
| `guide_sources` | Which pages each guide was written from, and whether it cites them       |
| `source_chunks` | Page text in chunks, with embeddings and full-text indexes, for the chat |
| `chat_messages` | Chat history per guide and browser session                               |

</details>
</details>
