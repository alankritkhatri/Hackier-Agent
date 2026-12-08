"""The guide chat: answers questions about one guide, and helps when the developer is stuck.

Where an answer comes from, cheapest first (the agent decides how far to go):
  1. the guide itself, always in the prompt (steps, warnings, fields, OAuth details, scopes, glossary,
     review rules, blockers, conflicts, support contacts);
  2. what the page shows: the two copyable prompts (Claude Cowork web setup, coding agent), the
     developer's progress and the step they are on, sent by the browser with each question;
  3. `search_guide_pages`: hybrid pgvector + full-text search over the pages the guide was written from;
  4. `web_search`: a live search (provider's own domain first), capped per question;
  5. escalation: the right support contact from the guide, with a ready-to-send message.
Everything it says carries its source; general OAuth knowledge is labelled as such.
"""

import json
import uuid
from collections.abc import AsyncIterable
from dataclasses import dataclass, field
from typing import Any

from pydantic import BaseModel, Field
from pydantic_ai import Agent, RunContext
from pydantic_ai.messages import AgentStreamEvent, FunctionToolCallEvent, PartDeltaEvent, PartStartEvent, TextPart, TextPartDelta
from pydantic_ai.models.openai import OpenAIChatModelSettings
from pydantic_ai.usage import UsageLimits

from . import db, embed, exa, firecrawl, rag, support, trusted
from .schemas import Product
from .agents import model
from .progress import emit, progress
from .urls import base_domain, host_of

MAX_WEB_SEARCHES = 2
MAX_GUIDE_SEARCHES = 3
TOOL_BUDGET = MAX_WEB_SEARCHES + MAX_GUIDE_SEARCHES + 1  # + one contact lookup


# ---------------------------------------------------------------- request / response


class UiContext(BaseModel):
    """What the guide page shows, so anything on screen can be asked about."""

    web_prompt: str = Field(default="", max_length=40000)
    code_prompt: str = Field(default="", max_length=40000)
    done_steps: list[int] = Field(default_factory=list)
    step: int | None = None  # the step the developer asked from ("Stuck here?")


class ChatTurn(BaseModel):
    role: str
    content: str


class ChatRequest(BaseModel):
    guide_id: uuid.UUID | None = None
    guide: dict[str, Any] | None = None  # for guides that were never saved (sample, share links)
    session_id: str = Field(min_length=8, max_length=64)
    message: str = Field(min_length=1, max_length=4000)
    ui: UiContext = Field(default_factory=UiContext)
    history: list[ChatTurn] = Field(default_factory=list, max_length=20)  # only used for unsaved guides


class SourceLink(BaseModel):
    title: str
    url: str


class ChatAnswer(BaseModel):
    answer: str
    sources: list[SourceLink] = Field(default_factory=list)
    redacted: bool = False  # the question contained something that looked like a secret


# ---------------------------------------------------------------- agent


@dataclass
class ChatDeps:
    guide_id: uuid.UUID | None
    official: list[str]
    web_left: int = MAX_WEB_SEARCHES
    guide_left: int = MAX_GUIDE_SEARCHES
    used: dict[str, str] = field(default_factory=dict)  # url -> title, for the answer's source list
    product: Product | None = None
    contacts_checked: bool = False


INSTRUCTIONS = """\
You are Hackier's guide assistant. A developer is setting up an OAuth app with a provider using the GUIDE
below, and asks you questions about it or about where they are stuck. Be the expert who gets them unstuck.

How to find the answer (go only as far as needed):
1. The GUIDE and PAGE (what the guide page shows) are in the message. Most answers are there.
2. If they don't fully answer it, call `search_guide_pages` with a focused query (error codes, field labels,
   endpoint names work best). It searches the provider docs the guide was written from.
3. If that finds nothing useful, call `web_search` (provider's own site first; community only if needed).
4. If you still can't confirm it: give your best answer from general OAuth knowledge, clearly labelled
   "Not confirmed in the docs:", and escalate (below). Never leave them with nothing.

Escalation (when stuck, blocked by the provider, or the docs don't say):
- If GUIDE.support has no emails and no people, call `find_support_contacts` once first.
- Recommend the best contact from GUIDE.support / GUIDE.when_stuck: support emails first (from the
  provider's own pages), then the support/community URL, then the LinkedIn profiles (public profiles,
  not verified by the provider: say so).
- ALWAYS include a ready-to-send message with every contact you give:
  - an email: "Subject:" line + short body: what they are building, the step, the exact error or
    question, what they already tried, their app type/settings. Use [placeholders] for names and IDs.
  - a LinkedIn profile: a connection note of at most 300 characters, polite, one specific question.
  - a support/community URL: the post title and body to paste.
  Never put a client secret, token or password in a message.

What the page shows (all answerable here):
- Two copyable prompts: "Set up the app on the provider's website" (for Claude Cowork or by hand) and
  "Add OAuth to your code" (Claude Code / Cursor / Codex). Their full current text is under PAGE. When asked
  for one, give it verbatim in a ```markdown block, or explain/adapt it if asked.
- The steps checklist with progress, the summary facts, before-you-start notes, OAuth details, the glossary
  with scopes, review rules, sources, support contacts, and the Share / Markdown / PDF buttons.

Rules:
- Call tools first, without writing any answer text before them. Then write the complete answer in your final
  reply: only that final reply is shown, so every message draft and prompt must be written out in full there,
  never referred to as "the message above".
- Facts, not paragraphs: short lines and bullets, exact UI labels in double quotes, exact URLs.
- Cite where each fact comes from: "(guide step 3)", or a markdown link to the docs page. Only use URLs,
  emails and names that appear in the GUIDE, PAGE or tool results; never invent one.
- Official docs beat community posts; newer beats older. If sources disagree, show both.
- If the developer pasted a secret (shown as [redacted]), tell them to rotate it in the provider console.
- Use the step they are on (PAGE.step) and their progress to make "I'm stuck" answers specific.
- End with one line starting "Next:" with the single most useful next action.
"""

chat_agent = Agent(
    output_type=str,
    deps_type=ChatDeps,
    name="guide-chat",
    retries=1,
    instructions=INSTRUCTIONS,
    defer_model_check=True,
)


def _excerpt(i: int, title: str, url: str, kind: str, published: str, body: str) -> str:
    head = f"[{i}] {kind} · {title}\nURL: {url}" + (f"\nPublished: {published}" if published else "")
    return f"{head}\n{body.strip()}"


@chat_agent.tool
async def search_guide_pages(ctx: RunContext[ChatDeps], query: str) -> str:
    """Search the provider docs this guide was written from (meaning + exact words).

    Args:
        query: What to look for, e.g. "invalid_grant redirect_uri mismatch" or "token expiry".
    """
    d = ctx.deps
    if d.guide_id is None or not rag.enabled:
        return "Page search is not available for this guide. Use web_search or the guide itself."
    if d.guide_left <= 0:
        return "No page searches left for this question. Answer from what you have."
    d.guide_left -= 1
    progress("chat-pages", f"Searching the guide's pages: {query}", "running")
    hits = await rag.search(d.guide_id, query, k=6)
    progress("chat-pages", f"Searching the guide's pages: {query}", "done", f"{len(hits)} passages")
    if not hits:
        return "Nothing relevant in the guide's pages."
    for h in hits:
        d.used.setdefault(h.url, h.title or host_of(h.url))
    return "\n\n".join(_excerpt(i, h.title, h.url, h.kind, h.published, h.text) for i, h in enumerate(hits, 1))


@chat_agent.tool
async def web_search(ctx: RunContext[ChatDeps], query: str, official_only: bool = True) -> str:
    """Search the live web when the guide and its pages don't answer the question.

    Args:
        query: Include the provider's name, e.g. "Notion OAuth invalid_grant".
        official_only: True to search only the provider's own domains first; False for community sources.
    """
    d = ctx.deps
    if d.web_left <= 0:
        return "No web searches left for this question. Answer from what you have, and escalate."
    d.web_left -= 1
    label = f"Searching the web: {query}"
    progress(f"chat-web-{d.web_left}", label, "running")
    try:
        inc = d.official if official_only and d.official else None
        found = await exa.search(query, num_results=3, include_domains=inc)
        if not found and inc:
            found = await exa.search(query, num_results=3)
        pages, _ = await firecrawl.read_pages(found[:3]) if found else ([], [])
    except (exa.ExaError, firecrawl.FirecrawlError) as e:
        progress(f"chat-web-{d.web_left}", label, "error", str(e))
        return f"Search failed: {e}"
    progress(f"chat-web-{d.web_left}", label, "done", f"{len(pages)} pages")
    if not pages:
        return "No pages found."
    # Keep the most relevant passages of each page, not the whole page.
    qv = await embed.query(query)
    out = []
    for i, p in enumerate(pages, 1):
        parts = rag.chunks(p.text)[:30]
        if not parts:
            continue
        vecs = await embed.passages(parts)
        best = sorted(zip(parts, vecs, strict=True), key=lambda pv: -sum(a * b for a, b in zip(qv, pv[1], strict=True)))[:2]
        kind = "OFFICIAL" if base_domain(p.url) in d.official else "TRUSTED" if trusted.is_trusted(p.url) else "COMMUNITY"
        d.used.setdefault(p.url, p.title or host_of(p.url))
        out.append(_excerpt(i, p.title, p.url, kind, p.published, "\n…\n".join(t for t, _ in best)))
    return "\n\n".join(out) or "No readable pages."


@chat_agent.tool
async def find_support_contacts(ctx: RunContext[ChatDeps]) -> str:
    """Look up the provider's support emails and support people when GUIDE.support has none.

    Emails are only kept when they appear on the provider's own pages at its own domain; people are public
    LinkedIn profiles whose headline names the provider and a support role. Use once, only if GUIDE.support is empty.
    """
    d = ctx.deps
    if d.contacts_checked:
        return "Already looked up for this question."
    d.contacts_checked = True
    found = await support.find_support(d.product, d.official, [])
    if d.guide_id and (found.emails or found.people):
        await rag.save_support(d.guide_id, found.model_dump(mode="json"))  # the next question and the page get them for free
    if not found.emails and not found.people:
        return "No support emails or support profiles found. Point to GUIDE.when_stuck links and draft a post for them."
    for e in found.emails:
        if e.source:
            d.used.setdefault(e.source, host_of(e.source))
    return json.dumps(found.model_dump(mode="json"), ensure_ascii=False)


def chat_settings() -> OpenAIChatModelSettings:
    return OpenAIChatModelSettings(openai_reasoning_effort="low", max_tokens=6000)  # type: ignore[typeddict-item]


def text_relay():
    """Streams the answer's text to the browser as it is written; tool calls show as progress rows."""

    async def handler(_: RunContext[Any], events: AsyncIterable[AgentStreamEvent]) -> None:
        async for e in events:
            if isinstance(e, PartStartEvent) and isinstance(e.part, TextPart):
                emit("delta", {"text": e.part.content or "", "reset": True})
            elif isinstance(e, PartDeltaEvent) and isinstance(e.delta, TextPartDelta):
                emit("delta", {"text": e.delta.content_delta or ""})
            elif isinstance(e, FunctionToolCallEvent):
                emit("delta", {"text": "", "reset": True})  # text before a tool call was thinking aloud

    return handler


# ---------------------------------------------------------------- one question


def _compact(guide: dict[str, Any]) -> str:
    """The guide as JSON without the bulky, chat-irrelevant parts."""
    g = {k: v for k, v in guide.items() if k not in ("sources",)}
    g["sources"] = [{"title": s.get("title"), "url": s.get("url")} for s in guide.get("sources", []) if isinstance(s, dict)]
    return json.dumps(g, ensure_ascii=False)[:60000]


def _page(ui: UiContext, guide: dict[str, Any]) -> str:
    steps = guide.get("steps") or []
    lines = [f"Progress: {len(ui.done_steps)} of {len(steps)} steps checked" + (f" (done: {sorted(ui.done_steps)})" if ui.done_steps else "")]
    if ui.step:
        st = steps[ui.step - 1] if 0 < ui.step <= len(steps) else {}
        lines.append(f"The developer is asking from step {ui.step}: {st.get('title', '')}")
    if ui.web_prompt:
        lines.append(f"\n--- Prompt shown on the page: web setup (Claude Cowork / by hand) ---\n{ui.web_prompt}")
    if ui.code_prompt:
        lines.append(f"\n--- Prompt shown on the page: coding agent ---\n{ui.code_prompt}")
    return "\n".join(lines)


async def answer(req: ChatRequest) -> ChatAnswer:
    # The guide: the saved copy when there is one (trusted), otherwise what the browser sent.
    guide: dict[str, Any] | None = None
    if req.guide_id:
        saved = await db.get_guide(req.guide_id)
        if saved:
            guide = saved.guide.model_dump(mode="json")
    if guide is None:
        guide = req.guide or {}
    if not guide:
        raise ValueError("No guide to answer from.")
    saved_id = req.guide_id if req.guide_id and db.available() else None

    question, redacted = rag.redact(req.message.strip())

    # Older guides get their pages indexed on the first question.
    if saved_id and rag.enabled and not await rag.is_indexed(saved_id):
        progress("chat-index", "Indexing this guide's pages for search (first question only)", "running")
        n = await rag.index_guide(saved_id)
        progress("chat-index", "Indexing this guide's pages for search (first question only)", "done", f"{n} passages")

    # Conversation so far: stored turns for saved guides, the browser's copy otherwise.
    if saved_id:
        past = [(r.role, r.content) for r in await rag.history(saved_id, req.session_id, limit=12)]
    else:
        past = [(t.role, rag.redact(t.content)[0]) for t in req.history[-12:]]
    convo = "\n\n".join(f"{'Developer' if r == 'user' else 'You'}: {c[:3000]}" for r, c in past)

    product = guide.get("product") or {}
    official = list(dict.fromkeys(d for d in (base_domain(product.get("website")), base_domain(product.get("developer_portal"))) if d))
    try:
        prod = Product.model_validate(product)
    except Exception:  # noqa: BLE001
        prod = Product(name=str(product.get("name") or "the provider"))
    deps = ChatDeps(guide_id=saved_id, official=official, product=prod)
    prompt = (
        f"GUIDE (JSON):\n{_compact(guide)}\n\n"
        f"PAGE (what the guide page shows right now):\n{_page(req.ui, guide)}\n\n"
        + (f"CONVERSATION SO FAR:\n{convo}\n\n" if convo else "")
        + f"QUESTION:\n{question}"
    )
    run = await chat_agent.run(
        prompt,
        deps=deps,
        model=model(),
        model_settings=chat_settings(),
        usage_limits=UsageLimits(request_limit=TOOL_BUDGET + 2),
        event_stream_handler=text_relay(),
    )
    # Sources: the pages the answer actually links or names, from the guide's sources or a tool result.
    known = {**{x.get("url"): x.get("title") or host_of(x.get("url")) for x in guide.get("sources", []) if isinstance(x, dict) and x.get("url")}, **deps.used}
    text_out = run.output.strip()
    out = ChatAnswer(
        answer=text_out,
        sources=[SourceLink(title=t, url=u) for u, t in known.items() if u and u.rstrip("/") in text_out],
        redacted=redacted,
    )
    if saved_id:
        await rag.save_turn(saved_id, req.session_id, "user", question)
        await rag.save_turn(saved_id, req.session_id, "assistant", out.answer, [s.model_dump() for s in out.sources])
    return out
