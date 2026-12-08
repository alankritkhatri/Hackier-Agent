"""Postgres storage (SQLAlchemy async + asyncpg).

providers      one row per product, keyed by its name and website domain (provider_key), e.g. 'mercury@mercury.com'
chat_messages  the guide chat, per guide and anonymous browser session (app/rag.py)
source_chunks  page text split into chunks with pgvector embeddings, for the chat's retrieval (app/rag.py)
guides         every guide written, the full guide as JSONB, newest first per provider
sources        every page Firecrawl read, deduplicated by normalized URL, with its text
guide_sources  which pages each guide was written from, and whether the guide cites them
"""

import asyncio
import logging
import re
import time
import uuid
from datetime import datetime, timedelta, timezone
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

from sqlalchemy import Boolean, DateTime, ForeignKey, Integer, String, Text, func, select, text
from sqlalchemy.dialects.postgresql import JSONB, insert
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship

from .config import get_settings
from .exa import Doc
from .schemas import Guide, GuideListItem, Product, SavedGuide
from .urls import base_domain, norm_url

log = logging.getLogger(__name__)


class Base(DeclarativeBase):
    pass


def now() -> datetime:
    return datetime.now(timezone.utc)


class ProviderRow(Base):
    __tablename__ = "providers"
    id: Mapped[int] = mapped_column(primary_key=True)
    slug: Mapped[str] = mapped_column(String(200), unique=True)
    name: Mapped[str] = mapped_column(String(300))
    website: Mapped[str] = mapped_column(String(300), default="")
    developer_portal: Mapped[str] = mapped_column(String(300), default="")
    description: Mapped[str] = mapped_column(Text, default="")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now, onupdate=now)
    guides: Mapped[list["GuideRow"]] = relationship(back_populates="provider")


class GuideRow(Base):
    __tablename__ = "guides"
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    provider_id: Mapped[int] = mapped_column(ForeignKey("providers.id", ondelete="CASCADE"), index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now, index=True)
    model: Mapped[str] = mapped_column(String(100))
    difficulty: Mapped[int] = mapped_column(Integer)
    pages_read: Mapped[int] = mapped_column(Integer, default=0)
    followup_searches: Mapped[int] = mapped_column(Integer, default=0)
    duration_ms: Mapped[int] = mapped_column(Integer, default=0)
    guide: Mapped[dict] = mapped_column(JSONB)
    provider: Mapped[ProviderRow] = relationship(back_populates="guides")


class SourceRow(Base):
    __tablename__ = "sources"
    id: Mapped[int] = mapped_column(primary_key=True)
    url_key: Mapped[str] = mapped_column(Text, unique=True)  # normalized URL
    url: Mapped[str] = mapped_column(Text)
    title: Mapped[str] = mapped_column(Text, default="")
    published: Mapped[str] = mapped_column(String(10), default="")
    content: Mapped[str] = mapped_column(Text, default="")
    fetched_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class GuideSourceRow(Base):
    __tablename__ = "guide_sources"
    guide_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("guides.id", ondelete="CASCADE"), primary_key=True)
    source_id: Mapped[int] = mapped_column(ForeignKey("sources.id", ondelete="CASCADE"), primary_key=True, index=True)
    kind: Mapped[str] = mapped_column(String(10))  # OFFICIAL | TRUSTED | COMMUNITY
    cited: Mapped[bool] = mapped_column(Boolean, default=False)


class ChatMessageRow(Base):
    """One turn of the guide chat. Secrets are redacted before saving; rows older than 30 days are purged."""

    __tablename__ = "chat_messages"
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    guide_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("guides.id", ondelete="CASCADE"), index=True)
    session_id: Mapped[str] = mapped_column(String(64), index=True)  # anonymous id kept in the browser
    role: Mapped[str] = mapped_column(String(10))  # user | assistant
    content: Mapped[str] = mapped_column(Text)
    sources: Mapped[list] = mapped_column(JSONB, default=list)  # [{title, url}] the answer used
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now, index=True)


# ---------------------------------------------------------------- engine


def asyncpg_url(url: str) -> tuple[str, dict]:
    """Turn any Postgres URL (Supabase, Neon, local…) into an asyncpg URL plus connect arguments.

    - libpq's sslmode becomes asyncpg's ssl. Supabase hosts get SSL even if the URL does not ask for it.
    - Supabase's transaction pooler (port 6543) cannot keep prepared statements between transactions,
      so asyncpg's statement cache is turned off and every statement gets a unique name.
    """
    connect_args: dict = {}
    url = re.sub(r"^postgres(ql)?(\+\w+)?://", "postgresql+asyncpg://", url)
    parts = urlsplit(url)
    query = dict(parse_qsl(parts.query))
    sslmode = query.pop("sslmode", None)
    query.pop("channel_binding", None)
    host = parts.hostname or ""
    if sslmode and sslmode != "disable":
        connect_args["ssl"] = "require" if sslmode in ("require", "prefer", "allow") else True
    elif not sslmode and host.endswith((".supabase.com", ".supabase.co")):
        connect_args["ssl"] = "require"
    if parts.port == 6543:
        query["prepared_statement_cache_size"] = "0"
        connect_args["statement_cache_size"] = 0
        connect_args["prepared_statement_name_func"] = lambda: f"__asyncpg_{uuid.uuid4().hex}__"
    return urlunsplit(parts._replace(query=urlencode(query))), connect_args


engine: AsyncEngine | None = None
Session: async_sessionmaker[AsyncSession] | None = None


async def init() -> bool:
    """Connect and create tables. Returns False (and the app runs without saving) if Postgres is unreachable."""
    global engine, Session
    if not get_settings().database_url:
        log.warning("DATABASE_URL is not set, guides will not be saved")
        return False
    url, connect_args = asyncpg_url(get_settings().database_url)
    engine = create_async_engine(url, connect_args=connect_args, pool_pre_ping=True)
    try:
        async with engine.begin() as conn:
            await conn.run_sync(Base.metadata.create_all)
            # Supabase exposes the public schema through its REST API to anyone with the project's anon key.
            # Row-level security with no policies closes that door; the backend owns the tables and is unaffected.
            for table in Base.metadata.sorted_tables:
                await conn.execute(text(f'ALTER TABLE "{table.name}" ENABLE ROW LEVEL SECURITY'))
            await _rekey_providers(conn)
    except Exception as e:  # noqa: BLE001
        log.error("Postgres unavailable, guides will not be saved: %s", e)
        await engine.dispose()
        engine = None
        return False
    Session = async_sessionmaker(engine, expire_on_commit=False)
    return True


async def close() -> None:
    if engine is not None:
        await engine.dispose()


def available() -> bool:
    return Session is not None


def slug_of(name: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-") or "provider"


def provider_key(name: str, website: str = "", developer_portal: str = "") -> str:
    """The cache key: name and website domain, e.g. 'mercury@mercury.com'.

    The domain keeps two products with the same name apart (Mercury the bank, Mercury the browser); the name
    keeps apart products on one domain (Gmail and Google Drive are both on google.com). Without a website the
    developer portal's domain is used, and without either, the name alone.
    """
    domain = base_domain(website) or base_domain(developer_portal)
    slug = slug_of(name)[:140]  # the column holds 200 characters
    return f"{slug}@{domain[:59]}" if domain else slug


async def _rekey_providers(conn) -> None:
    """Give providers saved under the old name-only key their name@domain key, so their guides stay cached.
    A row whose new key is already taken keeps its old key (its guides stay reachable by id)."""
    rows = (await conn.execute(text("SELECT id, slug, name, website, developer_portal FROM providers"))).all()
    taken = {r.slug for r in rows}
    for r in rows:
        key = provider_key(r.name, r.website, r.developer_portal)
        if key != r.slug and "@" not in r.slug and key not in taken:
            await conn.execute(text("UPDATE providers SET slug = :k WHERE id = :id"), {"k": key, "id": r.id})
            taken.discard(r.slug)
            taken.add(key)


# ---------------------------------------------------------------- queries


def _saved(row: GuideRow, cached: bool = False) -> SavedGuide:
    return SavedGuide(id=row.id, created_at=row.created_at, cached=cached, model=row.model, guide=Guide.model_validate(row.guide))


async def latest_guide(product: Product, max_age_days: int) -> SavedGuide | None:
    if not Session:
        return None
    since = now() - timedelta(days=max_age_days)
    async with Session() as s:
        row = await s.scalar(
            select(GuideRow)
            .join(ProviderRow)
            .where(ProviderRow.slug == provider_key(product.name, product.website, product.developer_portal), GuideRow.created_at >= since)
            .order_by(GuideRow.created_at.desc())
            .limit(1)
        )
        return _saved(row, cached=True) if row else None


async def get_guide(guide_id: uuid.UUID) -> SavedGuide | None:
    if not Session:
        return None
    async with Session() as s:
        row = await s.get(GuideRow, guide_id)
        return _saved(row, cached=True) if row else None


# Each database round trip is ~0.5s, so the list is kept in memory and never waited on after the first
# load: an old copy is returned at once while a fresh one is fetched in the background. save_guide reloads
# it, and the time limit picks up guides saved by another server process.
_RECENT_TTL = 60.0
_recent: dict[int, tuple[float, list[GuideListItem]]] = {}
_refreshing: dict[int, asyncio.Task] = {}
_LIMITS = (8, 50)  # what the home page and /guides ask for, loaded at startup


async def _reload_recent(limit: int) -> list[GuideListItem]:
    items = await _query_recent(limit)
    _recent[limit] = (time.monotonic(), items)
    return items


def _refresh_soon(limit: int) -> None:
    if limit in _refreshing:
        return

    async def run() -> None:
        try:
            await _reload_recent(limit)
        except Exception as e:  # noqa: BLE001
            log.warning("Could not refresh the guide list: %s", e)
        finally:
            _refreshing.pop(limit, None)

    _refreshing[limit] = asyncio.create_task(run())


def warm_recent() -> None:
    """Load the guide lists in the background, so the first visitor does not wait for them."""
    if Session:
        for limit in _LIMITS:
            _refresh_soon(limit)


async def recent_guides(limit: int = 8) -> list[GuideListItem]:
    """Latest guide per provider, newest first."""
    if not Session:
        return []
    hit = _recent.get(limit)
    if hit:
        if time.monotonic() - hit[0] >= _RECENT_TTL:
            _refresh_soon(limit)
        return hit[1]
    if limit in _refreshing:  # the startup load is under way: wait for it rather than query twice
        await asyncio.shield(_refreshing[limit])
        if limit in _recent:
            return _recent[limit][1]
    return await _reload_recent(limit)


async def _query_recent(limit: int) -> list[GuideListItem]:
    async with Session() as s:
        latest = (
            select(GuideRow.id)
            .distinct(GuideRow.provider_id)
            .order_by(GuideRow.provider_id, GuideRow.created_at.desc())
            .subquery()
        )
        # Only the fields the list shows: the whole guide JSON is large and would be sent from the database for every row.
        g = GuideRow.guide
        count = lambda key: func.coalesce(func.jsonb_array_length(g[key]), 0)  # noqa: E731
        rows = (
            await s.execute(
                select(GuideRow.id, GuideRow.created_at, GuideRow.difficulty, g["product"], count("steps"), count("sources"))
                .where(GuideRow.id.in_(select(latest.c.id)))
                .order_by(GuideRow.created_at.desc())
                .limit(limit)
            )
        ).all()
        return [
            GuideListItem(
                id=gid, created_at=created, product=Product.model_validate(product), difficulty=diff, steps=steps, sources=sources
            )
            for gid, created, diff, product, steps, sources in rows
        ]


async def save_guide(
    guide: Guide, docs: list[Doc], *, model: str, followups: int, duration_ms: int, product: Product | None = None
) -> SavedGuide | None:
    """`product` is the one the developer confirmed: the guide is cached under its key, so the same request finds it."""
    if not Session:
        return None
    p = product or guide.product
    async with Session() as s, s.begin():
        provider_id = await s.scalar(
            insert(ProviderRow)
            .values(slug=provider_key(p.name, p.website, p.developer_portal), name=p.name, website=p.website, developer_portal=p.developer_portal, description=p.description)
            .on_conflict_do_update(
                index_elements=[ProviderRow.slug],
                set_={"name": p.name, "website": p.website, "developer_portal": p.developer_portal, "description": p.description, "updated_at": now()},
            )
            .returning(ProviderRow.id)
        )
        row = GuideRow(
            provider_id=provider_id,
            model=model,
            difficulty=guide.summary.difficulty,
            pages_read=len(docs),
            followup_searches=followups,
            duration_ms=duration_ms,
            guide=guide.model_dump(mode="json"),
        )
        s.add(row)
        await s.flush()

        cited = {norm_url(x.url) for x in guide.sources}
        seen: set[str] = set()
        for d in docs:
            key = norm_url(d.url)
            if key in seen:
                continue
            seen.add(key)
            source_id = await s.scalar(
                insert(SourceRow)
                .values(url_key=key, url=d.url, title=d.title, published=d.published, content=d.text, fetched_at=now())
                .on_conflict_do_update(
                    index_elements=[SourceRow.url_key],
                    set_={"title": d.title, "content": d.text, "published": d.published, "fetched_at": now()},
                )
                .returning(SourceRow.id)
            )
            s.add(GuideSourceRow(guide_id=row.id, source_id=source_id, kind=d.kind, cited=key in cited))
    # After the commit, so the lists include this guide before anyone asks for them again.
    for limit in list(_recent):
        try:
            await _reload_recent(limit)
        except Exception as e:  # noqa: BLE001
            log.warning("Could not refresh the guide list: %s", e)
            _recent.pop(limit, None)
    return _saved(row)

