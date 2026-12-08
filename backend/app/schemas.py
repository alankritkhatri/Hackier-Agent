"""Typed shapes shared by the agents, the API and the database.

The guide models are lenient on purpose: every field has a default, so a model that leaves one out
still produces a usable guide. Enum-like fields are Literals, so a wrong value is sent back to the
model as a retry instead of reaching the UI.
"""

from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field, PrivateAttr, field_validator
from pydantic.json_schema import SkipJsonSchema

from .parties import Party

UNKNOWN = "contact provider"
Confidence = Literal["verified", "sourced", "uncertain"]


class Product(BaseModel):
    name: str = Field(min_length=1, max_length=300)
    website: str = Field(default="", max_length=300)
    developer_portal: str = Field(default="", max_length=300)
    description: str = Field(default="", max_length=300)
    party: Party = Field(
        default="provider",
        description="provider: holds users' data; third-party apps register OAuth apps with it (GitHub, Notion, Slack). "
        "broker: integration platform that holds a developer's OAuth apps for other providers and runs the flow (Composio, Nango). "
        "unified_api: one API over many providers in a category (Merge, Apideck). "
        "identity: sign-in platform for an app's own login (Clerk, Auth0). "
        "workflow: no-code automation platform (Zapier, n8n).",
    )


# ---------------------------------------------------------------- identify


class IdentifyResult(BaseModel):
    """Which product the developer means."""

    status: Literal["match", "ambiguous", "not_found"] = Field(
        description="match: one clear product. ambiguous: the name fits 2-3 products. not_found: nothing fits."
    )
    candidates: list[Product] = Field(
        description="The products, most likely first, each with name, website, developer_portal and description. "
        "1 for match, 2-3 for ambiguous, empty only for not_found."
    )


# ---------------------------------------------------------------- OAuth check (before research)


class OAuthCheck(BaseModel):
    """Can a third-party app connect to this product over OAuth?"""

    status: Literal["yes", "no", "unclear"] = Field(
        description="yes: third-party apps can use OAuth (2.0 or 1.0a) to act for a user or workspace. "
        "no: an official page shows OAuth is not offered (only API keys, tokens, etc.). unclear: the pages do not say."
    )
    methods: list[str] = Field(
        default_factory=list,
        description="Ways the API lets apps authenticate, each at most 4 words, e.g. 'OAuth 2.0', 'API key', 'Personal access token'.",
    )
    reason: str = Field(description="One short sentence, at most 15 words.")
    evidence: str = Field(default="", description="One sentence copied word for word from the source, at most 30 words; '' if unclear.")
    source: str = Field(default="", description="Exact URL of the search result that supports the answer.")


# ---------------------------------------------------------------- guide


class Summary(BaseModel):
    difficulty: int = Field(ge=0, le=4, description="0 trivial … 4 very hard (e.g. security assessment)")
    difficulty_reason: str = Field(default="", description="One short sentence, at most 15 words.")
    key_facts: list[str] = Field(
        default_factory=list,
        description="2-3 decisions or actions to take before starting, each at most 8 words, starting with a "
        "short lead and a colon, e.g. 'Decide now: any workspace or only yours (permanent)', 'Ready: privacy policy URL'.",
    )
    setup_time: str = Field(default=UNKNOWN, description="A duration, e.g. '15-30 minutes'.")
    approval_wait: str = Field(default=UNKNOWN, description="A duration or 'none', at most 10 words.")
    cost: str = Field(default=UNKNOWN, description="e.g. 'Free', '$99/year', at most 6 words.")
    works_before_approval: str = Field(default=UNKNOWN, description="'Yes' or 'No', then at most 8 words, e.g. 'Yes, for any workspace'.")


class Scope(BaseModel):
    name: str
    description: str = ""
    sensitivity: Literal["basic", "sensitive", "restricted"] = "sensitive"
    needs_review: bool = False
    # Set by app/verify.py: does the exact scope name appear on an official page? None = not checked.
    found_in_docs: SkipJsonSchema[bool | None] = None


EndpointCheck = Literal["ok", "not_found", "unreachable", "unchecked"]


class OAuthDetails(BaseModel):
    app_type_name: str = UNKNOWN
    auth_url: str = UNKNOWN
    token_url: str = UNKNOWN
    grant_types: list[str] = Field(default_factory=list)
    pkce: str = UNKNOWN
    redirect_uri_rules: str = UNKNOWN
    localhost_redirect: Literal["yes", "no", "unknown"] = Field(
        default="unknown",
        description="Can a redirect URI point at localhost or 127.0.0.1 (for local development)? 'yes' or 'no' only "
        "when a document says so; otherwise 'unknown'.",
    )
    localhost_note: str = Field(
        default="",
        description="The rule in at most 12 words, e.g. 'http://localhost allowed; other URIs need HTTPS'. '' if unknown.",
    )
    token_expiry: str = UNKNOWN
    refresh_tokens: str = UNKNOWN
    scopes: list[Scope] = Field(default_factory=list)
    # Set by app/verify.py after the agent runs.
    auth_url_check: SkipJsonSchema[EndpointCheck] = "unchecked"
    token_url_check: SkipJsonSchema[EndpointCheck] = "unchecked"
    endpoints_from_discovery: SkipJsonSchema[bool] = False


FlowKind = Literal["standard", "pkce", "broker", "app_install", "client_credentials", "device", "other"]


class FlowActor(BaseModel):
    """One box in the setup diagram: a person or place the developer works with while setting the app up."""

    id: str = Field(description="Short lowercase id used by links, e.g. 'you', 'console', 'app', 'review', 'users'.")
    label: str = Field(description="At most 3 words, e.g. 'You', 'Notion developer portal', 'Your app', 'Composio dashboard', 'Marketplace review'.")
    role: Literal["you", "console", "your_app", "broker", "review", "users", "other"] = Field(
        default="other",
        description="you: the developer. console: the provider's developer portal. your_app: the developer's codebase. "
        "broker: a platform in between (e.g. Composio dashboard). review: the provider's review or marketplace. users: real users once live.",
    )
    domain: str = Field(
        default="",
        description="The actor's own website domain, for its logo, e.g. 'notion.com', 'composio.dev'. '' for you, your app and users.",
    )
    chips: list[str] = Field(
        default_factory=list,
        description="0-3 things set up or kept here, each at most 3 words, e.g. 'Client ID', 'Redirect URI', 'Auth config', 'API key'.",
    )
    steps: list[int] = Field(default_factory=list, description="Numbers of the guide steps done here.")


class FlowLink(BaseModel):
    """One hand-off in the setup, in the order it happens."""

    from_actor: str = Field(description="id of the actor the arrow starts at.")
    to_actor: str = Field(description="id of the actor it points to.")
    label: str = Field(description="The setup action, at most 5 words, e.g. 'Create the integration', 'Copy credentials', 'Submit for review'.")
    chip: str = Field(default="", description="What is handed over, at most 3 words, e.g. 'Client ID + secret', 'API key', 'Listing'. '' if nothing.")
    steps: list[int] = Field(default_factory=list, description="Numbers of the guide steps this hand-off happens in.")


class SetupFlow(BaseModel):
    """The SETUP journey for THIS provider (not the runtime sign-in): drawn as a diagram above the agent setup."""

    kind: FlowKind = Field(
        default="standard",
        description="standard: register an OAuth app, get a client ID and secret. pkce: public client, no secret. "
        "broker: set up through a platform (e.g. Composio, Nango, Merge) that holds the OAuth apps; your app uses its API key. "
        "app_install: the app is installed into a workspace or org (e.g. GitHub App, Slack app). "
        "client_credentials: server-to-server, no user. device: device code for TVs and CLIs. other.",
    )
    headline: str = Field(default="", description="One sentence, at most 14 words, on how this setup goes, e.g. 'Create an auth config in Composio, then call it with an API key.'")
    actors: list[FlowActor] = Field(default_factory=list, description="2-5 actors, in the order the developer first touches them.")
    links: list[FlowLink] = Field(default_factory=list, description="3-7 hand-offs in the order they happen.")


class FormField(BaseModel):
    """One field the developer fills in on the provider's form in this step."""

    name: str = Field(description="The field's label as the provider's form shows it.")
    meaning: str = Field(default="", description="What it is for, at most 10 words.")
    example: str = Field(default="", description="A realistic example value, or ''.")
    required: Literal["yes", "no", "unknown"] = "unknown"
    changeable_later: Literal["yes", "no", "unknown"] = "unknown"


# The order the UI shows them in. curl only for a step that is a plain HTTP request.
SNIPPET_LANGUAGES = ("python", "typescript", "go", "java", "csharp", "php", "ruby", "curl")
SnippetLanguage = Literal["python", "typescript", "go", "java", "csharp", "php", "ruby", "curl"]


class CodeSnippet(BaseModel):
    """A short, runnable example of one code step in one language."""

    language: SnippetLanguage = Field(description="python, typescript (Node), go, java, csharp, php, ruby, or curl for a plain HTTP call.")
    code: str = Field(
        description="At most 25 lines. Only endpoints, parameters and scopes the documents state. Credentials "
        "come from environment variables (e.g. os.environ['CLIENT_ID'], process.env.CLIENT_ID), never literal values."
    )
    # Set by app/verify.py: is every URL in the code on a source page or one of the guide's endpoints? None = not checked.
    urls_found: SkipJsonSchema[bool | None] = None


class Step(BaseModel):
    n: int
    title: str = Field(description="An action, starting with a verb, e.g. 'Create a public integration'.")
    detail: str = Field(
        description=(
            "1-2 sentences (shown as bullets), at most 30 words each, joining related clicks into one sentence: "
            "where to go (exact URL from the documents) and what to click or fill, with UI labels in double quotes. "
            "Skip obvious actions (log in, Save, Next, Create). Step 1 starts with the URL to open. "
            "No explanations: those go in gotchas."
        )
    )
    who: Literal["agent", "human", "both"] = Field(
        default="human",
        description="agent: can be automated by a coding agent. human: forms, legal, payments, review calls. both.",
    )
    time: str = ""
    gotchas: list[str] = Field(
        default_factory=list,
        description=(
            "At most 1, only what can break the setup or can't be undone, one sentence of at most 25 words. "
            "Leave empty rather than add a nice-to-know."
        ),
    )
    source: str = Field(description="Exact URL of the source document that supports this step.")
    evidence: str = Field(
        default="",
        description="One sentence copied word for word from that source document that supports this step, at most 30 words.",
    )
    confidence: Confidence
    fields: list[FormField] = Field(
        default_factory=list,
        description=(
            "Only for steps where the developer fills in a form on the provider's side: the fields that need a "
            "decision or a specific value. Skip self-explanatory ones (name, logo, description). Empty otherwise."
        ),
    )
    # None only for guides written before this field existed: the browser then guesses from the step title.
    where: Literal["console", "code", "review"] | None = Field(
        default=None,
        description="console: done in the provider's website or developer console (a browser agent or a person). "
        "code: done in the developer's codebase (a coding agent). review: waiting on or answering the provider's review.",
    )
    console_url: str = Field(
        default="",
        description="For console steps: the exact page to open, copied from the documents. '' if they don't give one.",
    )
    snippets: list[CodeSnippet] = Field(
        default_factory=list,
        description="Only for code steps: the same code in python, typescript, go, java, csharp, php and ruby "
        "(add curl for a plain HTTP request), one snippet per language. Empty for console and review steps.",
    )

    @field_validator("snippets")
    @classmethod
    def one_per_language(cls, snippets: list[CodeSnippet]) -> list[CodeSnippet]:
        seen: dict[str, CodeSnippet] = {}
        for sn in snippets:
            if sn.code.strip() and sn.language not in seen:
                seen[sn.language] = sn
        return sorted(seen.values(), key=lambda sn: SNIPPET_LANGUAGES.index(sn.language))


class Claim(BaseModel):
    value: str = Field(description="What this source says, at most 10 words.")
    source: str = Field(description="Exact URL of the source document that says it.")


class Conflict(BaseModel):
    topic: str = Field(description="What the sources disagree on, at most 6 words, e.g. 'Marketplace review time'.")
    claims: list[Claim] = Field(description="Each differing value with its source, newest official first.")
    advice: str = Field(
        default="",
        description="What the developer should do about it, at most 20 words, e.g. 'Plan for 10 days: both are official, the newer page says so.'",
    )


class CommunityTip(BaseModel):
    tip: str = Field(description="One practical tip or fix from a developer, at most 25 words, in your own words.")
    source: str = Field(description="Exact URL of the COMMUNITY document it comes from.")
    kind: Literal["reddit", "github", "stackoverflow", "youtube", "blog", "forum"] = "blog"


class Phase(BaseModel):
    title: str = Field(description="5-8 words, specific to this provider, e.g. 'Create a public connection in Developer portal'.")
    steps: list[int] = Field(default_factory=list, description="Numbers of the steps that belong to this phase.")


class Marketplace(BaseModel):
    exists: bool = False
    name: str = "Marketplace"
    url: str = ""
    review_required: bool | str = UNKNOWN
    requirements: list[str] = Field(default_factory=list)
    review_time: str = UNKNOWN
    limits_if_unlisted: str = UNKNOWN
    source: str = ""
    confidence: Confidence = "uncertain"


class GlossaryItem(BaseModel):
    term: str
    plain_meaning: str = ""
    provider_specific_name: str = ""


class Blocker(BaseModel):
    issue: str = Field(description="What stops people, at most 8 words, e.g. 'Redirect URI mismatch on callback'.")
    fix: str = Field(default="", description="The fix as one action, at most 12 words.")


class WhenStuck(BaseModel):
    support_url: str = ""
    community_url: str = ""
    draft_email_to_provider: str = ""


class SupportEmail(BaseModel):
    address: str
    label: str = ""
    source: str = ""  # the official page the address appears on; "" when guessed
    guessed: bool = False  # a common address (support@, help@) at a domain that takes mail, not seen on a page


class SupportPerson(BaseModel):
    name: str
    role: str = ""
    profile_url: str = ""
    location: str = ""  # from the profile, e.g. "Hyderabad, Telangana, India"
    country: str = ""  # ISO code from the profile, e.g. "IN"; used to list US, UK and India first
    # A published address (their own profile, or an official page that names them), or failing that a guess
    # built from their name and the company's email format; email_guessed tells the two apart.
    email: str = ""
    email_source: str = ""  # where the address, or the email format behind a guess, was found
    email_guessed: bool = False
    email_pattern: str = ""  # for a guess: the format used, e.g. "first.last"
    _profile_text: str = PrivateAttr(default="")  # profile text, used to look for an address; not stored


class Support(BaseModel):
    """Found by app/support.py, not by the model."""

    emails: list[SupportEmail] = Field(default_factory=list)
    people: list[SupportPerson] = Field(default_factory=list)


class SourceRef(BaseModel):
    title: str
    url: str
    accessed: str = ""


class Guide(BaseModel):
    """How to register an OAuth app with a provider and get it approved. Fill in every section."""

    product: Product
    summary: Summary
    oauth: OAuthDetails
    setup_flow: SetupFlow = Field(default_factory=SetupFlow)
    process: list[Phase] = Field(
        default_factory=list,
        description="The whole journey in 4-6 ordered phases, from registering the app to real users signing in.",
    )
    steps: list[Step] = Field(min_length=3, description="Ordered, numbered from 1, 4-8 steps.")
    marketplace: Marketplace
    glossary: list[GlossaryItem]
    blockers: list[Blocker] = Field(description="2-4 common blockers, the most frequent first.")
    when_stuck: WhenStuck
    conflicts: list[Conflict] = Field(
        default_factory=list,
        description="Facts where the documents give different values. Empty when they agree.",
    )
    community_tips: list[CommunityTip] = Field(
        default_factory=list,
        description="Up to 6 tips from COMMUNITY documents (Reddit, GitHub issues, Stack Overflow, YouTube, blogs) "
        "that the official docs don't say: real errors and their fixes, review experiences, workarounds. Empty if none.",
    )
    sources: list[SourceRef] = Field(default_factory=list, description="Every document you used.")
    # Filled in by the pipeline after the agent runs; hidden from the model's schema so it never writes one.
    support: SkipJsonSchema[Support] = Field(default_factory=Support)

    @field_validator("steps")
    @classmethod
    def renumber(cls, steps: list[Step]) -> list[Step]:
        for i, s in enumerate(steps, 1):
            s.n = i
        return steps

    @field_validator("process")
    @classmethod
    def tidy_process(cls, process: list[Phase]) -> list[Phase]:
        return [p for p in process if p.title.strip()][:6]


# ---------------------------------------------------------------- API


class IdentifyRequest(BaseModel):
    query: str = Field(min_length=1, max_length=200)


class CheckRequest(BaseModel):
    product: Product


class ResearchRequest(BaseModel):
    product: Product
    refresh: bool = Field(default=False, description="Ignore a saved guide and research again.")
    notes: str = Field(default="", max_length=1000, description="Optional: the developer's particular issues or use cases.")


class SavedGuide(BaseModel):
    id: UUID | None = None
    created_at: datetime | None = None
    cached: bool = False
    model: str = ""
    guide: Guide


class GuideListItem(BaseModel):
    id: UUID
    created_at: datetime
    product: Product
    difficulty: int
    steps: int
    sources: int
