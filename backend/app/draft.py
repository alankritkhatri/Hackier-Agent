"""Streams the guide to the browser while the model is still writing it.

The research agent returns the Guide as JSON, written as text (prompted output) or as the arguments of
an output tool call. This handler collects that JSON as it streams, parses it while incomplete, and sends
the result as a `partial` event (at most every PARTIAL_EVERY seconds). The browser shows it as a draft;
the finished guide still goes through validation and source checks before it replaces the draft.

It also updates the "write" progress row: "Thinking · ~N words" while the model reasons, then
"Drafting · N steps" once the guide itself is coming in.
"""

import time
from collections.abc import AsyncIterable
from typing import Any

from pydantic_ai import RunContext
from pydantic_ai.messages import (
    AgentStreamEvent,
    PartDeltaEvent,
    PartStartEvent,
    TextPart,
    TextPartDelta,
    ThinkingPart,
    ThinkingPartDelta,
    ToolCallPart,
    ToolCallPartDelta,
)
from pydantic_core import from_json

from .progress import emit, progress

PARTIAL_EVERY = 0.4  # seconds between draft updates
PROGRESS_EVERY = 1.0  # seconds between progress-row updates


def _is_output_tool(name: str | None) -> bool:
    return bool(name) and name.startswith("final_result")


def _parse(buf: str) -> dict[str, Any] | None:
    # Text output may open with a ```json fence or a few words before the object.
    start = buf.find("{")
    if start == -1:
        return None
    try:
        out = from_json(buf[start:], allow_partial="trailing-strings")
    except ValueError:
        return None
    return out if isinstance(out, dict) else None


def guide_relay(row_id: str, label: str):
    """An event_stream_handler for research_agent.run that relays the draft guide."""
    buf = ""
    active: int | None = None  # index of the output tool call in the current response
    thinking_chars = 0
    last_partial = last_progress = 0.0
    sent = ""

    def flush(force: bool = False) -> None:
        nonlocal last_partial, last_progress, sent
        now = time.monotonic()
        if active is not None and buf and buf != sent and (force or now - last_partial >= PARTIAL_EVERY):
            draft = _parse(buf)
            if draft:
                sent, last_partial = buf, now
                emit("partial", {"guide": draft})
                if force or now - last_progress >= PROGRESS_EVERY:
                    last_progress = now
                    n = len(draft.get("steps") or []) if isinstance(draft.get("steps"), list) else 0
                    progress(row_id, label, "running", f"Drafting · {n} step{'' if n == 1 else 's'}" if n else "Drafting")
        elif active is None and thinking_chars and now - last_progress >= PROGRESS_EVERY:
            last_progress = now
            progress(row_id, label, "running", f"Thinking · ~{thinking_chars // 5:,} words")

    async def handler(_: RunContext[Any], events: AsyncIterable[AgentStreamEvent]) -> None:
        nonlocal buf, active, thinking_chars
        active = None  # each model response starts over
        async for e in events:
            if isinstance(e, PartStartEvent):
                part = e.part
                if isinstance(part, ToolCallPart) and _is_output_tool(part.tool_name):
                    active = e.index
                    buf = part.args if isinstance(part.args, str) else ""
                elif isinstance(part, TextPart):
                    active = e.index
                    buf = part.content or ""
                elif isinstance(part, ThinkingPart):
                    thinking_chars += len(part.content or "")
            elif isinstance(e, PartDeltaEvent):
                d = e.delta
                if isinstance(d, ToolCallPartDelta) and e.index == active and isinstance(d.args_delta, str):
                    buf += d.args_delta
                elif isinstance(d, TextPartDelta) and e.index == active:
                    buf += d.content_delta or ""
                elif isinstance(d, ThinkingPartDelta):
                    thinking_chars += len(d.content_delta or "")
            else:
                continue
            flush()
        flush(force=True)

    return handler
