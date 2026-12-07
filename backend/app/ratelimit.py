"""Keeps Kimi calls inside the account tier (Tier 0: 1 request at a time, 3 requests a minute).

It sits in the HTTP transport under the OpenAI client, so every model request the agents make
(including tool-call round trips and output retries) is paced, and each pause shows up as a
progress row in the UI.
"""

import asyncio
import time
from collections import deque

import httpx

from .progress import progress


class _ReleasingStream(httpx.AsyncByteStream):
    """A response body that calls `release` once it is closed (read to the end, or abandoned)."""

    def __init__(self, inner: httpx.AsyncByteStream, release) -> None:
        self.inner = inner
        self.release = release

    async def __aiter__(self):
        async for chunk in self.inner:
            yield chunk

    async def aclose(self) -> None:
        try:
            await self.inner.aclose()
        finally:
            self.release()


class RateLimitedTransport(httpx.AsyncBaseTransport):
    def __init__(self, rpm: int, concurrency: int, inner: httpx.AsyncBaseTransport | None = None):
        self.rpm = max(1, rpm)
        self.sem = asyncio.Semaphore(max(1, concurrency))
        self.sent: deque[float] = deque()
        self.lock = asyncio.Lock()
        self.inner = inner or httpx.AsyncHTTPTransport()
        self.pauses = 0

    async def _wait_for_slot(self) -> None:
        async with self.lock:
            paused = False
            while True:
                now = time.monotonic()
                while self.sent and now - self.sent[0] >= 60:
                    self.sent.popleft()
                if len(self.sent) < self.rpm:
                    break
                wait = 60 - (now - self.sent[0]) + 0.25
                if not paused:
                    self.pauses += 1
                    paused = True
                progress(f"ratelimit-{self.pauses}", f"Waiting {int(wait) + 1}s for Kimi's rate limit", "running")
                await asyncio.sleep(wait)
            if paused:
                progress(f"ratelimit-{self.pauses}", "Waited for Kimi's rate limit", "done")
            self.sent.append(time.monotonic())

    async def handle_async_request(self, request: httpx.Request) -> httpx.Response:
        await self.sem.acquire()
        released = False

        def release() -> None:
            nonlocal released
            if not released:
                released = True
                self.sem.release()

        try:
            await self._wait_for_slot()
            response = await self.inner.handle_async_request(request)
        except BaseException:
            release()
            raise
        # Hold the concurrency slot until the body has been read or closed, so "1 in flight" really means
        # one, but pass the body on as it arrives: reading it all here first would stop streaming.
        return httpx.Response(
            status_code=response.status_code,
            headers=response.headers,
            stream=_ReleasingStream(response.stream, release),
            extensions=response.extensions,
            request=request,
        )

    async def aclose(self) -> None:
        await self.inner.aclose()
