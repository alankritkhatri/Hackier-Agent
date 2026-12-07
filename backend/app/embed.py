"""Text embeddings for retrieval, computed locally (no API key, no per-call cost).

Model: BAAI/bge-small-en-v1.5 through fastembed (ONNX on CPU), 384 dimensions. It is downloaded once
(about 70 MB) into backend/.cache/fastembed on first use. bge wants a different form for queries than for
passages; fastembed's query_embed / passage_embed take care of that.
"""

import asyncio
import os
import threading
from pathlib import Path

# The model download is public and one-off: no token needed, and Windows symlink warnings are noise.
os.environ.setdefault("HF_HUB_DISABLE_SYMLINKS_WARNING", "1")
os.environ.setdefault("HF_HUB_DISABLE_PROGRESS_BARS", "1")

MODEL = "BAAI/bge-small-en-v1.5"
DIM = 384
CACHE = Path(__file__).resolve().parent.parent / ".cache" / "fastembed"

_model = None
_lock = threading.Lock()


def _get():
    global _model
    with _lock:
        if _model is None:
            from fastembed import TextEmbedding  # imported lazily: it loads onnxruntime

            _model = TextEmbedding(MODEL, cache_dir=str(CACHE))
    return _model


def _to_list(v) -> list[float]:
    return [float(x) for x in v]


async def passages(texts: list[str]) -> list[list[float]]:
    if not texts:
        return []
    return await asyncio.to_thread(lambda: [_to_list(v) for v in _get().passage_embed(texts, batch_size=32)])


async def query(text: str) -> list[float]:
    return await asyncio.to_thread(lambda: _to_list(next(iter(_get().query_embed([text])))))


def literal(v: list[float]) -> str:
    """pgvector's text form, for CAST(:x AS vector)."""
    return "[" + ",".join(f"{x:.6f}" for x in v) + "]"
