"""Firecrawl client: reads pages. Exa finds the URLs; Firecrawl turns each one into clean markdown text.

Firecrawl renders pages in a browser, so docs portals that build their content with JavaScript still
come back with text.
"""

import asyncio
import logging
from collections.abc import Callable

import httpx

from .config import get_settings
from .exa import Doc
from .progress import progress

log = logging.getLogger(__name__)


class FirecrawlError(RuntimeError):
    pass


_client: httpx.AsyncClient | None = None


def client() -> httpx.AsyncClient:
    global _client
    if _client is None:
        s = get_settings()
        _client = httpx.AsyncClient(
            base_url=s.firecrawl_base_url.rstrip("/"),
            headers={"Authorization": f"Bearer {s.firecrawl_api_key}"},
            timeout=httpx.Timeout(90, connect=10),  # rendering a JavaScript-heavy page can take a while
        )
    return _client


async def close() -> None:
    global _client
    if _client is not None:
        await _client.aclose()
        _client = None


def _error_message(r: httpx.Response) -> str:
    try:
        body = r.json()
        return body.get("error") or body.get("message") or r.text
    except ValueError:
        return r.text


_waiting = 0  # pages currently waiting out a Firecrawl rate limit


async def _paused(wait: float, status: int) -> None:
    """Sleep, with one progress row while any page is waiting, so a long pause does not look like a hang."""
    global _waiting
    what = "rate limit" if status == 429 else "service"
    _waiting += 1
    progress("ratelimit-firecrawl", f"Waiting {int(wait) + 1}s for Firecrawl's {what}", "running")
    try:
        await asyncio.sleep(wait)
    finally:
        _waiting -= 1
        if not _waiting:
            progress("ratelimit-firecrawl", f"Waited for Firecrawl's {what}", "done")


async def scrape(url: str, *, tries: int = 3) -> tuple[str, str]:
    """Return (title, markdown) for one page. Raises FirecrawlError if the page cannot be read."""
    body = {"url": url, "formats": ["markdown"], "onlyMainContent": True}
    for attempt in range(tries):
        try:
            r = await client().post("/v2/scrape", json=body)
        except httpx.TransportError as e:
            if attempt == tries - 1:
                raise FirecrawlError(f"Firecrawl could not reach {url}: {e}") from e
            await asyncio.sleep(3 * 2**attempt)
            continue
        if r.status_code == 429 or r.status_code >= 500:
            if attempt == tries - 1:
                break
            wait = float(r.headers.get("retry-after") or min(30, 3 * 2**attempt))
            log.warning("Firecrawl %s for %s, retrying in %ss", r.status_code, url, wait)
            await _paused(wait, r.status_code)
            continue
        if r.status_code == 402:
            raise FirecrawlError("Firecrawl 402: out of credits. Top up at https://firecrawl.dev/app.")
        if r.is_error:
            raise FirecrawlError(f"Firecrawl {r.status_code}: {_error_message(r)}")
        data = r.json().get("data") or {}
        meta = data.get("metadata") or {}
        status = meta.get("statusCode") or 200
        if status >= 400:
            raise FirecrawlError(f"{url} returned HTTP {status}")
        return (meta.get("title") or "").strip(), (data.get("markdown") or "").strip()
    raise FirecrawlError(f"Firecrawl {r.status_code}: rate limited or unavailable")


async def map_site(url: str, *, search: str = "", limit: int = 60) -> list[tuple[str, str]]:
    """List a site's pages, most relevant to `search` first, as (url, title). Raises FirecrawlError."""
    body: dict = {"url": url, "limit": limit}
    if search:
        body["search"] = search
    try:
        r = await client().post("/v2/map", json=body, timeout=httpx.Timeout(45, connect=10))
    except httpx.TransportError as e:
        raise FirecrawlError(f"Firecrawl could not list {url}: {e}") from e
    if r.is_error:
        raise FirecrawlError(f"Firecrawl {r.status_code}: {_error_message(r)}")
    out: list[tuple[str, str]] = []
    for x in r.json().get("links") or []:
        if isinstance(x, str):
            out.append((x, ""))
        elif isinstance(x, dict) and x.get("url"):
            out.append((str(x["url"]), str(x.get("title") or "")))
    return out


async def read_pages(docs: list[Doc], on_page: Callable[[int, Doc], None] | None = None) -> tuple[list[Doc], list[str]]:
    """Fill in each doc's text from Firecrawl, a few at a time.

    `on_page(finished, doc)` is called as each page finishes (read or not), for progress reporting.

    Returns (docs that came back with text, error messages for the ones that did not). Text is cut to
    PAGE_CHARS per page. An out-of-credits error is raised, since every later page would fail too.
    """
    s = get_settings()
    sem = asyncio.Semaphore(s.firecrawl_concurrency)
    errors: list[str] = []
    finished = 0

    async def read(d: Doc) -> Doc | None:
        nonlocal finished
        try:
            return await _read(d)
        finally:
            finished += 1
            if on_page:
                on_page(finished, d)

    async def _read(d: Doc) -> Doc | None:
        async with sem:
            try:
                title, text = await scrape(d.url)
            except FirecrawlError as e:
                if "402" in str(e):
                    raise
                log.warning("Skipping %s: %s", d.url, e)
                errors.append(str(e))
                return None
        if not text:
            errors.append(f"{d.url} had no readable text")
            return None
        d.text = text[: s.page_chars]
        d.title = d.title or title
        return d

    read_docs = await asyncio.gather(*(read(d) for d in docs))
    return [d for d in read_docs if d], errors
