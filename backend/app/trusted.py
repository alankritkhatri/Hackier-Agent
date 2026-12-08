"""Trusted third-party setup guides, read on top of the provider's own docs.

Composio publishes step-by-step OAuth guides for ~100 providers (https://composio.dev/auth). Research adds
the matching guide as a TRUSTED source: ranked above community pages, below the provider's own (OFFICIAL)
docs. The index is a plain HTML page, fetched once a day for free; the guide itself is read like any page.
"""

import html
import logging
import re
import time

import httpx

from .exa import Doc
from .urls import norm_url

log = logging.getLogger(__name__)

INDEX_URL = "https://composio.dev/auth"
TRUSTED_PREFIXES = ("composio.dev/auth/",)  # normalized URL prefixes whose pages count as TRUSTED
INDEX_TTL = 24 * 3600

_index: tuple[float, dict[str, tuple[str, str]]] | None = None  # (fetched at, {key: (url, title)})
_LINK = re.compile(r'<a[^>]+href="(/auth/[A-Za-z0-9_\-]+)"[^>]*>(.*?)</a>', re.S)
_NAME = re.compile(r"connect (.+?) to Composio", re.I)


def is_trusted(url: str) -> bool:
    key = norm_url(url).split("://", 1)[-1].removeprefix("www.")
    return key.startswith(TRUSTED_PREFIXES)


def _key(s: str) -> str:
    return re.sub(r"[^a-z0-9]", "", s.lower())


async def _load() -> dict[str, tuple[str, str]]:
    """{normalized provider name or slug: (guide URL, title)}, cached for a day. Empty on any failure."""
    global _index
    if _index and time.monotonic() - _index[0] < INDEX_TTL:
        return _index[1]
    found: dict[str, tuple[str, str]] = {}
    try:
        async with httpx.AsyncClient(timeout=15, follow_redirects=True, headers={"User-Agent": "Mozilla/5.0 (Hackier)"}) as c:
            r = await c.get(INDEX_URL)
            r.raise_for_status()
        for path, inner in _LINK.findall(r.text):
            title = html.unescape(re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", inner))).strip()
            url = f"https://composio.dev{path}"
            slug = path.rsplit("/", 1)[-1].removesuffix("_custom")
            m = _NAME.search(title)
            for k in {_key(slug), _key(m.group(1)) if m else ""} - {""}:
                found.setdefault(k, (url, title or slug))
    except (httpx.HTTPError, ValueError) as e:
        log.warning("Composio guide index unavailable: %s", e)
        if _index:
            return _index[1]  # keep using the last good copy
    _index = (time.monotonic(), found)
    return found


async def guide_for(name: str) -> Doc | None:
    """The trusted guide for this product, if there is one (exact name match only). Its text is read later."""
    hit = (await _load()).get(_key(name))
    if not hit:
        return None
    url, title = hit
    return Doc(title=title, url=url, text="", kind="TRUSTED")
