// All calls to the FastAPI backend. Model calls stream server-sent events: "progress" updates go to
// onProgress, "result" resolves, "error" rejects. In demo mode the bundled Notion sample stands in.
import { MOCK_NOTION } from "../data/mockNotion";
import type {
  GuideListItem,
  Health,
  IdentifyResult,
  OAuthCheck,
  Product,
  RawGuide,
  ProgressEvent,
  SavedGuide,
} from "./types";

const API = (import.meta.env.VITE_API_URL ?? "").replace(/\/+$/, "");

export const SAMPLE_PRODUCT = MOCK_NOTION.product as Product;

type Opts = {
  onProgress?: (p: ProgressEvent) => void;
  /** The guide while it is being written: incomplete JSON, parsed. Only research sends it. */
  onPartial?: (draft: RawGuide) => void;
  /** Text as it is written (the chat). reset: drop what was streamed so far. */
  onDelta?: (text: string, reset: boolean) => void;
  signal?: AbortSignal;
};

/** The stream ended without a result: a proxy or the network cut it, not the server failing. */
class StreamClosed extends Error {
  constructor() {
    super("The connection closed before the research finished.");
  }
}

async function stream<T>(
  endpoint: string,
  payload: unknown,
  { onProgress = () => {}, onPartial, onDelta, signal }: Opts = {},
): Promise<T> {
  const res = await fetch(`${API}/api/${endpoint}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "text/event-stream",
    },
    body: JSON.stringify(payload),
    signal,
  });
  if (!res.ok || !res.body) {
    let message = `Server error (${res.status})`;
    try {
      const j = await res.json();
      message =
        j.error ||
        (Array.isArray(j.detail)
          ? j.detail.map((d: { msg: string }) => d.msg).join("; ")
          : j.detail) ||
        message;
    } catch {
      /* keep the generic message */
    }
    throw new Error(message);
  }

  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += value.replace(/\r\n/g, "\n");
    let idx;
    while ((idx = buffer.indexOf("\n\n")) !== -1) {
      const raw = buffer.slice(0, idx);
      buffer = buffer.slice(idx + 2);
      let event = "message";
      let data = "";
      for (const line of raw.split("\n")) {
        if (line.startsWith("event:")) event = line.slice(6).trim();
        else if (line.startsWith("data:")) data += line.slice(5).trim();
      }
      if (!data) continue;
      const parsed = JSON.parse(data);
      if (event === "progress") onProgress(parsed);
      else if (event === "partial") onPartial?.(parsed.guide);
      else if (event === "delta")
        onDelta?.(parsed.text || "", Boolean(parsed.reset));
      else if (event === "result") return parsed as T;
      else if (event === "error")
        throw new Error(parsed.message || "Research failed");
    }
  }
  throw new StreamClosed();
}

const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener(
      "abort",
      () => (
        clearTimeout(t),
        reject(new DOMException("Aborted", "AbortError"))
      ),
      { once: true },
    );
  });

export async function identify(
  query: string,
  live: boolean,
  opts: Opts = {},
): Promise<IdentifyResult> {
  if (live) return stream<IdentifyResult>("identify", { query }, opts);
  const { onProgress = () => {}, signal } = opts;
  const label = `Looking up “${query}”`;
  onProgress({ id: "id", label, status: "running" });
  await sleep(500, signal);
  onProgress({ id: "id", label, status: "done" });
  if (/notion/i.test(query))
    return {
      status: "match",
      candidates: [MOCK_NOTION.product as Product],
      sample: true,
    };
  return { status: "demo_only", candidates: [] };
}

/** Does the product offer OAuth to third-party apps? Demo mode only has the Notion sample, which does. */
export async function checkOAuth(
  product: Product,
  live: boolean,
  opts: Opts = {},
): Promise<OAuthCheck> {
  if (live) return stream<OAuthCheck>("check", { product }, opts);
  const { onProgress = () => {}, signal } = opts;
  const label = `Checking whether ${product.name} supports OAuth`;
  onProgress({ id: "oauth-check", label, status: "running" });
  await sleep(500, signal);
  onProgress({
    id: "oauth-check",
    label,
    status: "done",
    detail: "Yes · OAuth 2.0",
  });
  return {
    status: "yes",
    methods: ["OAuth 2.0"],
    reason: "",
    evidence: "",
    source: "",
  };
}

export async function research(
  product: Product,
  live: boolean,
  opts: Opts & { refresh?: boolean; notes?: string } = {},
): Promise<SavedGuide> {
  const { refresh = false, notes = "", ...rest } = opts;
  if (live) {
    const body = { product, refresh, notes: notes.trim().slice(0, 1000) };
    // The server keeps researching when a stream drops, and a request for the same product joins that
    // job. So reconnect quietly; never with refresh, which could start the paid research over.
    for (let attempt = 0; ; attempt++) {
      try {
        const saved = await stream<SavedGuide>(
          "research",
          attempt ? { ...body, refresh: false } : body,
          rest,
        );
        if (attempt)
          rest.onProgress?.({ id: "reconnect", label: "Reconnected", status: "done" });
        return saved;
      } catch (e) {
        if (!(e instanceof StreamClosed) || attempt >= 3 || rest.signal?.aborted) throw e;
        rest.onProgress?.({
          id: "reconnect",
          label: "Connection dropped, reconnecting",
          status: "running",
        });
        await sleep(1000 * (attempt + 1), rest.signal);
      }
    }
  }

  // Same ids and detail format as the backend, so the onboarding panel behaves the same in demo mode.
  const { onProgress = () => {}, onPartial, signal } = rest;
  const steps: [string, string, number, string?][] = [
    [
      "q-setup",
      "Reading Notion's OAuth setup docs",
      900,
      "3 pages · developers.notion.com",
    ],
    [
      "q-scopes",
      "Reading Notion's scopes and permissions reference",
      700,
      "2 pages · developers.notion.com",
    ],
    [
      "q-market",
      "Checking Notion's marketplace and listing rules",
      800,
      "2 pages · notion.com, developers.notion.com",
    ],
    [
      "q-review",
      "Checking Notion's app review and verification process",
      700,
      "2 pages · developers.notion.com",
    ],
    [
      "q-changes",
      "Scanning Notion's changelog for OAuth changes",
      600,
      "1 page · developers.notion.com",
    ],
    [
      "q-community",
      "Looking for community reports on the review process",
      700,
      "2 pages · stackoverflow.com, reddit.com",
    ],
    ["collect", "Collected 10 pages (8 official)", 200],
    ["write", "Writing the guide from the sources", 1000],
  ];
  for (const [id, label, ms, detail] of steps) {
    if (id !== "collect") onProgress({ id, label, status: "running" });
    // Write the sample out step by step, the way a live guide arrives.
    if (id === "write" && onPartial) {
      const g = structuredClone(MOCK_NOTION) as RawGuide;
      const { product, summary, oauth, process } = g;
      for (let n = 0; n <= g.steps.length; n++) {
        onPartial({
          product,
          summary,
          oauth,
          process,
          steps: g.steps.slice(0, n),
        });
        await sleep(450, signal);
      }
    }
    await sleep(ms, signal);
    onProgress({ id, label, status: "done", detail });
  }
  return {
    id: null,
    created_at: null,
    cached: false,
    model: "sample",
    guide: structuredClone(MOCK_NOTION),
  };
}

export async function health(): Promise<Health> {
  try {
    const r = await fetch(`${API}/api/health`, { cache: "no-store" });
    if (!r.ok) throw new Error();
    const j = await r.json();
    return {
      live: Boolean(j.live),
      db: Boolean(j.db),
      model: j.model,
      reachable: true,
      missing: Array.isArray(j.missing) ? j.missing.map(String) : [],
    };
  } catch {
    return { live: false, db: false, reachable: false, missing: [] };
  }
}

/** Products matching what the user is typing. Empty on any failure (demo mode, offline, slow). */
export async function suggest(
  q: string,
  signal?: AbortSignal,
): Promise<{ name: string; domain: string }[]> {
  try {
    const r = await fetch(`${API}/api/suggest?q=${encodeURIComponent(q)}`, {
      signal,
    });
    return r.ok ? await r.json() : [];
  } catch {
    return [];
  }
}

/** How many saved guides the /guides page lists. */
export const SAVED_LIMIT = 50;

// Kept in localStorage, so a page shows the last list at once, even after a reload, while it fetches again.
const listKey = (limit: number) => `hackier:guides:${limit}`;

/** The last list fetched for this limit, or undefined if this browser has none. */
export function cachedGuides(limit = 8): GuideListItem[] | undefined {
  try {
    const raw = localStorage.getItem(listKey(limit));
    const items = raw ? JSON.parse(raw) : undefined;
    return Array.isArray(items) ? items : undefined;
  } catch {
    return undefined;
  }
}

export async function listGuides(limit = 8): Promise<GuideListItem[]> {
  try {
    const r = await fetch(`${API}/api/guides?limit=${limit}`);
    if (!r.ok) return cachedGuides(limit) ?? [];
    const items: GuideListItem[] = await r.json();
    try {
      localStorage.setItem(listKey(limit), JSON.stringify(items));
    } catch {
      /* storage full or blocked: the list still shows */
    }
    return items;
  } catch {
    return cachedGuides(limit) ?? [];
  }
}

/** The saved guide for this product, or null (none saved, demo mode, or any failure). */
export async function findSaved(product: Product, signal?: AbortSignal): Promise<SavedGuide | null> {
  try {
    const r = await fetch(`${API}/api/guides/lookup`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ product }),
      signal,
    });
    return r.ok ? await r.json() : null;
  } catch (e) {
    if (e instanceof DOMException && e.name === "AbortError") throw e;
    return null;
  }
}

export async function getGuide(id: string): Promise<SavedGuide> {
  const r = await fetch(`${API}/api/guides/${encodeURIComponent(id)}`);
  if (!r.ok)
    throw new Error(
      r.status === 404
        ? "That guide no longer exists."
        : `Server error (${r.status})`,
    );
  return r.json();
}

// ------------------------------------------------------------ guide chat

export interface ChatAnswer {
  answer: string;
  sources: { title: string; url: string }[];
  redacted: boolean;
}

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
  sources?: { title: string; url: string }[];
}

export interface ChatPayload {
  guide_id: string | null;
  guide: RawGuide | null;
  session_id: string;
  message: string;
  ui: {
    web_prompt: string;
    code_prompt: string;
    done_steps: number[];
    step: number | null;
  };
  history: { role: string; content: string }[];
}

export const chat = (payload: ChatPayload, opts: Opts = {}) =>
  stream<ChatAnswer>("chat", payload, opts);

export async function chatHistory(
  guideId: string,
  sessionId: string,
): Promise<ChatMessage[]> {
  const r = await fetch(
    `${API}/api/chat/history?guide_id=${encodeURIComponent(guideId)}&session_id=${encodeURIComponent(sessionId)}`,
  );
  return r.ok ? r.json() : [];
}
