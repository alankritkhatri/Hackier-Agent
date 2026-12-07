"""Plain checks on a finished guide. No model is involved, so nothing here can be invented.

evidence   Each step quotes one sentence from its cited page. The quote must really be on that page
           (ignoring case, spacing and markdown); otherwise the quote is dropped and the step is marked
           "uncertain", because nothing on the page shows it.
scopes     Each scope name must appear on an official page (any page if none is official). The result is
           stored on the scope, so the UI can flag names the docs never mention.
snippets   Every URL in a code snippet must be on a source page or be one of the guide's OAuth endpoints. The
           result is stored on the snippet, so the UI can flag code that calls a URL the docs never show.
localhost  A yes/no on localhost redirect URIs needs a page that mentions localhost or loopback, or it
           becomes "unknown".
endpoints  The authorize and token URLs must answer. A 404 or a host that does not resolve means the URL is
           wrong. If the provider publishes OAuth discovery metadata (.well-known), its endpoints replace
           missing or broken ones.
"""

import asyncio
import logging
import re
from difflib import SequenceMatcher

import httpx

from .exa import Doc
from .schemas import EndpointCheck, Guide
from .urls import host_of, norm_url

log = logging.getLogger(__name__)

_MARKDOWN = re.compile(r"\]\([^)]*\)|[*_`#>\[\]|]")  # link targets first, then markdown symbols
_QUOTES = str.maketrans({"’": "'", "‘": "'", "“": '"', "”": '"', "—": "-", "–": "-", " ": " "})


def _norm(text: str) -> str:
    t = _MARKDOWN.sub(" ", (text or "").translate(_QUOTES).lower())
    return re.sub(r"\s+", " ", t).strip()


def quote_found(quote: str, text: str) -> bool:
    """Is the quote on the page? Allows small differences (a link or a word dropped), not paraphrase."""
    q = _norm(quote).strip(" .\"'")
    if len(q) < 15:
        return False
    t = _norm(text)
    if q in t:
        return True
    m = SequenceMatcher(None, t, q, autojunk=False).find_longest_match(0, len(t), 0, len(q))
    return m.size >= 0.8 * len(q)


def check_evidence(g: Guide, docs: list[Doc]) -> tuple[int, int]:
    """Drop quotes that are not on the cited page and mark those steps uncertain. Returns (confirmed, steps)."""
    pages = {norm_url(d.url): d for d in docs}
    ok = 0
    for st in g.steps:
        page = pages.get(norm_url(st.source)) if st.source else None
        if page and st.evidence and quote_found(st.evidence, page.text):
            ok += 1
        else:
            st.evidence = ""
            st.confidence = "uncertain"
    return ok, len(g.steps)


def check_scopes(g: Guide, docs: list[Doc]) -> tuple[int, int]:
    """Mark each scope found or not found in the docs. Returns (found, scopes)."""
    official = [d.text for d in docs if d.kind == "OFFICIAL"] or [d.text for d in docs]
    raw = "\n".join(official)
    low = raw.lower()
    found = 0
    for sc in g.oauth.scopes:
        name = sc.name.strip().strip("`")
        # Machine names (read:user, chat:write) must match exactly; names with spaces may differ in case.
        sc.found_in_docs = bool(name) and (name in raw or (" " in name and name.lower() in low))
        found += sc.found_in_docs
    return found, len(g.oauth.scopes)


_LOCALHOST = re.compile(r"localhost|127\.0\.0\.1|\[::1\]|loopback", re.I)


def check_localhost(g: Guide, docs: list[Doc]) -> None:
    """A yes/no on localhost redirect URIs needs a page that mentions localhost or loopback; otherwise it is unknown."""
    o = g.oauth
    if o.localhost_redirect != "unknown" and not any(_LOCALHOST.search(d.text or "") for d in docs):
        o.localhost_redirect, o.localhost_note = "unknown", ""


_URL = re.compile(r"https?://[^\s'\"`<>(){}\[\],;]+")


def check_snippets(g: Guide, docs: list[Doc]) -> tuple[int, int]:
    """Mark each snippet whose URLs all appear in the docs or the guide's endpoints. Returns (ok, snippets)."""
    known = {norm_url(u) for u in (g.oauth.auth_url, g.oauth.token_url) if u}
    pages = "\n".join(d.text for d in docs).lower()
    ok = n = 0
    for st in g.steps:
        for sn in st.snippets:
            n += 1
            # Placeholders like {id} or ${VAR} end a URL: compare only the fixed part before them.
            urls = [re.split(r"[{$]", u)[0].rstrip("/.?&") for u in _URL.findall(sn.code)]
            sn.urls_found = all(norm_url(u) in known or u.lower() in pages for u in urls if u)
            ok += sn.urls_found
    return ok, n


async def _status(c: httpx.AsyncClient, url: str, *, post: bool = False) -> EndpointCheck:
    """Token endpoints only take POST (Google's answers a GET with 404), so they get an empty POST."""
    if not url.lower().startswith(("http://", "https://")):
        return "unchecked"
    try:
        r = await (c.post(url, data={}) if post else c.get(url))
    except httpx.TimeoutException:
        return "unchecked"  # slow is not wrong
    except httpx.HTTPError:
        return "unreachable"
    # An authorize or token endpoint called without parameters answers 400/401/405 or a login page: all fine.
    return "not_found" if r.status_code in (404, 410) else "ok"


async def _discovery(c: httpx.AsyncClient, hosts: list[str]) -> dict:
    for host in hosts:
        for path in ("/.well-known/oauth-authorization-server", "/.well-known/openid-configuration"):
            try:
                r = await c.get(f"https://{host}{path}")
                if r.status_code == 200 and "json" in r.headers.get("content-type", ""):
                    data = r.json()
                    if isinstance(data, dict) and data.get("authorization_endpoint"):
                        return data
            except (httpx.HTTPError, ValueError):
                continue
    return {}


async def check_endpoints(g: Guide) -> None:
    o = g.oauth
    hosts = list(dict.fromkeys(h for h in (host_of(o.auth_url), host_of(o.token_url)) if h))
    if not hosts:  # no endpoint URLs in the guide: try the provider's own hosts
        hosts = list(dict.fromkeys(h for h in (host_of(g.product.developer_portal), host_of(g.product.website)) if h))
    async with httpx.AsyncClient(
        timeout=httpx.Timeout(8, connect=5), follow_redirects=True, headers={"User-Agent": "Hackier endpoint check"}
    ) as c:
        o.auth_url_check, o.token_url_check, meta = await asyncio.gather(
            _status(c, o.auth_url), _status(c, o.token_url, post=True), _discovery(c, hosts)
        )
        # The provider's own metadata beats a missing or broken URL from the docs.
        for field, check, key in (("auth_url", "auth_url_check", "authorization_endpoint"), ("token_url", "token_url_check", "token_endpoint")):
            better = meta.get(key)
            if better and getattr(o, check) != "ok":
                setattr(o, field, better)
                setattr(o, check, await _status(c, better, post=field == "token_url"))
                o.endpoints_from_discovery = True
