"""Live product suggestions for the search bar, as the user types.

Uses two Exa fast searches in parallel (~0.4s): "<query> official website" for the product itself, and a
company search for other products on the web that match (same name, related apps). New and popular
products (Composio, Cursor, Lovable, n8n…) come up with their real domains. One result per company, by
base domain. Results are cached in memory, and any failure returns an empty list:
suggestions are a convenience, never a reason for the search bar to break.
"""

import asyncio
import logging
import re
from collections import OrderedDict
from urllib.parse import urlparse

import httpx
from pydantic import BaseModel

from . import exa
from .config import get_settings
from .urls import base_domain, host_of

log = logging.getLogger(__name__)

CACHE_SIZE = 1000
SEPARATORS = re.compile(r"\s*[|:]\s+|\s+[-–—·•]\s+")
# Sites that are about a product, not the product itself.
NOT_PRODUCTS = {
    "github.com", "linkedin.com", "wikipedia.org", "x.com", "twitter.com", "youtube.com", "facebook.com",
    "instagram.com", "reddit.com", "medium.com", "crunchbase.com", "producthunt.com", "g2.com", "apps.apple.com",
    "play.google.com", "npmjs.com", "pypi.org", "ycombinator.com",
}


class Suggestion(BaseModel):
    name: str
    domain: str


_cache: OrderedDict[str, list[Suggestion]] = OrderedDict()


async def close() -> None:
    """Kept for main.py's shutdown: suggestions share the Exa client, which main.py closes."""


def name_of(title: str, domain: str, query: str) -> str:
    """'Composio – Tools for AI agents' → 'Composio'. Falls back to the domain: 'n8n.io' → 'N8n'."""
    parts = [p.strip() for p in SEPARATORS.split(title or "") if p.strip()]
    q = query.lower()
    # Prefer the short segment that contains what the user typed: that is usually the brand.
    named = [p for p in parts if q in p.lower() and len(p) <= 40]
    if named:
        return min(named, key=len)
    if parts and len(parts[0]) <= 30:
        return parts[0]
    label = domain.split(".")[0]
    return label[:1].upper() + label[1:]


async def _search(body: dict) -> list[dict]:
    r = await exa.client().post("/search", json=body, timeout=httpx.Timeout(5, connect=2))
    r.raise_for_status()
    return r.json().get("results") or []


def _is_homepage(url: str) -> bool:
    """A company's own site ('acme.com', 'acme.com/en'), not a blog post or a docs page about something."""
    path = urlparse(url).path.strip("/")
    return path.count("/") == 0 and len(path) <= 5


async def suggest(query: str, limit: int = 8) -> list[Suggestion]:
    q = query.strip()[:100]
    key = q.lower()
    if len(key) < 2 or not get_settings().exa_api_key:
        return []
    if key in _cache:
        _cache.move_to_end(key)
        return _cache[key][:limit]

    # Two searches at once: the product's own site (precise top hit), and companies on the web that match
    # the query (other products with that name, and related apps), so the list offers real choices.
    base = {"type": "fast", "contents": {"text": False}}
    exact, related = await asyncio.gather(
        _search({**base, "query": f"{q} official website", "numResults": 10}),
        _search({**base, "query": q, "category": "company", "numResults": 10}),
        return_exceptions=True,
    )
    if isinstance(exact, BaseException) and isinstance(related, BaseException):
        log.warning("Suggestions unavailable: %s", exact)
        return []  # not cached, so the next keystroke tries again

    out: list[Suggestion] = []
    seen: set[str] = set()

    def add(row: dict, *, homepage_only: bool) -> None:
        url = str(row.get("url") or "")
        root = base_domain(url) if url else ""
        # Several results usually come from the same site (home, docs, pricing): keep one per company.
        if not root or root in seen or root in NOT_PRODUCTS or (homepage_only and not _is_homepage(url)):
            return
        seen.add(root)
        out.append(Suggestion(name=name_of(str(row.get("title") or ""), host_of(url), q), domain=root))

    exact_rows = [] if isinstance(exact, BaseException) else exact
    related_rows = [] if isinstance(related, BaseException) else related
    # Top hit first, then companies whose name matches, then related apps; articles are left out.
    if exact_rows:
        add(exact_rows[0], homepage_only=False)
    for row in exact_rows[1:]:
        add(row, homepage_only=True)
    for row in related_rows:
        add(row, homepage_only=True)

    _cache[key] = out
    if len(_cache) > CACHE_SIZE:
        _cache.popitem(last=False)
    return out[:limit]
