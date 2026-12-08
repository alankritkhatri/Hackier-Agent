"""Retrieval over the pages a guide was written from, and the chat's storage.

Pages (the `sources` table) are split into ~1,200-character chunks with some overlap, embedded locally
(app/embed.py) and stored in `source_chunks` with a pgvector column and a full-text column. A search runs
both and merges them by reciprocal rank fusion, so exact terms (error codes, scope names, UI labels) and
paraphrases ("users keep getting logged out" ~ "token revoked") both find their chunk.

Chunks are made when a guide is saved, and lazily for older guides on their first chat question. A page
whose text changed (it is re-read by a newer guide) is re-chunked.
"""

import hashlib
import json
import logging
import re
import uuid
from dataclasses import dataclass
from datetime import timedelta

from sqlalchemy import delete, select, text

from . import db, embed
from .db import ChatMessageRow, GuideSourceRow, SourceRow, now

log = logging.getLogger(__name__)

CHUNK = 1200
OVERLAP = 150
MAX_CHUNKS_PER_PAGE = 60
RETENTION_DAYS = 30

enabled = False  # set by ensure_schema(); without pgvector the chat still works from the guide alone

SCHEMA = [
    "CREATE EXTENSION IF NOT EXISTS vector",
    f"""CREATE TABLE IF NOT EXISTS source_chunks (
        id bigserial PRIMARY KEY,
        source_id integer NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
        idx integer NOT NULL,
        content_hash text NOT NULL,
        text text NOT NULL,
        embedding vector({embed.DIM}) NOT NULL,
        tsv tsvector GENERATED ALWAYS AS (to_tsvector('english', text)) STORED,
        UNIQUE (source_id, idx)
    )""",
    "CREATE INDEX IF NOT EXISTS source_chunks_tsv ON source_chunks USING gin (tsv)",
    "CREATE INDEX IF NOT EXISTS source_chunks_embedding ON source_chunks USING hnsw (embedding vector_cosine_ops)",
    "ALTER TABLE source_chunks ENABLE ROW LEVEL SECURITY",
]


async def ensure_schema() -> bool:
    global enabled
    if db.engine is None:
        return False
    try:
        async with db.engine.begin() as conn:
            for stmt in SCHEMA:
                await conn.execute(text(stmt))
        enabled = True
    except Exception as e:  # noqa: BLE001
        log.error("pgvector unavailable, the chat will answer from the guide only: %s", e)
        enabled = False
    return enabled


# ---------------------------------------------------------------- chunking + indexing


def chunks(body: str) -> list[str]:
    """Paragraph-aware chunks of about CHUNK characters, each overlapping the previous by OVERLAP."""
    paras = [p.strip() for p in re.split(r"\n\s*\n", body or "") if p.strip()]
    out: list[str] = []
    cur = ""
    for p in paras:
        while len(p) > CHUNK:  # a very long paragraph is cut on its own
            out.append(p[:CHUNK])
            p = p[CHUNK - OVERLAP :]
        if cur and len(cur) + len(p) + 2 > CHUNK:
            out.append(cur)
            cur = cur[-OVERLAP:] + "\n\n" + p
        else:
            cur = f"{cur}\n\n{p}" if cur else p
    if cur.strip():
        out.append(cur)
    return out[:MAX_CHUNKS_PER_PAGE]


def _hash(s: str) -> str:
    return hashlib.sha256(s.encode("utf-8", "ignore")).hexdigest()[:32]


async def index_guide(guide_id: uuid.UUID) -> int:
    """Chunk and embed every page of a guide that isn't indexed yet (or changed). Returns chunks written."""
    if not enabled or db.Session is None:
        return 0
    async with db.Session() as s:
        rows = (
            await s.execute(
                select(SourceRow.id, SourceRow.content)
                .join(GuideSourceRow, GuideSourceRow.source_id == SourceRow.id)
                .where(GuideSourceRow.guide_id == guide_id)
            )
        ).all()
        have = dict(
            (await s.execute(text("SELECT source_id, min(content_hash) FROM source_chunks WHERE source_id = ANY(:ids) GROUP BY source_id"), {"ids": [r.id for r in rows]})).all()
        ) if rows else {}
    written = 0
    for source_id, content in rows:
        h = _hash(content or "")
        if have.get(source_id) == h:
            continue
        parts = chunks(content or "")
        vectors = await embed.passages(parts)
        async with db.Session() as s, s.begin():
            await s.execute(text("DELETE FROM source_chunks WHERE source_id = :sid"), {"sid": source_id})
            for i, (t, v) in enumerate(zip(parts, vectors, strict=True)):
                await s.execute(
                    text("INSERT INTO source_chunks (source_id, idx, content_hash, text, embedding) VALUES (:sid, :i, :h, :t, CAST(:e AS vector))"),
                    {"sid": source_id, "i": i, "h": h, "t": t, "e": embed.literal(v)},
                )
        written += len(parts)
    return written


async def is_indexed(guide_id: uuid.UUID) -> bool:
    if not enabled or db.Session is None:
        return False
    async with db.Session() as s:
        n = (
            await s.execute(
                text(
                    "SELECT count(*) FROM guide_sources gs WHERE gs.guide_id = :g "
                    "AND NOT EXISTS (SELECT 1 FROM source_chunks c WHERE c.source_id = gs.source_id)"
                ),
                {"g": guide_id},
            )
        ).scalar_one()
    return n == 0


# ---------------------------------------------------------------- search


@dataclass
class Hit:
    text: str
    url: str
    title: str
    kind: str  # OFFICIAL | TRUSTED | COMMUNITY
    published: str
    score: float


def _or_query(q: str) -> str:
    """Words for to_tsquery, OR-ed: a long question rarely has every word on one page."""
    words = [w for w in re.findall(r"[A-Za-z0-9_]+", q) if len(w) > 2][:24]
    return " | ".join(dict.fromkeys(words))


SEARCH = """
WITH src AS (SELECT source_id, kind FROM guide_sources WHERE guide_id = :g),
vec AS (
  SELECT c.id, row_number() OVER (ORDER BY c.embedding <=> CAST(:e AS vector)) AS r
  FROM source_chunks c JOIN src USING (source_id)
  ORDER BY c.embedding <=> CAST(:e AS vector) LIMIT 40
),
kw AS (
  SELECT c.id, row_number() OVER (ORDER BY ts_rank_cd(c.tsv, to_tsquery('english', :q)) DESC) AS r
  FROM source_chunks c JOIN src USING (source_id)
  WHERE :q <> '' AND c.tsv @@ to_tsquery('english', :q)
  ORDER BY ts_rank_cd(c.tsv, to_tsquery('english', :q)) DESC LIMIT 40
)
SELECT c.text, s.url, s.title, src.kind, s.published,
       COALESCE(1.0 / (60 + vec.r), 0) + COALESCE(1.0 / (60 + kw.r), 0)
       + CASE WHEN src.kind = 'OFFICIAL' THEN 0.002 ELSE 0 END AS score
FROM (SELECT id FROM vec UNION SELECT id FROM kw) ids
JOIN source_chunks c ON c.id = ids.id
JOIN sources s ON s.id = c.source_id
JOIN src ON src.source_id = c.source_id
LEFT JOIN vec ON vec.id = c.id
LEFT JOIN kw ON kw.id = c.id
ORDER BY score DESC
LIMIT :k
"""


async def search(guide_id: uuid.UUID, query: str, k: int = 6) -> list[Hit]:
    """Hybrid (vector + full-text) search over this guide's pages; official pages win ties."""
    if not enabled or db.Session is None:
        return []
    e = embed.literal(await embed.query(query))
    async with db.Session() as s:
        rows = (await s.execute(text(SEARCH), {"g": guide_id, "e": e, "q": _or_query(query), "k": k})).all()
    return [Hit(text=r.text, url=r.url, title=r.title, kind=r.kind, published=r.published, score=float(r.score)) for r in rows]


# ---------------------------------------------------------------- chat storage

SECRET_PATTERNS = [
    # key=value style secrets
    re.compile(r"(?i)\b(client[_ -]?secret|secret|api[_ -]?key|access[_ -]?token|refresh[_ -]?token|password|bearer)\b(\s*[:=]\s*|\s+)([^\s\"',]{8,})"),
    # provider token formats and long opaque strings
    re.compile(r"\b(ntn_|secret_|sk-|xox[abprs]-|ghp_|gho_|github_pat_|ya29\.)[A-Za-z0-9_\-.]{10,}"),
    re.compile(r"\b[A-Za-z0-9_\-]{40,}\b"),
]


def redact(s: str) -> tuple[str, bool]:
    """Replace anything that looks like a secret. Returns the text and whether anything was replaced."""
    found = False

    def keep_label(m: re.Match) -> str:
        nonlocal found
        found = True
        return f"{m.group(1)}{m.group(2)}[redacted]" if m.lastindex and m.lastindex >= 3 else "[redacted]"

    out = SECRET_PATTERNS[0].sub(keep_label, s)
    for p in SECRET_PATTERNS[1:]:
        out, n = p.subn("[redacted]", out)
        found = found or n > 0
    return out, found


async def save_turn(guide_id: uuid.UUID, session_id: str, role: str, content: str, sources: list[dict] | None = None) -> None:
    if db.Session is None:
        return
    try:
        async with db.Session() as s, s.begin():
            s.add(ChatMessageRow(guide_id=guide_id, session_id=session_id[:64], role=role, content=content, sources=sources or []))
    except Exception:  # noqa: BLE001 - a lost chat row must not break the answer
        log.exception("Saving a chat message failed")


async def history(guide_id: uuid.UUID, session_id: str, limit: int = 40) -> list[ChatMessageRow]:
    if db.Session is None:
        return []
    async with db.Session() as s:
        rows = (
            await s.execute(
                select(ChatMessageRow)
                .where(ChatMessageRow.guide_id == guide_id, ChatMessageRow.session_id == session_id[:64])
                .order_by(ChatMessageRow.created_at.desc())
                .limit(limit)
            )
        ).scalars().all()
    return list(reversed(rows))


async def save_support(guide_id: uuid.UUID, support: dict) -> None:
    """Store contacts found from the chat in the saved guide, so they show on the page next time."""
    if db.Session is None:
        return
    try:
        async with db.Session() as s, s.begin():
            await s.execute(
                text("UPDATE guides SET guide = jsonb_set(guide, '{support}', CAST(:s AS jsonb)) WHERE id = :g"),
                {"s": json.dumps(support), "g": guide_id},
            )
    except Exception:  # noqa: BLE001
        log.exception("Saving support contacts failed")


async def purge_old() -> None:
    if db.Session is None:
        return
    try:
        async with db.Session() as s, s.begin():
            await s.execute(delete(ChatMessageRow).where(ChatMessageRow.created_at < now() - timedelta(days=RETENTION_DAYS)))
    except Exception:  # noqa: BLE001
        log.exception("Purging old chat messages failed")
