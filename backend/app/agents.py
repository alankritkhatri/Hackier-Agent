"""The two Pydantic AI agents, both backed by Kimi through its OpenAI-compatible API.

identify_agent  → which product the developer means (no tools, typed IdentifyResult).
research_agent  → writes the Guide from pages Exa found and Firecrawl read. It has one tool, `search_docs`,
                  for gaps those pages leave, capped by `max_followup_searches`. An output validator
                  enforces that every cited URL is a page the agent actually read.
"""

from dataclasses import dataclass, field
from datetime import date

import httpx
from openai import AsyncOpenAI
from pydantic_ai import Agent, ModelRetry, PromptedOutput, RunContext
from pydantic_ai.models.openai import OpenAIChatModel, OpenAIChatModelSettings
from pydantic_ai.providers.moonshotai import MoonshotAIProvider

from . import exa, firecrawl, trusted
from .config import get_settings
from .exa import Doc
from .progress import progress
from .ratelimit import RateLimitedTransport
from .schemas import Guide, IdentifyResult, OAuthCheck, Product, SourceRef
from .urls import base_domain, host_of, norm_url

# ---------------------------------------------------------------- model


def build_model() -> OpenAIChatModel:
    s = get_settings()
    http = httpx.AsyncClient(
        transport=RateLimitedTransport(s.kimi_rpm, s.kimi_concurrency),
        timeout=httpx.Timeout(600, connect=15),  # high-effort reasoning over ~90k chars takes a while
    )
    openai_client = AsyncOpenAI(base_url=s.kimi_base_url, api_key=s.kimi_api_key or "missing", http_client=http, max_retries=4)
    return OpenAIChatModel(s.kimi_model, provider=MoonshotAIProvider(openai_client=openai_client))


# Built lazily so the app starts (in demo mode) without keys.
_model: OpenAIChatModel | None = None


def model() -> OpenAIChatModel:
    global _model
    if _model is None:
        _model = build_model()
    return _model


# ---------------------------------------------------------------- identify

identify_agent = Agent(
    output_type=IdentifyResult,
    name="identify",
    retries=2,
    instructions=(
        "You identify which software product a developer means so they can integrate with it over OAuth. "
        "You are given web search results. Use only URLs that appear in those results; never invent one. "
        "'developer_portal' is the official developer or API docs URL, or '' if none appears in the results. "
        "'description' is one plain sentence. For 'ambiguous', list 2-3 products, most likely first. "
        "'party' is what the product IS in an OAuth connection, judged from what it mainly does: 'provider' "
        "when it holds its users' own data and other apps connect to it; 'broker', 'unified_api', 'identity' or "
        "'workflow' when it sits between apps and providers. A product that merely offers an API is still a "
        "'provider'. When unsure, say 'provider'."
    ),
    defer_model_check=True,
)


@identify_agent.output_validator
def require_candidates(out: IdentifyResult) -> IdentifyResult:
    if out.status != "not_found" and not out.candidates:
        raise ModelRetry(f"status is {out.status!r} but candidates is empty. List the product(s) with name, website, developer_portal and description.")
    return out


# ---------------------------------------------------------------- OAuth check

oauth_check_agent = Agent(
    output_type=OAuthCheck,
    name="oauth_check",
    retries=2,
    instructions=(
        "You decide whether third-party apps can connect to a product over OAuth (an authorization flow where "
        "a user grants an app access, e.g. OAuth 2.0 authorization code). Use only the search results given. "
        "Say 'no' only when an OFFICIAL result shows the API uses other methods (API keys, personal tokens, "
        "basic auth) and no OAuth. If the results do not settle it, say 'unclear'. 'source' must be a URL from "
        "the results; 'evidence' is copied word for word from that result. Facts, not paragraphs."
    ),
    defer_model_check=True,
)


@oauth_check_agent.output_validator
def require_check_source(out: OAuthCheck) -> OAuthCheck:
    if out.status != "unclear" and not (out.source and out.evidence):
        raise ModelRetry(f"status is {out.status!r}: give 'source' (a result URL) and 'evidence' (a sentence quoted from it), or say 'unclear'.")
    if not out.methods and out.status != "unclear":
        raise ModelRetry("List the authentication methods the results mention in 'methods'.")
    return out


# ---------------------------------------------------------------- research


@dataclass
class ResearchDeps:
    product: Product
    official: list[str]  # base domains that count as OFFICIAL
    docs: list[Doc]  # every page read so far: the only URLs the guide may cite
    today: str = field(default_factory=lambda: date.today().isoformat())
    searches_left: int = 2
    followups: int = 0

    def kind_of(self, url: str) -> str:
        if base_domain(url) in self.official:
            return "OFFICIAL"
        return "TRUSTED" if trusted.is_trusted(url) else "COMMUNITY"


RESEARCH_INSTRUCTIONS = """\
You write a guide on how a developer creates and gets approval for an OAuth app with a given provider.
You do not browse. You are given source documents that were retrieved for you, and a `search_docs` tool
for a small number of follow-up searches when the documents leave an important gap (for example no
scopes reference or no review process). Do not search for things the documents already answer.

Use ONLY the documents (including follow-up results). Prefer those marked OFFICIAL (developer docs, app
review or marketplace pages, changelogs). Use COMMUNITY ones only to add gotchas or fill gaps, and never
let them override an official page. TRUSTED documents are Composio's OAuth guides for this
provider: a REFERENCE, not a text to reuse. Use them to check that the guide covers everything (steps,
fields, scopes, review requirements) and to know what to look for in the OFFICIAL docs. Write every step in
your own words from the OFFICIAL docs; never copy or closely paraphrase a TRUSTED guide's wording or step
order. Cite a TRUSTED page as a step's "source" only when no OFFICIAL document covers that step. They are
written for connecting to Composio: never bring Composio's callback URL (backend.composio.dev), "Auth
Config" or Composio dashboard steps into the guide (unless the provider is Composio). When TRUSTED and
OFFICIAL disagree, OFFICIAL wins. Never invent URLs, timelines or requirements. If something is not in
the documents, say so and use "contact provider".

Rules:
- Write facts, not paragraphs. Summary fields and key_facts are short phrases within their word limits;
  step details are 1-2 sentences of at most 30 words each (the UI shows each sentence as a bullet); join
  related clicks into one sentence instead of one bullet per click. Skip the obvious: logging in, clicking
  "Save", "Next" or "Create", switching tabs, and anything a developer would do without being told. Don't
  repeat in the detail what the "fields" list already covers. Gotchas are at most 1 per step, only what
  breaks the setup or can't be undone, one sentence of at most 25 words. No filler, no hedging prose.
- "key_facts" are decisions or actions the developer must take before starting, not descriptions, e.g.
  "Decide now: any workspace or only yours (can't change later)" or "Have a privacy policy URL ready".
- Every step tells the developer exactly where to start and what to click, as an ordered action:
  where to go (the exact page URL from the documents), what to sign in with if needed, then the menu path
  and button names in the provider's own words. Step 1 always starts with the URL to open and names the
  account only when a specific one is required, e.g. "As a workspace owner, open
  https://www.notion.so/profile/integrations and click "New integration"." Later steps say where they happen ("In the integration's
  Configuration tab, ...", "On the same page, ..."). Put UI labels in double quotes, e.g. click "Save".
  Never write a step that only describes a decision or a concept without the action and the place to do it.
  If the documents do not give the URL or button name, say "contact provider" for it; never invent one.
- Provider-side steps (forms, settings, review) are detailed. Steps about writing code (implement the OAuth
  flow, exchange or refresh tokens) stay to 1-2 short sentences and use the official doc for that code as source.
- Every step has "who", "time" (a duration such as "5 min", or "Wait 5-10 days" for a review wait),
  "confidence" and "source". Use "" for a time you cannot find; never guess one.
- "where" splits the work into two hand-offs: "console" steps happen in the provider's website (done by a
  person or a browser agent), "code" steps happen in the developer's codebase (done by a coding agent),
  "review" steps are the provider's review. Never mix both in one step: split it. Give console steps their
  "console_url" when the documents name the page.
- "snippets": every "code" step gets the same code in "python", "typescript" (Node), "go", "java", "csharp",
  "php" and "ruby" (add "curl" when the step is a plain HTTP request, such as the token exchange). Each uses
  that language's standard HTTP client (requests or httpx, fetch, net/http, java.net.http, HttpClient, curl or
  Guzzle, Net::HTTP) unless the documents show an official SDK for it. Keep each short: at most 20 lines for
  python and typescript, 25 for the others, no comments that restate the code. Runnable, with only the endpoints,
  parameters, headers and scopes the documents state; use the provider's official SDK only if the documents
  show it. Read credentials and the redirect URI from environment variables, never literal values; use the
  OAuth endpoint URLs exactly as in "oauth". Console and review steps have no snippets.
- "fields": for a step where the developer fills in a form on the provider's side, list only the fields
  that need a decision or a specific value (e.g. redirect URIs, app type, install scope), as the documents
  name them. Skip self-explanatory ones like name, logo or description. Use "unknown" for required/changeable_later when the documents do not say.
- "difficulty" is 0 (trivial) to 4 (very hard, e.g. a security assessment).
- "confidence": "verified" = stated on an OFFICIAL document, "sourced" = only in a TRUSTED or COMMUNITY document,
  "uncertain" = inferred or not clearly stated.
- Steps are ordered, 4-8 of them; merge small steps that happen on the same page. Each step's "source" is the exact URL of the document that supports it,
  and "evidence" is one sentence copied word for word from that document. Code checks every quote against
  the page: a step whose quote is not there is marked uncertain, so copy, never paraphrase.
- Documents may show "Published". When documents disagree, the newer OFFICIAL one wins. A COMMUNITY
  document published more than 2 years before today may be outdated: say so if you use it.
- "conflicts": only for facts the developer acts on (review time, token expiry, required items) where two
  OFFICIAL documents disagree, or where no OFFICIAL document says and COMMUNITY ones disagree. If an
  OFFICIAL document states it, use that value and don't list a conflict. Give each one "advice": which
  value to go with and why, or what to check.
- "community_tips": up to 6 practical tips from COMMUNITY documents (Reddit, GitHub issues, Stack Overflow,
  YouTube, blogs) that the official docs don't say: a real error and its fix, how the review actually went,
  a workaround. Skip generic advice and anything the steps already cover. "kind" is where it comes from.
- Scope names are copied exactly as the documents write them; code checks each one against the docs.
- "localhost_redirect": whether a redirect URI may use localhost or 127.0.0.1 for local development. "yes" or
  "no" only when a document says so (e.g. "HTTPS required except for localhost"); otherwise "unknown". Code
  checks that the documents mention localhost or loopback at all.
- "process" is the whole journey in 4-6 ordered phases (register, configure, build and test, review or
  listing, go live), each a 5-8 word title naming this provider's real things (its app type, portal,
  marketplace, review wait), e.g. "Create a public connection in Developer portal" or "Live after 5-10
  business days of review". Skip review phases the provider does not have. "steps" lists the step numbers
  each phase covers; every step belongs to exactly one phase.
- "setup_flow" is a diagram of the SETUP journey for THIS provider, not the runtime sign-in: where the
  developer goes and what moves between places, in order. Actors are you (the developer), the provider's
  developer console, your app (the codebase), any broker dashboard, the review or marketplace, and your users
  once live. Links are hand-offs, e.g. you -> console "Create the integration" (steps [1]), console -> your app
  "Copy credentials" with chip "Client ID + secret", your app -> review "Submit for review". Pick the real
  "kind": a platform that holds OAuth apps for you (Composio, Nango, Merge, Paragon) is "broker" (e.g. you ->
  Composio dashboard "Create auth config", Composio -> your app "API key"); an app installed into a workspace
  or org is "app_install". Chips use the provider's own words. "steps" on actors and links are the guide step
  numbers done there, so the diagram links to them; every step appears on at least one actor or link.
  "domain" is a real domain from the documents, for the logo.
- Every glossary "term" must appear verbatim in at least one step's title or detail.
- NOT A PROVIDER: when the prompt says the product is a broker, unified API, sign-in platform or workflow
  platform, the developer chose to research it anyway. Write the guide on setting up OAuth THROUGH it, as
  its own docs describe: connecting a provider with the developer's own OAuth app (custom or "bring your
  own" credentials: what to create at the provider, the platform's callback URL to register there, where
  the client ID and secret go, which scopes to request), then calling it from the app. Only if its docs
  show it acting as an OAuth server for third-party apps (e.g. "Sign in with <platform>" or an OAuth app
  directory), cover that instead and say so in key_facts. The first key_fact names what it is, e.g. "Auth
  broker: holds your OAuth apps for other providers". "marketplace" is the platform's own integration or
  app directory, if any. The same rules apply: only what the documents say, cited.
- "draft_email_to_provider" is a short, polite email asking about anything the documents did not answer.
- "sources": every document you used.
- Never use a URL that is not in the documents, except OAuth endpoint URLs stated in them.
"""

research_agent = Agent(
    # Prompted (JSON as text), not a tool call: Kimi writes tool-call arguments in alphabetical key order,
    # but text JSON in the schema's order, so the summary and steps stream to the browser first.
    output_type=PromptedOutput(Guide),
    deps_type=ResearchDeps,
    name="research",
    retries=2,
    instructions=RESEARCH_INSTRUCTIONS,
    defer_model_check=True,
)


@research_agent.tool
async def search_docs(ctx: RunContext[ResearchDeps], query: str, official_only: bool = True) -> str:
    """Search the web for pages that fill a gap in the source documents.

    Args:
        query: What to look for, including the provider's name, e.g. "Acme OAuth scopes list".
        official_only: True to search only the provider's own domains, False for community sources.
    """
    d = ctx.deps
    if d.searches_left <= 0:
        return "No searches left. Write the guide from the documents you have and mark gaps as 'contact provider'."
    d.searches_left -= 1
    d.followups += 1
    pid = f"followup-{d.followups}"
    label = f"Follow-up search: {query}"
    progress(pid, label, "running")
    try:
        found = await exa.search(
            query,
            num_results=3,
            include_domains=d.official if official_only and d.official else None,
            exclude_domains=d.official if not official_only and d.official else None,
            chars=get_settings().page_chars,
        )
        known = {norm_url(x.url) for x in d.docs}
        fresh = list({norm_url(x.url): x for x in found if norm_url(x.url) not in known}.values())
        # Exa's text is used as is; Firecrawl reads only the pages it returned little text for.
        thin = [x for x in fresh if len(x.text) < 1500]
        if thin:
            await firecrawl.read_pages(thin)
        new = [x for x in fresh if x.text]
    except (exa.ExaError, firecrawl.FirecrawlError) as e:
        progress(pid, label, "error", str(e))
        return f"Search failed: {e}"

    for x in new:
        x.kind = d.kind_of(x.url)
        d.docs.append(x)
    hosts = ", ".join(dict.fromkeys(host_of(x.url) for x in new))
    progress(pid, label, "done", f"{len(new)} page{'' if len(new) == 1 else 's'} · {hosts}" if new else "nothing new")
    if not new:
        return "No new pages found."
    start = len(d.docs) - len(new) + 1
    return format_docs(new, start=start)


@research_agent.output_validator
def enforce_sources(ctx: RunContext[ResearchDeps], g: Guide) -> Guide:
    """The guide may only cite pages the agent read. Anything else loses its URL and is marked uncertain."""
    d = ctx.deps
    known = {norm_url(x.url): x for x in d.docs}
    is_known = lambda u: bool(u) and norm_url(u) in known  # noqa: E731
    is_official = lambda u: bool(u) and base_domain(u) in d.official  # noqa: E731

    # The developer confirmed the product: their values win; the model only fills fields they left empty.
    g.product = Product(**{**g.product.model_dump(), **{k: v for k, v in d.product.model_dump().items() if v}})
    for s in g.steps:
        # A console page link must come from the documents or the provider's own domain.
        if s.console_url and not is_known(s.console_url) and not is_official(s.console_url):
            s.console_url = ""
        if not is_known(s.source):
            s.source, s.confidence = "", "uncertain"
        elif s.confidence == "verified" and known[norm_url(s.source)].kind != "OFFICIAL":
            s.confidence = "sourced"

    # Phases may only point at steps that exist.
    for ph in g.process:
        ph.steps = [n for n in dict.fromkeys(ph.steps) if 1 <= n <= len(g.steps)]

    m = g.marketplace
    if m.source and not is_known(m.source):
        m.source, m.confidence = "", "uncertain"
    if m.url and not is_known(m.url) and not is_official(m.url):
        m.url = ""

    w = g.when_stuck
    if w.support_url and not is_known(w.support_url) and not is_official(w.support_url):
        w.support_url = ""
    if w.community_url and not is_known(w.community_url) and not is_official(w.community_url):
        w.community_url = ""

    # Disagreements may only cite pages that were read, and need at least two sides.
    for c in g.conflicts:
        c.claims = [x for x in c.claims if is_known(x.source)]
    g.conflicts = [c for c in g.conflicts if len({x.value.strip().lower() for x in c.claims}) >= 2]
    # When the provider's own docs state a single value, that value wins: a blog disagreeing isn't a conflict.
    def settled(c) -> bool:
        off = {x.value.strip().lower() for x in c.claims if is_official(x.source)}
        return len(off) == 1
    g.conflicts = [c for c in g.conflicts if not settled(c)]

    # Community tips must cite a page that was read, and not the provider's own docs.
    g.community_tips = [t for t in g.community_tips if t.tip.strip() and is_known(t.source) and not is_official(t.source)][:6]

    # Sources list = the pages the guide actually cites (or all of them if it cites none).
    blob = g.model_dump_json(exclude={"sources"}).lower()
    cited = [x for x in d.docs if x.url.lower() in blob or norm_url(x.url) in blob]
    g.sources = [SourceRef(title=x.title, url=x.url, accessed=d.today) for x in (cited or d.docs)]
    return g


def format_docs(docs: list[Doc], start: int = 1) -> str:
    out = []
    for i, x in enumerate(docs, start):
        head = f"=== [{i}] {x.kind} · {x.title}\nURL: {x.url}"
        if x.published:
            head += f"\nPublished: {x.published}"
        out.append(f"{head}\n{x.text}")
    return "\n\n".join(out)


def research_settings() -> OpenAIChatModelSettings:
    s = get_settings()
    return OpenAIChatModelSettings(openai_reasoning_effort=s.kimi_reasoning_effort, max_tokens=s.kimi_max_tokens)  # type: ignore[typeddict-item]


def check_settings() -> OpenAIChatModelSettings:
    return OpenAIChatModelSettings(openai_reasoning_effort="low", max_tokens=3000)  # type: ignore[typeddict-item]


def identify_settings() -> OpenAIChatModelSettings:
    return OpenAIChatModelSettings(openai_reasoning_effort="low", max_tokens=4000)
