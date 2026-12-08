"""The two jobs the API runs, with progress reported through app.progress.

identify:  1 Exa search → identify_agent picks the product.
check:     before research: 1 Exa search (official domains first) → oauth_check_agent says whether the product
           offers OAuth to third-party apps. A saved guide counts as "yes" without a search.
research:  saved guide younger than CACHE_DAYS? serve it. Otherwise a fixed plan of 6 Exa searches
           (official domains first) finds the pages with their text; Firecrawl reads only the pages Exa
           returned little text for → research_agent writes the Guide, with up to MAX_FOLLOWUP_SEARCHES
           extra searches of its own → saved to Postgres.
           The check starts those searches and reads in the background (prefetch), so research usually
           finds its pages ready.
"""

import asyncio
import logging
import time
from dataclasses import dataclass

from pydantic_ai.usage import UsageLimits

from . import db, draft, exa, firecrawl, parties, rag, support, trusted, verify
from .agents import (
    ResearchDeps,
    check_settings,
    format_docs,
    identify_agent,
    identify_settings,
    model,
    oauth_check_agent,
    research_agent,
    research_settings,
)
from .config import get_settings
from .exa import Doc
from .progress import progress, set_emitter
from .schemas import IdentifyResult, OAuthCheck, Product, SavedGuide
from .urls import base_domain, host_of, is_url_like, norm_url, sister_domains

log = logging.getLogger(__name__)
_background: set[asyncio.Task] = set()  # keeps background indexing tasks alive until they finish


class UserError(Exception):
    """A failure worth showing to the user as-is."""


# ---------------------------------------------------------------- identify


async def identify(query: str) -> IdentifyResult:
    label = f"Searching for “{query}”"
    progress("search", label, "running")
    domain = None
    if is_url_like(query):
        domain = base_domain(query if query.lower().startswith("http") else f"https://{query}")
    results = await exa.search(
        f"{query} official website and developer API documentation",
        num_results=8,
        chars=600,
        include_domains=[domain] if domain else None,
    )
    progress("search", label, "done", f"{len(results)} results")
    if not results:
        return IdentifyResult(status="not_found", candidates=[])

    progress("pick", "Identifying the product", "running")
    listing = "\n\n".join(f"[{i}] {r.title}\nURL: {r.url}\n{r.text[:600]}" for i, r in enumerate(results, 1))
    run = await identify_agent.run(
        f"The developer typed: {query!r}\n\nSearch results:\n{listing}",
        model=model(),
        model_settings=identify_settings(),
        usage_limits=UsageLimits(request_limit=3),
    )
    progress("pick", "Identifying the product", "done")

    # Only keep URLs that came back from the search.
    seen_domains = {base_domain(r.url) for r in results}
    out = run.output
    for c in out.candidates:
        if c.website and base_domain(c.website) not in seen_domains:
            c.website = ""
        if c.developer_portal and base_domain(c.developer_portal) not in seen_domains:
            c.developer_portal = ""
    out.candidates = out.candidates[:3]
    # Well-known brokers, unified APIs, sign-in and workflow platforms are classified by domain, not by the model.
    for c in out.candidates:
        c.party = parties.known(c.website, c.developer_portal) or c.party
    return out


# ---------------------------------------------------------------- OAuth check


def official_domains(product: Product) -> list[str]:
    return list(dict.fromkeys(d for d in (base_domain(product.website), base_domain(product.developer_portal)) if d))


async def check_oauth(product: Product) -> OAuthCheck:
    """Does the product let third-party apps connect over OAuth? Run before the (long) research."""
    label = f"Checking whether {product.name} supports OAuth"
    progress("oauth-check", label, "running")

    # Not a provider: the developer chose to research it anyway, so whether it offers OAuth to apps doesn't decide it.
    if product.party != "provider":
        progress("oauth-check", label, "done", "Skipped · not a provider")
        return OAuthCheck(status="yes", reason="Not a provider: researching OAuth setup through it.")

    if await db.latest_guide(product, get_settings().cache_days):
        progress("oauth-check", label, "done", "Yes · saved guide on file")
        return OAuthCheck(status="yes", methods=["OAuth"], reason="A saved OAuth guide exists for this product.")

    # Research usually follows a "yes": start finding and reading its pages now, while the check runs.
    start_prefetch(product)

    official = official_domains(product)
    query = f"{product.name} API authentication: OAuth 2.0 authorization for third-party apps, API keys, access tokens"
    results = await exa.search(query, num_results=5, include_domains=official or None, chars=3000)
    if not results and official:
        results = await exa.search(query, num_results=5, chars=3000)
    if not results:
        progress("oauth-check", label, "done", "Unclear · no pages found")
        return OAuthCheck(status="unclear", reason="No pages about its API authentication were found.")

    for d in results:
        d.kind = "OFFICIAL" if base_domain(d.url) in official else "COMMUNITY"
    listing = "\n\n".join(f"[{i}] {d.kind} · {d.title}\nURL: {d.url}\n{d.text}" for i, d in enumerate(results, 1))
    run = await oauth_check_agent.run(
        f"Product: {product.name} ({product.website or product.developer_portal})\n\nSearch results:\n{listing}",
        model=model(),
        model_settings=check_settings(),
        usage_limits=UsageLimits(request_limit=3),
    )
    out = run.output

    # Only a URL from the results may be cited; a "no" needs an official page behind it, or it is "unclear".
    by_url = {norm_url(d.url): d for d in results}
    src = by_url.get(norm_url(out.source)) if out.source else None
    if not src:
        out.source, out.evidence = "", ""
    if out.status == "no" and (not src or src.kind != "OFFICIAL"):
        out.status = "unclear"
    out.methods = [m.strip() for m in out.methods if m.strip()][:5]

    if out.status == "no":
        drop_prefetch(product)  # no research will follow: stop spending on its pages
    word = {"yes": "Yes", "no": "No", "unclear": "Unclear"}[out.status]
    progress("oauth-check", label, "done", f"{word} · {', '.join(out.methods)}" if out.methods else word)
    return out


# ---------------------------------------------------------------- research


@dataclass
class PlanItem:
    id: str
    label: str
    query: str
    n: int
    official_only: bool
    domains: list[str] | None = None  # search only these sites


def research_plan(name: str, notes: str = "", party: str = "provider") -> list[PlanItem]:
    focus = [PlanItem("q-focus", "Looking into your particular question", f"{name} OAuth: {notes[:200]}", 3, False)] if notes else []
    if party != "provider":
        # Brokers, unified APIs, sign-in and workflow platforms: how OAuth is set up through them.
        return focus + [
            PlanItem("q-setup", f"Reading {name}'s docs on connecting a provider", f"{name} docs: connect an integration with OAuth, set up auth config", 4, True),
            PlanItem("q-byo", f"Reading {name}'s docs on using your own OAuth app", f"{name} use your own OAuth app credentials: custom client ID and secret, callback redirect URL", 4, True),
            PlanItem("q-scopes", f"Reading {name}'s scopes and permissions docs", f"{name} OAuth scopes permissions for integrations", 3, True),
            PlanItem("q-server", f"Checking whether {name} is an OAuth server itself", f"{name} OAuth provider for third-party apps: register an OAuth application", 3, True),
            PlanItem("q-changes", f"Scanning {name}'s changelog for OAuth changes", f"{name} changelog OAuth or authentication changes", 2, True),
            PlanItem("q-forums", "Reading Reddit, Stack Overflow and GitHub threads", f"{name} OAuth setup error fix", 4, False,
                     ["reddit.com", "stackoverflow.com", "github.com"]),
            PlanItem("q-videos", "Looking for walkthrough videos and blog posts", f"{name} OAuth integration tutorial walkthrough", 3, False,
                     ["youtube.com", "dev.to", "medium.com", "hashnode.dev"]),
        ]
    return focus + [
        PlanItem("q-setup", f"Reading {name}'s OAuth setup docs", f"{name} OAuth: create an app, get client ID and secret, set redirect URL", 4, True),
        PlanItem("q-scopes", f"Reading {name}'s scopes and permissions reference", f"{name} OAuth scopes and permissions reference", 3, True),
        PlanItem("q-market", f"Checking {name}'s marketplace and listing rules", f"{name} app marketplace or app directory: submit app for review, listing requirements", 4, True),
        PlanItem("q-review", f"Checking {name}'s app review and verification process", f"{name} OAuth app review, verification and approval process", 3, True),
        PlanItem("q-changes", f"Scanning {name}'s changelog for OAuth changes", f"{name} developer changelog OAuth or authentication changes", 2, True),
        PlanItem("q-community", "Looking for community reports on the review process", f"{name} OAuth app review approval experience problems", 3, False),
        PlanItem("q-forums", "Reading Reddit, Stack Overflow and GitHub threads", f"{name} OAuth app setup error fix", 4, False,
                 ["reddit.com", "stackoverflow.com", "github.com"]),
        PlanItem("q-videos", "Looking for walkthrough videos and blog posts", f"{name} OAuth integration tutorial walkthrough", 3, False,
                 ["youtube.com", "dev.to", "medium.com", "hashnode.dev"]),
    ]


# Words in a docs page's address or title that mark it as one the guide needs, with a weight each.
PAGE_WORDS = {
    "oauth": 3, "authoriz": 3, "scope": 2, "permission": 2, "consent": 2, "review": 2, "verif": 2,
    "marketplace": 2, "app-directory": 2, "app directory": 2, "publish": 2, "listing": 1, "distribut": 1,
    "redirect": 1, "token": 1, "capabilit": 1, "client-credential": 1, "submit": 1,
}


async def map_official(product: Product, official: list[str]) -> list[Doc]:
    """Find the OAuth, scopes and review pages from the docs site's own page list, not only from search."""
    root = product.developer_portal or product.website
    if not root or not official:
        return []
    label = f"Listing {host_of(root)}'s docs pages"
    progress("q-map", label, "running")
    try:
        found = await asyncio.gather(firecrawl.map_site(root, search="oauth"), firecrawl.map_site(root, search="app review publish"))
    except firecrawl.FirecrawlError as e:
        progress("q-map", label, "error", str(e))
        return []
    scored: dict[str, tuple[int, str, str]] = {}
    for url, title in (x for group in found for x in group):
        if base_domain(url) not in official:
            continue
        hay = f"{url} {title}".lower()
        score = sum(w for word, w in PAGE_WORDS.items() if word in hay)
        key = norm_url(url)
        if score >= 2 and score > scored.get(key, (0, "", ""))[0]:
            scored[key] = (score, url, title)
    best = sorted(scored.values(), key=lambda x: -x[0])[:6]
    docs = [Doc(title=title, url=url, text="", kind="OFFICIAL") for _, url, title in best]
    progress("q-map", label, "done", f"{len(docs)} page{'' if len(docs) == 1 else 's'} found · {host_of(root)}" if docs else "nothing found")
    return docs


def rank(d: Doc) -> int:
    """Official pages first, then trusted guides, then community pages."""
    return {"OFFICIAL": 0, "TRUSTED": 1}.get(d.kind, 2)


# Exa text at least this long is used as is; shorter (or none) means Firecrawl reads the page.
EXA_TEXT_MIN = 1500


async def find_and_read(product: Product, official: list[str], plan: list[PlanItem], *, with_map: bool = True, skip: set[str] | None = None) -> list[Doc]:
    """Run the searches in `plan` (and the docs-site listing), then fill in each page's text.

    Exa returns page text with the search, so most pages need no second fetch; Firecrawl reads the rest
    (docs-site listing results, and pages Exa returned little text for). Pages whose URL is in `skip` are
    left out. Returns pages with text, official first. No total-size cap: the caller applies it.
    """
    s = get_settings()
    off = official or None
    sem = asyncio.Semaphore(6)  # Exa searches at a time

    async def run(p: PlanItem) -> list[Doc]:
        async with sem:
            progress(p.id, p.label, "running")
            try:
                inc, exc = (p.domains, None) if p.domains else (off, None) if p.official_only else (None, off)
                docs = await exa.search(p.query, num_results=p.n, include_domains=inc, exclude_domains=exc, chars=s.page_chars)
                # If the official-domain filter finds nothing, widen to the whole web once.
                if not docs and p.official_only:
                    docs = await exa.search(p.query, num_results=p.n, chars=s.page_chars)
            except exa.ExaError as e:
                progress(p.id, p.label, "error", str(e))
                return []
            hosts = ", ".join(list(dict.fromkeys(host_of(d.url) for d in docs))[:3])
            progress(p.id, p.label, "done", f"{len(docs)} page{'' if len(docs) == 1 else 's'} found · {hosts}" if docs else "nothing found")
            for d in docs:
                d.kind = "OFFICIAL" if base_domain(d.url) in official else "COMMUNITY"
            return docs

    async def no_map() -> list[Doc]:
        return []

    async def trusted_guide() -> list[Doc]:
        """Composio's setup guide for this product, if it has one (a TRUSTED source)."""
        if not with_map or any(base_domain(trusted.INDEX_URL) == d for d in official):
            return []  # researching Composio itself: its pages are OFFICIAL already
        label = "Checking Composio's OAuth guides"
        progress("q-trusted", label, "running")
        doc = await trusted.guide_for(product.name)
        progress("q-trusted", label, "done", f"Found · {doc.url.removeprefix('https://')}" if doc else "none for this product")
        return [doc] if doc else []

    mapped, guide, *found = await asyncio.gather(
        map_official(product, official) if with_map else no_map(), trusted_guide(), *(run(p) for p in plan)
    )
    # Pages from the site's own list go first: they are official and picked for exactly these topics.
    found = [mapped, guide, *found]
    for d in (d for group in found for d in group):
        if d.kind == "COMMUNITY" and trusted.is_trusted(d.url):
            d.kind = "TRUSTED"

    # Dedupe before reading, so no page is fetched twice. Official first. A page found both by the
    # listing (no text) and by Exa (with text) keeps Exa's text.
    seen: dict[str, Doc] = {}
    for d in sorted((d for group in found for d in group), key=rank):
        key = norm_url(d.url)
        if skip and key in skip:
            continue
        if key not in seen:
            seen[key] = d
        elif len(d.text) > len(seen[key].text):
            seen[key].text = d.text
    unique = list(seen.values())
    if not unique:
        return []

    need = [d for d in unique if len(d.text) < EXA_TEXT_MIN]
    if need:
        label = f"Reading {len(need)} more page{'' if len(need) == 1 else 's'} with Firecrawl"
        progress("read", label, "running")
        read, errors = await firecrawl.read_pages(
            need, on_page=lambda n, d: progress("read", label, "running", f"{n} of {len(need)} · {host_of(d.url)}")
        )
        progress("read", label, "done", f"{len(read)} read" + (f", {len(errors)} unreadable" if errors else ""))
    # A page Firecrawl could not read keeps whatever text Exa gave it.
    return [d for d in unique if d.text]


def cap_text(docs: list[Doc]) -> list[Doc]:
    """Cap the total text given to the agent. Official pages come first, so they win."""
    budget = get_settings().total_chars
    out: list[Doc] = []
    for d in sorted(docs, key=rank):
        if budget <= 0:
            break
        d.text = d.text[:budget]
        budget -= len(d.text)
        out.append(d)
    return out


# ---------------------------------------------------------------- prefetch: research pages found during the check

PREFETCH_TTL = 600  # seconds a prefetch waits for its research before it is thrown away
_prefetch: dict[str, tuple[float, asyncio.Task]] = {}


def _pkey(product: Product) -> str:
    return f"{product.name.strip().lower()}|{','.join(official_domains(product))}"


def _forget(task: asyncio.Task) -> None:
    # Read a failed prefetch's error, so asyncio does not log "exception was never retrieved".
    if not task.cancelled() and task.exception():
        log.warning("Prefetch failed: %s", task.exception())


def start_prefetch(product: Product) -> None:
    now = time.monotonic()
    for k, (t0, task) in list(_prefetch.items()):
        if now - t0 > PREFETCH_TTL:
            task.cancel()
            del _prefetch[k]
    key = _pkey(product)
    if key in _prefetch:
        return

    async def job() -> list[Doc]:
        set_emitter(None)  # runs past the check's stream: report nothing
        return await find_and_read(product, official_domains(product), research_plan(product.name, party=product.party))

    task = asyncio.create_task(job())
    task.add_done_callback(_forget)
    _prefetch[key] = (now, task)


def take_prefetch(product: Product) -> asyncio.Task | None:
    entry = _prefetch.pop(_pkey(product), None)
    if not entry or time.monotonic() - entry[0] > PREFETCH_TTL:
        return None
    return entry[1]


def drop_prefetch(product: Product) -> None:
    entry = _prefetch.pop(_pkey(product), None)
    if entry:
        entry[1].cancel()


async def gather_docs(product: Product, official: list[str], notes: str = "") -> list[Doc]:
    """The pages to write the guide from: a finished (or still running) prefetch if there is one."""
    pre = take_prefetch(product)
    docs: list[Doc] | None = None
    if pre:
        label = "Finding and reading the docs pages"
        if not pre.done():
            progress("read", label, "running", "started during the OAuth check")
        try:
            docs = await pre
            progress("read", label, "done", f"{len(docs)} pages ready")
        except Exception:  # noqa: BLE001 - fall back to a fresh run, which reports its own errors
            docs = None
    if docs is None:
        return cap_text(await find_and_read(product, official, research_plan(product.name, notes, product.party)))
    if notes:
        # The prefetch ran the fixed plan; add the developer's own question on top.
        focus = [p for p in research_plan(product.name, notes, product.party) if p.id == "q-focus"]
        docs += await find_and_read(product, official, focus, with_map=False, skip={norm_url(d.url) for d in docs})
    return cap_text(docs)


async def research(product: Product, refresh: bool = False, notes: str = "") -> SavedGuide:
    s = get_settings()
    notes = notes.strip()

    # A saved guide was not written for this developer's question, so a note always means fresh research.
    if not refresh and not notes:
        cached = await db.latest_guide(product, s.cache_days)
        # A guide written before the product was classified (or as another kind) is researched again.
        if cached and cached.guide.product.party == product.party:
            day = cached.created_at.date().isoformat() if cached.created_at else ""
            progress("cache", f"Loaded the saved {product.name} guide from {day}", "done")
            return cached

    t0 = time.monotonic()
    timing: dict[str, float] = {}

    def lap(stage: str, since: float) -> float:
        now = time.monotonic()
        timing[stage] = now - since
        return now

    official = official_domains(product)
    docs = await gather_docs(product, official, notes)
    t = lap("pages", t0)
    if not docs:
        raise UserError(f"No readable pages about {product.name}'s OAuth setup were found. Check the product's website and try again.")
    # Sister domains of the same company (notion.so next to notion.com) count as official too.
    official_text = "\n".join(d.text for d in docs if d.kind == "OFFICIAL")
    extra = sister_domains(official, [d.url for d in docs], official_text)
    if extra:
        official += extra
        for d in docs:
            if base_domain(d.url) in extra:
                d.kind = "OFFICIAL"
        progress("official", f"Also official: {', '.join(extra)}", "done")
    n_official = sum(d.kind == "OFFICIAL" for d in docs)
    progress("collect", f"Collected {len(docs)} pages ({n_official} official)", "done")

    # Support contacts are looked up while the guide is written, so they add no wait.
    support_task = asyncio.create_task(support.find_support(product, official, list(docs)))

    progress("write", "Writing the guide from the sources", "running")
    deps = ResearchDeps(product=product, official=official, docs=docs, searches_left=s.max_followup_searches)
    what = parties.WHAT[product.party]
    prompt = (
        (
            f"Provider (confirmed by the developer):\n{product.model_dump_json(indent=2)}\n\n"
            if product.party == "provider"
            else f"Product (confirmed by the developer): {product.name} is NOT A PROVIDER but {what}. "
            f"Follow the NOT A PROVIDER rule.\n{product.model_dump_json(indent=2)}\n\n"
        )
        + (f"The developer's particular issues or use cases (address them directly in the guide, citing sources):\n{notes}\n\n" if notes else "")
        + f"Today is {deps.today}. Write the guide from these source documents.\n\n"
        f"SOURCE DOCUMENTS\n{format_docs(docs)}"
    )
    try:
        run = await research_agent.run(
            prompt,
            deps=deps,
            model=model(),
            model_settings=research_settings(),
            # Fixed budget: follow-up searches + the final answer + room for output retries.
            usage_limits=UsageLimits(request_limit=s.max_followup_searches + 4),
            # Sends the guide to the browser as it is written, so the developer can start reading.
            event_stream_handler=draft.guide_relay("write", "Writing the guide from the sources"),
        )
    except BaseException:
        support_task.cancel()
        raise
    progress("write", "Writing the guide from the sources", "done")
    guide = run.output
    guide.product.party = product.party  # the confirmed kind, not the model's copy
    t = lap("write", t)

    # Plain checks, no model: quotes really on their pages, scope names in the docs, endpoints that answer.
    label = "Checking quotes, scopes and endpoints against the docs"
    progress("verify", label, "running")
    quoted, n_steps = verify.check_evidence(guide, deps.docs)
    scopes_found, n_scopes = verify.check_scopes(guide, deps.docs)
    snippets_ok, n_snippets = verify.check_snippets(guide, deps.docs)
    verify.check_localhost(guide, deps.docs)
    try:
        await verify.check_endpoints(guide)
    except Exception:  # a check that cannot run must not cost the user their guide
        log.exception("Endpoint check failed")
    o = guide.oauth
    ends = "endpoints answer" if o.auth_url_check == o.token_url_check == "ok" else f"authorize: {o.auth_url_check}, token: {o.token_url_check}"
    detail = (
        f"{quoted}/{n_steps} steps quoted"
        + (f" · {scopes_found}/{n_scopes} scopes found" if n_scopes else "")
        + (f" · {snippets_ok}/{n_snippets} snippets' URLs found" if n_snippets else "")
        + f" · {ends}"
    )
    progress("verify", label, "done", detail)
    t = lap("verify", t)
    guide.support = await support_task
    lap("support wait", t)

    duration_ms = int((time.monotonic() - t0) * 1000)
    log.info(
        "Research timing for %s: %s · total %.1fs · %d pages · %d follow-up searches",
        product.name, " · ".join(f"{k} {v:.1f}s" for k, v in timing.items()), duration_ms / 1000, len(docs), deps.followups,
    )
    try:
        saved = await db.save_guide(guide, deps.docs, model=s.kimi_model, followups=deps.followups, duration_ms=duration_ms, product=product)
        if saved and saved.id and rag.enabled:
            # Index the pages for the guide chat in the background: the guide opens without waiting.
            task = asyncio.create_task(rag.index_guide(saved.id))
            _background.add(task)
            task.add_done_callback(_background.discard)
    except Exception:  # a storage failure must not cost the user their guide
        log.exception("Saving the guide failed")
        saved = None
    return saved or SavedGuide(guide=guide, model=s.kimi_model)
