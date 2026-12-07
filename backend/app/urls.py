"""URL helpers used to tell official pages from community ones and to match cited URLs."""

import re
from urllib.parse import urlsplit


def host_of(u: str | None) -> str:
    try:
        h = urlsplit(u or "").hostname or ""
    except ValueError:
        return ""
    return h.removeprefix("www.")


def base_domain(u: str | None) -> str:
    """'api.slack.com' → 'slack.com', 'developers.example.co.uk' → 'example.co.uk'."""
    h = host_of(u)
    if not h:
        return ""
    p = h.split(".")
    if len(p) > 2 and re.fullmatch(r"co|com|org|net|gov|ac|edu", p[-2]) and len(p[-1]) == 2:
        return ".".join(p[-3:])
    return ".".join(p[-2:])


def norm_url(u: str | None) -> str:
    """Comparable form of a URL: no scheme, no www, no trailing slash, lower case."""
    try:
        x = urlsplit(u or "")
        if not x.hostname:
            raise ValueError
        out = x.hostname.removeprefix("www.") + x.path.rstrip("/") + (f"?{x.query}" if x.query else "")
        return out.lower()
    except ValueError:
        return str(u or "").lower()


def is_url_like(q: str) -> bool:
    return not re.search(r"\s", q) and bool(re.fullmatch(r"(https?://)?[\w-]+(\.[\w-]+)+(/\S*)?", q, re.I))


# Hosts where anyone can publish pages under a brand's name: never official, whatever the name says.
USER_CONTENT = {
    "notion.site", "github.io", "gitbook.io", "medium.com", "substack.com", "vercel.app", "netlify.app",
    "readme.io", "wordpress.com", "blogspot.com", "webflow.io", "framer.website", "pages.dev", "herokuapp.com",
}


def sister_domains(official: list[str], urls: list[str], official_text: str) -> list[str]:
    """Other domains of the same company: same name ('notion.so' next to 'notion.com') AND linked from one
    of its official pages. Both are required, so an unrelated company with a similar name never qualifies."""
    names = {d.split(".")[0] for d in official}
    text = official_text.lower()
    out: list[str] = []
    for u in urls:
        d = base_domain(u)
        if d and d not in official and d not in out and d not in USER_CONTENT and d.split(".")[0] in names and d in text:
            out.append(d)
    return out
