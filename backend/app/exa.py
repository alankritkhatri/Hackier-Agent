"""Exa client: web search, with page text when `chars` is given.

The identify step asks for short snippets so the agent can tell products apart. Research asks for up to
PAGE_CHARS of text per page, so most pages need no second fetch; Firecrawl (app/firecrawl.py) reads the
ones Exa returned little text for.
"""

import asyncio
import logging
from dataclasses import dataclass, field

import httpx

from .config import get_settings
from .urls import host_of

log = logging.getLogger(__name__)


@dataclass
class Doc:
    title: str
    url: str
    text: str
    published: str = ""
    kind: str = "COMMUNITY"  # OFFICIAL | TRUSTED | COMMUNITY, set by the caller
    tags: set[str] = field(default_factory=set)


class ExaError(RuntimeError):
    pass


_client: httpx.AsyncClient | None = None


def client() -> httpx.AsyncClient:
    global _client
    if _client is None:
        s = get_settings()
        _client = httpx.AsyncClient(
            base_url=s.exa_base_url.rstrip("/"),
            headers={"x-api-key": s.exa_api_key},
            timeout=httpx.Timeout(60, connect=10),
        )
    return _client


async def close() -> None:
    global _client
    if _client is not None:
        await _client.aclose()
        _client = None


async def search(
    query: str,
    *,
    num_results: int = 4,
    include_domains: list[str] | None = None,
    exclude_domains: list[str] | None = None,
    chars: int = 0,
    tries: int = 4,
) -> list[Doc]:
    # Text is off unless asked for: a search that only needs URLs should not pay for page text.
    body: dict = {
        "query": query,
        "numResults": num_results,
        "type": "auto",
        "contents": {"text": {"maxCharacters": chars} if chars else False},
    }
    if include_domains:
        body["includeDomains"] = include_domains
    if exclude_domains:
        body["excludeDomains"] = exclude_domains

    for attempt in range(tries):
        r = await client().post("/search", json=body)
        if r.status_code == 429 or r.status_code >= 500:
            if attempt == tries - 1:
                break
            wait = float(r.headers.get("retry-after") or min(60, 5 * 2**attempt))
            log.warning("Exa %s, retrying in %ss", r.status_code, wait)
            await asyncio.sleep(wait)
            continue
        if r.is_error:
            try:
                err = r.json()
                msg = err.get("error") or err.get("message") or r.text
            except ValueError:
                msg = r.text
            raise ExaError(f"Exa {r.status_code}: {msg}")
        return [
            Doc(
                title=x.get("title") or host_of(x["url"]),
                url=x["url"],
                published=(x.get("publishedDate") or "")[:10],
                text=(x.get("text") or "").strip(),
            )
            for x in r.json().get("results", [])
            if x.get("url")
        ]
    if r.status_code == 429:
        raise ExaError("Web search is rate limited right now (Exa 429). Wait a minute, then try again.")
    raise ExaError(f"Web search is temporarily unavailable (Exa {r.status_code}). This is on Exa's side; try again in a few minutes.")
