"""Support contacts for a provider: support emails and a few support people's public profiles.

No model is involved; every rule is a plain check.

emails  Found: an address at an official domain, seen on a provider-written page of that domain. Sources: the
        official pages already read for the guide, an Exa search for contact/support pages, and, if that
        gives fewer than MIN_EMAILS, the site's own /contact and /support pages.
        Guessed: if still fewer than MIN_EMAILS, common role addresses (support@, help@) at the main official
        domain, only if that domain accepts mail (it has MX records). Marked guessed=True.
people  Up to 3 LinkedIn profiles whose title names the provider and a support-type role. These are public
        profiles, labelled as such in the UI: the provider does not vouch for them. People in PREFERRED_COUNTRIES
        (US, UK, India) come first when there are any; the rest follow in search order.
        Published email: on their own profile, or on a provider-written page of an official domain that also
        names them; the address must be at an official domain and its part before the @ must match their name.
        Guessed email: otherwise, built from their name and the company's email format. The format comes from
        published name/address pairs, else from email-format pages on the web, else "first.last". Marked
        email_guessed=True with the format used.
"""

import asyncio
import logging
import re
import unicodedata
from collections import Counter
from collections.abc import Callable
from urllib.parse import urlsplit

import httpx

from . import exa, firecrawl
from .exa import Doc
from .progress import progress
from .schemas import Product, Support, SupportEmail, SupportPerson
from .urls import base_domain, host_of

log = logging.getLogger(__name__)

MIN_EMAILS = 2
MAX_EMAILS = 3
MAX_PEOPLE = 3

EMAIL_RE = re.compile(r"(?<![\w.+-])([a-z0-9][a-z0-9._%+-]{0,63})@([a-z0-9-]+(?:\.[a-z0-9-]+)+)", re.I)
# Addresses nobody should write to for help.
SKIP_LOCAL = re.compile(r"^(no-?reply|do-?not-?reply|mailer-daemon|postmaster|abuse|press|media|pr|careers|jobs|recruit\w*|hr|invoice|billing-noreply|unsubscribe|example|user|you|your\w*|name|email|test)$", re.I)
# Ranked first: addresses that are about developer or customer help.
GOOD_LOCAL = re.compile(r"support|help|developer|dev|api|platform|partner|integration|apps?|marketplace|ecosystem|oauth|security|privacy|contact|hello|team", re.I)
# Tried in this order when too few addresses were found.
GUESS_LOCALS = ("support", "help", "developers")
CONTACT_PATHS = ("/contact", "/support", "/contact-us")

# Support people in these countries are listed first, in this order (ISO codes as LinkedIn shows them).
PREFERRED_COUNTRIES = ("US", "GB", "IN")
# A profile's location line, e.g. "Hyderabad, Telangana, India (IN)".
LOCATION_RE = re.compile(r"^(?!#)(.{2,80}?)\s*\(([A-Z]{2})\)\s*$")

ROLE_RE = re.compile(
    r"support|customer success|customer experience|developer relations|devrel|developer advocate|"
    r"partner engineer|solutions engineer|solutions architect|technical account|integration",
    re.I,
)


def _label(local: str) -> str:
    l = local.lower()
    for key, label in (
        ("developer", "Developer support"), ("dev", "Developer support"), ("api", "API support"),
        ("partner", "Partner team"), ("platform", "Platform team"), ("integration", "Integrations team"),
        ("marketplace", "Marketplace team"), ("app", "Apps team"), ("security", "Security"),
        ("privacy", "Privacy"), ("billing", "Billing"), ("sales", "Sales"), ("support", "Support"), ("help", "Support"),
    ):
        if key in l:
            return label
    return "General contact"


# Parts of an official site that users write (forums, Q&A): an address there is not the provider's word.
USER_WRITTEN = re.compile(r"^(community|forums?|discuss|discussions|ideas|answers|groups|users?)\.|/(community|forums?|discuss|t|questions)/", re.I)


def find_emails(docs: list[Doc], official: list[str]) -> list[SupportEmail]:
    """Emails at an official domain, found on a provider-written page of that domain."""
    found: dict[str, SupportEmail] = {}
    for d in docs:
        if base_domain(d.url) not in official or USER_WRITTEN.search(host_of(d.url) + urlsplit(d.url).path):
            continue
        for m in EMAIL_RE.finditer(d.text or ""):
            local, domain = m.group(1).strip("."), m.group(2).lower().rstrip(".")
            if base_domain(f"https://{domain}") not in official or SKIP_LOCAL.match(local):
                continue
            addr = f"{local}@{domain}".lower()
            if addr not in found:
                found[addr] = SupportEmail(address=addr, label=_label(local), source=d.url)
    # Help-type addresses first, then the order they were found in.
    ranked = sorted(found.values(), key=lambda e: not GOOD_LOCAL.search(e.address.split("@")[0]))
    return ranked[:MAX_EMAILS]


async def _read_contact_pages(domain: str) -> list[Doc]:
    """The site's own contact/support pages, read directly. Pages that fail are skipped."""

    async def read(path: str) -> Doc | None:
        url = f"https://{domain}{path}"
        try:
            title, text = await firecrawl.scrape(url, tries=1)
        except firecrawl.FirecrawlError as e:
            log.info("Contact page %s not read: %s", url, e)
            return None
        return Doc(title=title, url=url, text=text, kind="OFFICIAL") if text else None

    return [d for d in await asyncio.gather(*(read(p) for p in CONTACT_PATHS)) if d]


_mx_cache: dict[str, bool | None] = {}


async def _takes_mail(domain: str) -> bool | None:
    """Does the domain publish MX records? None when the lookup itself fails."""
    if domain in _mx_cache:
        return _mx_cache[domain]
    try:
        async with httpx.AsyncClient(timeout=8) as c:
            r = await c.get("https://dns.google/resolve", params={"name": domain, "type": "MX"})
            r.raise_for_status()
            ans = r.json().get("Answer") or []
            ok: bool | None = any(a.get("type") == 15 for a in ans)
    except (httpx.HTTPError, ValueError) as e:
        log.info("MX lookup for %s failed: %s", domain, e)
        ok = None
    _mx_cache[domain] = ok
    return ok


async def _guess_emails(have: list[SupportEmail], domains: list[str]) -> list[SupportEmail]:
    """Common role addresses at the first domain that takes mail, until there are MIN_EMAILS."""
    out: list[SupportEmail] = []
    taken = {e.address for e in have}
    for domain in domains:
        if await _takes_mail(domain) is False:
            continue
        for local in GUESS_LOCALS:
            if len(have) + len(out) >= MIN_EMAILS:
                return out
            addr = f"{local}@{domain}"
            if addr not in taken:
                out.append(SupportEmail(address=addr, label=_label(local), guessed=True))
        return out
    return out


def _mail_domains(emails: list[SupportEmail], official: list[str]) -> list[str]:
    """Domains the company gets mail at: those of the found addresses (most common first), then the official ones."""
    seen = Counter(base_domain("https://" + e.address.split("@")[1]) for e in emails if not e.guessed)
    return list(dict.fromkeys([d for d, _ in seen.most_common()] + official))


def _parse_profile(d: Doc, names: list[str]) -> SupportPerson | None:
    """A profile page's text starts '# Name', then the headline, e.g. 'Technical Support Engineer at Notion'."""
    if not re.search(r"linkedin\.com/in/", d.url, re.I):
        return None
    lines = [l.strip() for l in (d.text or "").splitlines() if l.strip()]
    if len(lines) < 2 or not lines[0].startswith("# "):
        return None
    name, headline = lines[0][2:].strip(), lines[1]
    # The headline is the person's own current description: it must name this provider and a support-type role.
    if not any(re.search(rf"(?<![\w]){re.escape(n)}(?![\w])", headline, re.I) for n in names):
        return None
    if not ROLE_RE.search(headline) or not name or len(name) > 60 or "@" in name:
        return None
    role = re.split(r"\s+[|•·]\s+", headline)[0]
    role = role if len(role) <= 80 else role[:77].rsplit(" ", 1)[0] + "…"
    location, country = "", ""
    for line in lines[2:5]:
        m = LOCATION_RE.match(line)
        if m:
            location, country = m.group(1).strip(), m.group(2)
            break
    person = SupportPerson(name=name, role=role, profile_url=d.url.split("?")[0], location=location, country=country)
    person._profile_text = d.text or ""  # read by find_person_email, never sent
    return person


def _ascii(s: str) -> str:
    return re.sub(r"[^a-z]", "", unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().lower())


def _name_parts(name: str) -> list[str]:
    """'José García-López' → ['jose', 'garcialopez', 'garcia', 'lopez'], parts of 3+ letters."""
    words = re.split(r"[\s,]+", re.sub(r"\(.*?\)", "", name))
    parts = [_ascii(w) for w in words] + [_ascii(x) for w in words for x in w.split("-")]
    return [p for p in dict.fromkeys(parts) if len(p) >= 3]


HONORIFIC = re.compile(r"^(dr|mr|mrs|ms|mx|prof)\.?$", re.I)


def _first_last(name: str) -> tuple[str, str] | None:
    """'Dr. José García-López, PMP 🚀' → ('jose', 'garcialopez'). None if no usable first name."""
    name = re.sub(r"\(.*?\)|\[.*?\]", " ", name).split(",")[0]
    words = [w for w in name.split() if not HONORIFIC.match(w)]
    words = [a for a in (_ascii(w) for w in words) if a]
    # A one-letter last word is a middle/last initial ('Jane D.'): keep it only if nothing else is there.
    if len(words) > 2 and len(words[-1]) == 1:
        words = words[:-1]
    if not words or len(words[0]) < 2:
        return None
    last = words[-1] if len(words) > 1 else ""
    return words[0], (last if len(last) > 1 else "")  # 'Jane D.': no usable last name


# Email formats, by the name the UI shows. Each builds the part before the @ from (first, last).
PATTERNS: dict[str, Callable[[str, str], str]] = {
    "first.last": lambda f, l: f"{f}.{l}",
    "first": lambda f, l: f,
    "flast": lambda f, l: f"{f[0]}{l}",
    "firstlast": lambda f, l: f"{f}{l}",
    "first_last": lambda f, l: f"{f}_{l}",
    "f.last": lambda f, l: f"{f[0]}.{l}",
    "firstl": lambda f, l: f"{f}{l[0]}",
    "first-last": lambda f, l: f"{f}-{l}",
    "last": lambda f, l: l,
}
NEEDS_LAST = {k for k in PATTERNS if k != "first"}
DEFAULT_PATTERN = "first.last"

# How email-format sites (RocketReach, LeadIQ, Hunter…) write each format.
_F = r"\{?first(?:[ _]?name)?\}?"
_L = r"\{?last(?:[ _]?name)?\}?"
_FI = r"\{?(?:f|fi|first[ _]?initial)\}?"
FORMAT_HINTS: list[tuple[str, re.Pattern]] = [
    ("first.last", re.compile(rf"{_F}\.{_L}", re.I)),
    ("first_last", re.compile(rf"\{{?first\}}?_\{{?last\}}?|\{{first(?:_?name)?\}}_\{{last(?:_?name)?\}}", re.I)),
    ("first-last", re.compile(rf"{_F}-{_L}", re.I)),
    ("f.last", re.compile(rf"{_FI}\.{_L}", re.I)),
    ("flast", re.compile(rf"\{{(?:f|fi|first_?initial)\}}\{{last(?:_?name)?\}}|\bflast\b|first[ _]initial(?: of first name)?\s*(?:\+\s*)?last(?:[ _]?name)?\b(?!\.)", re.I)),
    ("firstlast", re.compile(rf"\{{first(?:_?name)?\}}\{{last(?:_?name)?\}}|\bfirstlast\b", re.I)),
    ("firstl", re.compile(rf"\{{first(?:_?name)?\}}\{{(?:l|last_?initial)\}}|\bfirstl\b", re.I)),
    ("first", re.compile(r"\{first(?:_?name)?\}@|\bfirst(?:name)?@|format is \{?first(?:[ _]?name)?\}?(?![\w.{_-])", re.I)),
]


def _pattern_of(local: str, first: str, last: str) -> str | None:
    """Which format turns this name into this address, if any."""
    local = re.sub(r"[^a-z._-]", "", local.lower())
    for key, build in PATTERNS.items():
        if key in NEEDS_LAST and not last:
            continue
        if build(first, last) == local:
            return key
    return None


def _pattern_from_text(text: str) -> str | None:
    """The format an email-format page names most often."""
    counts = Counter()
    for key, rx in FORMAT_HINTS:
        counts[key] += len(rx.findall(text))
    best = counts.most_common(1)
    return best[0][0] if best and best[0][1] else None


async def _pattern_from_web(product: Product, domain: str) -> tuple[str, str] | None:
    """(format, page URL) from email-format pages about this domain."""
    try:
        pages = await exa.search(f"{product.name} {domain} email format", num_results=5, chars=4000)
    except exa.ExaError as e:
        log.warning("Email format search failed: %s", e)
        return None
    votes: Counter = Counter()
    where: dict[str, str] = {}
    for d in pages:
        text = d.text or ""
        if domain not in text.lower():
            continue  # a page about another company's format
        p = _pattern_from_text(text)
        if p:
            votes[p] += 1
            where.setdefault(p, d.url)
    if not votes:
        return None
    best = votes.most_common(1)[0][0]
    return best, where[best]


def _emails_for(text: str, person: SupportPerson, official: list[str]) -> list[str]:
    """Addresses in `text` at an official domain whose part before the @ matches the person's name."""
    parts = _name_parts(person.name)
    if not parts:
        return []
    out = []
    for m in EMAIL_RE.finditer(text or ""):
        local, domain = m.group(1).strip("."), m.group(2).lower().rstrip(".")
        if base_domain(f"https://{domain}") not in official or SKIP_LOCAL.match(local):
            continue
        if any(p in _ascii(local) for p in parts):
            out.append(f"{local}@{domain}".lower())
    return out


async def find_person_email(person: SupportPerson, product: Product, official: list[str]) -> None:
    """Fill in person.email if it is published (see the module docstring). Never raises."""
    if not official:
        return
    found = _emails_for(getattr(person, "_profile_text", ""), person, official)
    if found:
        person.email, person.email_source = found[0], person.profile_url
        return
    try:
        pages = await exa.search(f'"{person.name}" {product.name} email', num_results=3, include_domains=official, chars=6000)
    except exa.ExaError as e:
        log.warning("Email search for a support person failed: %s", e)
        return
    for d in pages:
        if USER_WRITTEN.search(host_of(d.url) + urlsplit(d.url).path):
            continue
        # The page must name the person, so the address is theirs and not a namesake's elsewhere.
        if person.name.lower() not in (d.text or "").lower():
            continue
        found = _emails_for(d.text, person, official)
        if found:
            person.email, person.email_source = found[0], d.url
            return


async def guess_person_emails(people: list[SupportPerson], product: Product, domains: list[str]) -> None:
    """Give everyone without a published address a guessed one at the company's mail domain."""
    todo = [p for p in people if not p.email and _first_last(p.name)]
    if not todo or not domains:
        return
    # Learn the format from published addresses first: they are this company's own.
    votes: Counter = Counter()
    domain_votes: Counter = Counter()
    for p in people:
        if p.email and (fl := _first_last(p.name)):
            local, dom = p.email.split("@", 1)
            if k := _pattern_of(local, *fl):
                votes[k] += 1
                domain_votes[dom] += 1
    if domain_votes:
        domain = domain_votes.most_common(1)[0][0]
    else:
        ok = await asyncio.gather(*(_takes_mail(d) for d in domains))
        domain = next((d for d, m in zip(domains, ok) if m is not False), None)
        if not domain:
            return  # no domain of theirs takes mail: a guess would bounce
    pattern, source = (votes.most_common(1)[0][0], "") if votes else (None, "")
    if not pattern:
        web = await _pattern_from_web(product, domain)
        # Format sites often claim first-name-only addresses; work addresses are generally first and
        # last name, so such a claim is not trusted. (The company's own published addresses still are.)
        pattern, source = web if web and web[0] in NEEDS_LAST and web[0] != "last" else (DEFAULT_PATTERN, "")
    for p in todo:
        first, last = _first_last(p.name)  # type: ignore[misc]
        key = pattern if (last or pattern not in NEEDS_LAST) else "first"
        p.email = f"{PATTERNS[key](first, last)}@{domain}"
        p.email_guessed, p.email_pattern, p.email_source = True, key, source


async def find_people(product: Product, official: list[str]) -> list[SupportPerson]:
    names = [product.name] + [d.split(".")[0] for d in official]
    names = [n for n in dict.fromkeys(n.strip() for n in names) if len(n) >= 3]
    queries = [
        f"{product.name} developer support engineer",
        f"{product.name} customer support specialist",
        # More candidates from the preferred countries, so they can come first when they exist.
        f"{product.name} support engineer in the United States, United Kingdom or India",
    ]
    results = await asyncio.gather(
        *(exa.search(q, num_results=8, include_domains=["linkedin.com"], chars=2000) for q in queries),
        return_exceptions=True,
    )
    people: dict[str, SupportPerson] = {}
    for r in results:
        if isinstance(r, BaseException):
            log.warning("Support people search failed: %s", r)
            continue
        for d in r:
            p = _parse_profile(d, names)
            if p and p.profile_url.lower() not in people:
                people[p.profile_url.lower()] = p
    # Preferred countries first (in PREFERRED_COUNTRIES order); the rest keep their search order.
    rank = {c: i for i, c in enumerate(PREFERRED_COUNTRIES)}
    ordered = sorted(people.values(), key=lambda p: rank.get(p.country, len(rank)))
    chosen = ordered[:MAX_PEOPLE]
    await asyncio.gather(*(find_person_email(p, product, official) for p in chosen))
    return chosen


async def _support_emails(product: Product, official: list[str], docs: list[Doc]) -> list[SupportEmail]:
    if not official:
        return []
    contact_pages: list[Doc] = []
    try:
        contact_pages = await exa.search(
            f"{product.name} contact support email developer help",
            num_results=6,
            include_domains=official,
            chars=6000,
        )
    except exa.ExaError as e:
        log.warning("Support email search failed: %s", e)
    emails = find_emails([*docs, *contact_pages], official)
    if len(emails) < MIN_EMAILS:
        pages = [d for dom in official[:2] for d in await _read_contact_pages(dom)]
        emails = find_emails([*docs, *contact_pages, *pages], official)
    if len(emails) < MIN_EMAILS:
        emails += await _guess_emails(emails, _mail_domains(emails, official))
    return emails


async def find_support(product: Product, official: list[str], docs: list[Doc]) -> Support:
    """Never raises: a failure here only means an empty sidebar block."""
    label = f"Finding {product.name}'s support contacts"
    progress("q-support", label, "running")
    try:
        emails, people = await asyncio.gather(_support_emails(product, official, docs), find_people(product, official))
        await guess_person_emails(people, product, _mail_domains(emails, official))
    except Exception:
        log.exception("Finding support contacts failed")
        progress("q-support", label, "error", "skipped")
        return Support()
    n_found = sum(not e.guessed for e in emails)
    detail = f"{n_found} email{'' if n_found == 1 else 's'} found"
    if n_guessed := len(emails) - n_found:
        detail += f" + {n_guessed} guessed"
    detail += f" · {len(people)} profile{'' if len(people) == 1 else 's'}"
    if people:
        n_pub = sum(bool(p.email) and not p.email_guessed for p in people)
        n_guess = sum(p.email_guessed for p in people)
        detail += f" ({n_pub} published, {n_guess} guessed email{'' if n_guess == 1 else 's'})"
    progress("q-support", label, "done", detail)
    return Support(emails=emails, people=people)
