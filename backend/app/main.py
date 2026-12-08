"""Hackier API.

POST /api/identify   SSE: progress events, then `result` (IdentifyResult) or `error`
POST /api/check      SSE: progress events, then `result` (OAuthCheck): does the product offer OAuth?
POST /api/research   SSE: progress events, `partial` (the guide as it is written), then `result` (SavedGuide) or `error`
GET  /api/guides     latest saved guide per provider
POST /api/guides/lookup the saved guide for a product, or null
GET  /api/guides/:id one saved guide (share links)
GET  /api/health     live mode, model, database status

If ../frontend/dist exists (after `npm run build`), it is served too, so one process runs the whole app.
"""

import asyncio
import json
import logging
import os

os.environ.setdefault("PYDANTIC_AI_NO_BANNER", "1")
from collections.abc import AsyncIterator, Awaitable, Callable
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any
from uuid import UUID

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, StreamingResponse
from pydantic import BaseModel
from pydantic_ai.exceptions import AgentRunError, ModelHTTPError, UnexpectedModelBehavior, UsageLimitExceeded

from . import chat, db, exa, firecrawl, pipeline, rag, suggest
from .config import BACKEND_DIR, get_settings
from .progress import set_emitter
from .schemas import CheckRequest, GuideListItem, IdentifyRequest, ResearchRequest, SavedGuide

logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")
log = logging.getLogger("hackier")
settings = get_settings()


@asynccontextmanager
async def lifespan(_: FastAPI):
    ok = await db.init()
    log.info("Postgres: %s", "connected" if ok else "unavailable (guides will not be saved)")
    if ok:
        db.warm_recent()
        log.info("pgvector search for the guide chat: %s", "on" if await rag.ensure_schema() else "off")
        await rag.purge_old()
    log.info(
        "Live mode: Exa + Firecrawl + Kimi %s (max %s requests/min)" if settings.has_keys else "Demo mode: set %s in backend/.env",
        *((settings.kimi_model, settings.kimi_rpm) if settings.has_keys else (settings.missing_keys,)),
    )
    yield
    await exa.close()
    await suggest.close()
    await firecrawl.close()
    await db.close()


app = FastAPI(title="Hackier", lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=settings.cors_origins, allow_methods=["GET", "POST"], allow_headers=["*"])


# ---------------------------------------------------------------- SSE


def friendly(e: BaseException) -> str:
    if isinstance(e, pipeline.UserError | exa.ExaError | firecrawl.FirecrawlError):
        return str(e)
    if isinstance(e, ModelHTTPError):
        return f"Kimi {e.status_code}: {e.body if isinstance(e.body, str) else json.dumps(e.body)[:300]}"
    if isinstance(e, UsageLimitExceeded):
        return "The agent used up its request budget before finishing. Please try again."
    if isinstance(e, UnexpectedModelBehavior | AgentRunError):
        return f"Kimi returned something unusable ({e}). Please try again."
    return "Research failed unexpectedly. Check the server log."


class Job:
    """One running job and the streams following it.

    Its events are kept (the latest draft only), so a stream that joins late, such as a browser
    reconnecting after a proxy dropped it, replays them and then follows along.
    """

    def __init__(self) -> None:
        self.history: list[tuple[str, Any]] = []
        self.subscribers: set[asyncio.Queue[tuple[str, Any]]] = set()
        self.task: asyncio.Task[None] | None = None
        self.failed = False

    def emit(self, event: str, data: Any) -> None:
        if event == "partial":  # each draft replaces the last: replaying them all would only waste bytes
            self.history = [h for h in self.history if h[0] != "partial"]
        self.history.append((event, data))
        for q in self.subscribers:
            q.put_nowait((event, data))

    def start(self, job: Callable[[], Awaitable[BaseModel]]) -> None:
        async def run() -> None:
            set_emitter(self.emit)  # the task has its own context copy, so this stays per job
            try:
                result = await job()
                self.emit("result", result.model_dump(mode="json"))
            except asyncio.CancelledError:
                raise
            except Exception as e:  # noqa: BLE001
                log.exception("Job failed")
                self.failed = True
                self.emit("error", {"message": friendly(e)})
            finally:
                self.emit("__end__", None)

        self.task = asyncio.create_task(run())


# Shared jobs by key. A finished one stays this long, so a stream that dropped just before the end
# still gets the result on reconnecting (and without a database there is nothing else to fall back on).
_jobs: dict[str, Job] = {}
KEEP_FINISHED_S = 600


def _forget_later(key: str, job: Job) -> None:
    async def later() -> None:
        await asyncio.sleep(KEEP_FINISHED_S)
        if _jobs.get(key) is job:
            del _jobs[key]

    asyncio.create_task(later())


def sse(job: Callable[[], Awaitable[BaseModel]], *, key: str | None = None, fresh: bool = False) -> StreamingResponse:
    """Run `job` in a task and stream its progress.

    Without `key`, closing the connection cancels the job. With `key`, the job is shared and outlives
    the connection: a request with the same key joins the running (or just finished) job instead of
    starting another, so a dropped stream can reconnect without paying for the work twice.
    A failed job is never joined (trying again must try again), and `fresh` joins only a job still running.
    """
    shared = _jobs.get(key) if key else None
    if shared and (shared.failed or (fresh and shared.task and shared.task.done())):
        shared = None
    if shared is None:
        shared = Job()
        shared.start(job)
        if key:
            _jobs[key] = shared
            shared.task.add_done_callback(lambda _t, k=key, j=shared: _forget_later(k, j))  # type: ignore[union-attr]

    async def stream() -> AsyncIterator[str]:
        queue: asyncio.Queue[tuple[str, Any]] = asyncio.Queue()
        for item in shared.history:  # catch up first; no await in between, so nothing is missed
            queue.put_nowait(item)
        shared.subscribers.add(queue)
        try:
            while True:
                try:
                    event, data = await asyncio.wait_for(queue.get(), timeout=15)
                except TimeoutError:
                    yield ": keep-alive\n\n"
                    continue
                if event == "__end__":
                    break
                yield f"event: {event}\ndata: {json.dumps(data, ensure_ascii=False)}\n\n"
        finally:
            shared.subscribers.discard(queue)
            if not key and shared.task:
                shared.task.cancel()

    return StreamingResponse(stream(), media_type="text/event-stream", headers={"Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no"})


def require_keys() -> None:
    if not settings.has_keys:
        raise HTTPException(503, f"{settings.missing_keys} not configured on the server.")


# ---------------------------------------------------------------- routes


@app.exception_handler(HTTPException)
async def http_error(_, exc: HTTPException):
    return JSONResponse({"error": exc.detail}, status_code=exc.status_code)


@app.get("/api/health")
async def health() -> dict:
    return {
        "ok": True,
        "live": settings.has_keys,
        "missing": settings.missing_key_names,  # names of unset keys, so the UI can say which to add
        "model": settings.kimi_model,
        "search": "exa",
        "scrape": "firecrawl",
        "db": db.available(),
    }


@app.post("/api/identify")
async def identify(body: IdentifyRequest) -> StreamingResponse:
    require_keys()
    return sse(lambda: pipeline.identify(body.query.strip()))


@app.post("/api/check")
async def check(body: CheckRequest) -> StreamingResponse:
    require_keys()
    return sse(lambda: pipeline.check_oauth(body.product))


@app.post("/api/research")
async def research(body: ResearchRequest) -> StreamingResponse:
    require_keys()
    p = body.product
    # The same product (and question) shares one job: a reconnect follows it instead of starting over.
    key = json.dumps(["research", p.name.strip().lower(), p.website.strip().lower(), body.notes.strip()])
    return sse(lambda: pipeline.research(p, refresh=body.refresh, notes=body.notes), key=key, fresh=body.refresh)


@app.get("/api/suggest")
async def suggestions(q: str = "") -> list[suggest.Suggestion]:
    """Products matching what the user is typing (no API keys needed)."""
    return await suggest.suggest(q)


@app.post("/api/chat")
async def chat_route(body: chat.ChatRequest) -> StreamingResponse:
    """SSE: progress rows (searches), `delta` (the answer as it is written), then `result` (ChatAnswer) or `error`."""
    require_keys()
    if not body.guide_id and not body.guide:
        raise HTTPException(400, "Send guide_id or guide.")
    return sse(lambda: chat.answer(body))


@app.get("/api/chat/history")
async def chat_history(guide_id: UUID, session_id: str) -> list[dict]:
    rows = await rag.history(guide_id, session_id)
    return [{"role": r.role, "content": r.content, "sources": r.sources} for r in rows]


@app.get("/api/guides")
async def list_guides(limit: int = 8) -> list[GuideListItem]:
    return await db.recent_guides(min(max(limit, 1), 50))


@app.post("/api/guides/lookup")
async def lookup_guide(body: CheckRequest) -> SavedGuide | None:
    """The saved guide for this product, if one is recent enough to reuse; null otherwise."""
    return await db.latest_guide(body.product, settings.cache_days)


@app.get("/api/guides/{guide_id}")
async def get_guide(guide_id: UUID) -> SavedGuide:
    saved = await db.get_guide(guide_id)
    if not saved:
        raise HTTPException(404, "Guide not found.")
    return saved


# ---------------------------------------------------------------- built frontend (production)

DIST = (BACKEND_DIR.parent / "frontend" / "dist").resolve()
if DIST.is_dir():

    @app.get("/{path:path}", include_in_schema=False)
    async def spa(path: str):
        if path.startswith("api/"):
            raise HTTPException(404, "Not found.")
        file = (DIST / path).resolve()
        if path and file.is_file() and file.is_relative_to(DIST):
            return FileResponse(file)
        return FileResponse(DIST / "index.html")
