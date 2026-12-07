"""Progress events for the current request.

Every pipeline stage, agent tool and rate-limit pause reports through `emit()`. The emitter is held
in a context variable, so code deep in the stack (the HTTP transport, an agent tool) reports to the
right SSE stream without passing it around.
"""

from collections.abc import Callable
from contextvars import ContextVar
from typing import Any, Literal

Status = Literal["running", "done", "error"]
Emitter = Callable[[str, dict[str, Any]], None]

_emitter: ContextVar[Emitter | None] = ContextVar("emitter", default=None)


def set_emitter(fn: Emitter | None):
    return _emitter.set(fn)


def emit(event: str, data: dict[str, Any]) -> None:
    fn = _emitter.get()
    if fn:
        fn(event, data)


def progress(id: str, label: str, status: Status, detail: str | None = None) -> None:
    data: dict[str, Any] = {"id": id, "label": label, "status": status}
    if detail:
        data["detail"] = detail
    emit("progress", data)
