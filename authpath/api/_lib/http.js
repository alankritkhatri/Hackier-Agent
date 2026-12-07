// Small HTTP helpers shared by every function: timeouts, retries with backoff, JSON responses.

export class UpstreamError extends Error {
  constructor(service, message, status = 0) {
    super(`${service}: ${message}`);
    this.service = service;
    this.status = status;
  }
}

const sleep = (ms, signal) =>
  new Promise((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => {
      clearTimeout(t);
      reject(signal.reason ?? new Error("aborted"));
    }, { once: true });
  });

/** fetch() that gives up after `ms` milliseconds, and also stops when `signal` aborts. */
export async function fetchWithTimeout(url, init = {}, ms = 15000, signal) {
  const timeout = AbortSignal.timeout(ms);
  const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
  try {
    return await fetch(url, { ...init, signal: combined });
  } catch (err) {
    if (signal?.aborted) throw err;
    if (timeout.aborted) throw new UpstreamError(new URL(url).host, `timed out after ${ms / 1000}s`);
    throw err;
  }
}

/**
 * POST/GET JSON to a third-party API, retrying network errors, 429 and 5xx with exponential backoff
 * (honouring Retry-After). Other 4xx fail at once with the API's own message.
 */
export async function requestJson(service, url, { method = "POST", headers = {}, body, timeoutMs = 20000, tries = 3, signal } = {}) {
  let last;
  for (let attempt = 0; attempt < tries; attempt++) {
    let res;
    try {
      res = await fetchWithTimeout(
        url,
        { method, headers: { "content-type": "application/json", ...headers }, body: body ? JSON.stringify(body) : undefined },
        timeoutMs,
        signal,
      );
    } catch (err) {
      if (signal?.aborted) throw err;
      last = err instanceof UpstreamError ? err : new UpstreamError(service, err.message);
      await sleep(1000 * 2 ** attempt, signal);
      continue;
    }
    if (res.ok) return res.json();
    const text = await res.text().catch(() => "");
    let message = text.slice(0, 300);
    try {
      const j = JSON.parse(text);
      message = j.error?.message || j.error || j.message || message;
    } catch {}
    last = new UpstreamError(service, `${res.status} ${message}`, res.status);
    if (res.status !== 429 && res.status < 500) throw last;
    const retryAfter = Number(res.headers.get("retry-after"));
    await sleep(Math.min(20000, (retryAfter > 0 ? retryAfter * 1000 : 1500 * 2 ** attempt)), signal);
  }
  throw last;
}

export async function readBody(req) {
  if (req.body && typeof req.body === "object") return req.body; // Vercel already parsed it
  if (typeof req.body === "string") return JSON.parse(req.body || "{}");
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const raw = Buffer.concat(chunks).toString("utf8");
  return raw ? JSON.parse(raw) : {};
}

export function sendJson(res, status, data) {
  res.statusCode = status;
  res.setHeader("content-type", "application/json; charset=utf-8");
  res.setHeader("cache-control", "no-store");
  res.end(JSON.stringify(data));
}

/** Open a server-sent-events stream. Returns emit(event, data) and close(). */
export function openSse(res) {
  res.statusCode = 200;
  res.setHeader("content-type", "text/event-stream; charset=utf-8");
  res.setHeader("cache-control", "no-cache, no-transform");
  res.setHeader("x-accel-buffering", "no");
  res.flushHeaders?.();
  const keepAlive = setInterval(() => res.write(": keep-alive\n\n"), 15000);
  return {
    emit(event, data) {
      if (!res.writableEnded) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    },
    close() {
      clearInterval(keepAlive);
      if (!res.writableEnded) res.end();
    },
  };
}

export const hostOf = (u) => {
  try {
    return new URL(u).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
};

/** 'developers.notion.com' → 'notion.com', 'support.google.co.uk' → 'google.co.uk' */
export function baseDomain(u) {
  const h = u.includes("://") ? hostOf(u) : u.replace(/^www\./, "");
  const p = h.split(".");
  if (p.length > 2 && /^(co|com|org|net|gov|ac|edu)$/.test(p.at(-2)) && p.at(-1).length === 2) return p.slice(-3).join(".");
  return p.slice(-2).join(".");
}

export function normUrl(u) {
  try {
    const x = new URL(u);
    x.hash = "";
    for (const k of [...x.searchParams.keys()]) if (/^utm_/.test(k)) x.searchParams.delete(k);
    return (x.host.replace(/^www\./, "") + x.pathname.replace(/\/+$/, "") + x.search).toLowerCase();
  } catch {
    return String(u).toLowerCase();
  }
}
