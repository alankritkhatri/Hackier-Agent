// "Ask about this guide": a chat over the guide, its source pages and what the page shows.
// The backend (/api/chat) answers from the guide first, then searches the guide's pages (pgvector + full text),
// then the web, and escalates to support contacts with a ready-to-send message. Answers stream in.
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import * as api from "../lib/api";
import {
  buildAgentPrompt,
  buildWebPrompt,
  defaultRedirect,
} from "../lib/agentPrompt";
import type { Guide, ProgressEvent } from "../lib/types";
import { safeUrl } from "../lib/url";
import { copyText } from "./common";
import * as I from "./Icons";

/** Ask the chat from anywhere on the page (the "Stuck here?" links), without passing callbacks around. */
export function askChat(detail: { step?: number; text?: string }) {
  window.dispatchEvent(new CustomEvent("hackier:ask", { detail }));
}

const SESSION_KEY = "hackier:chat-session";
function sessionId(): string {
  try {
    let id = localStorage.getItem(SESSION_KEY);
    if (!id) {
      id = crypto.randomUUID();
      localStorage.setItem(SESSION_KEY, id);
    }
    return id;
  } catch {
    return crypto.randomUUID();
  }
}

type Msg = api.ChatMessage & {
  pending?: boolean;
  status?: string;
  error?: boolean;
};

const SUGGESTIONS = (g: Guide) => [
  "What should I decide before I start?",
  `Who do I contact if ${g.product.name}'s review is stuck?`,
  "Give me the Claude Cowork prompt",
  "Why might the token exchange fail?",
];

interface Props {
  g: Guide;
  guideId: string | null;
  doneSteps: Set<number>;
  live: boolean;
}

export function GuideChat({ g, guideId, doneSteps, live }: Props) {
  const [open, setOpen] = useState(false);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [step, setStep] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const sid = useMemo(sessionId, []);
  const list = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const ctrl = useRef<AbortController | null>(null);
  const loaded = useRef<string | null>(null);

  // What the page shows, so the chat can hand over or explain either prompt.
  const ui = () => {
    const redirectUri = defaultRedirect(g);
    return {
      web_prompt: buildWebPrompt(g, {
        agent: "Claude Cowork",
        appName: "",
        redirectUri,
      }).text,
      code_prompt: buildAgentPrompt(g, {
        agent: "Claude Code",
        stack: "Auto-detect",
        redirectUri,
      }).text,
      done_steps: [...doneSteps].sort((a, b) => a - b),
      step,
    };
  };

  // Earlier conversation for this guide (saved guides only), loaded the first time the panel opens.
  useEffect(() => {
    if (!open || !guideId || loaded.current === guideId) return;
    loaded.current = guideId;
    api.chatHistory(guideId, sid).then((h) => h.length && setMsgs(h));
  }, [open, guideId, sid]);

  // A new guide starts a new conversation.
  useEffect(() => {
    ctrl.current?.abort();
    setMsgs([]);
    setStep(null);
    loaded.current = null;
  }, [g.product.name, guideId]);

  useEffect(() => {
    const onAsk = (e: Event) => {
      const d =
        (e as CustomEvent<{ step?: number; text?: string }>).detail || {};
      setOpen(true);
      if (d.step) setStep(d.step);
      if (d.text) setInput(d.text);
      setTimeout(() => box.current?.focus(), 50);
    };
    window.addEventListener("hackier:ask", onAsk);
    return () => window.removeEventListener("hackier:ask", onAsk);
  }, []);

  useEffect(() => {
    const el = list.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [msgs, open]);

  useEffect(() => () => ctrl.current?.abort(), []);

  const send = async (text: string) => {
    const q = text.trim();
    if (!q || busy) return;
    setInput("");
    setBusy(true);
    const history = msgs
      .filter((m) => !m.pending && !m.error)
      .map(({ role, content }) => ({ role, content }));
    setMsgs((m) => [
      ...m,
      { role: "user", content: q },
      { role: "assistant", content: "", pending: true, status: "Thinking…" },
    ]);
    const patch = (fn: (m: Msg) => Msg) =>
      setMsgs((all) => all.map((m, i) => (i === all.length - 1 ? fn(m) : m)));
    ctrl.current = new AbortController();
    try {
      const res = await api.chat(
        {
          guide_id: guideId,
          guide: guideId ? null : (g as unknown as Record<string, unknown>),
          session_id: sid,
          message: q,
          ui: ui(),
          history,
        },
        {
          signal: ctrl.current.signal,
          onProgress: (p: ProgressEvent) =>
            p.status === "running" && patch((m) => ({ ...m, status: p.label })),
          onDelta: (t, reset) =>
            patch((m) => ({ ...m, content: reset ? t : m.content + t })),
        },
      );
      patch(() => ({
        role: "assistant",
        content: res.answer,
        sources: res.sources,
      }));
    } catch (e) {
      if ((e as Error).name === "AbortError") return;
      patch(() => ({
        role: "assistant",
        content: e instanceof Error ? e.message : "Something went wrong.",
        error: true,
      }));
    } finally {
      setBusy(false);
      setStep(null);
    }
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    send(input);
  };
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      send(input);
    }
  };

  if (!live) return null;

  // Rendered into <body>: the guide page animates in with a transform, which would pin "fixed" to the page.
  return createPortal(
    <>
      {!open && (
        <form
          className="gc-bar"
          onSubmit={(e) => {
            e.preventDefault();
            if (!input.trim()) return setOpen(true);
            setOpen(true);
            send(input);
          }}
        >
          <button
            className="gc-bar__avatar"
            type="button"
            aria-label="Open chat"
            onClick={() => setOpen(true)}
          >
            <HelperAvatar />
          </button>
          <input
            className="gc-bar__input"
            type="text"
            value={input}
            placeholder="Stuck? Ask anything about this guide…"
            aria-label={`Ask about the ${g.product.name} guide`}
            onChange={(e) => setInput(e.target.value)}
            maxLength={4000}
          />
          <button className="gc-bar__send" type="submit" aria-label="Send">
            <I.Arrow />
          </button>
        </form>
      )}
      {open && (
        <section
          className="gc"
          role="dialog"
          aria-label={`Ask about the ${g.product.name} guide`}
        >
          <header className="gc__head">
            <span className="gc-bar__avatar gc__avatar" aria-hidden="true">
              <HelperAvatar />
            </span>
            <div className="gc__headtext">
              <p className="gc__title">Ask about this guide</p>
              <p className="gc__sub">
                Answers from the guide, {g.product.name}'s docs and the web,
                with sources.
              </p>
            </div>
            <button
              className="icon-btn"
              type="button"
              aria-label="Close chat"
              onClick={() => setOpen(false)}
            >
              <I.X />
            </button>
          </header>

          <div className="gc__list" ref={list} aria-live="polite">
            {msgs.length === 0 && (
              <div className="gc__empty">
                <p>
                  Ask anything about the setup, an error you hit, or who to
                  contact.
                </p>
                <div className="gc__sugs">
                  {SUGGESTIONS(g).map((s) => (
                    <button
                      key={s}
                      type="button"
                      className="gc__sug"
                      onClick={() => send(s)}
                    >
                      {s}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {msgs.map((m, i) => (
              <div
                key={i}
                className={`gc__msg gc__msg--${m.role}${m.error ? " is-error" : ""}`}
              >
                {m.role === "assistant" ? (
                  <>
                    {m.pending && !m.content && (
                      <p className="gc__status">
                        <span
                          className="spinner spinner--sm"
                          aria-hidden="true"
                        />{" "}
                        {m.status}
                      </p>
                    )}
                    <Markdown text={m.content} />
                    {m.pending && m.content && m.status && (
                      <p className="gc__status gc__status--inline">
                        {m.status}
                      </p>
                    )}
                    {!m.pending && m.sources && m.sources.length > 0 && (
                      <p className="gc__sources">
                        Sources:{" "}
                        {m.sources.map((s, k) => (
                          <span key={s.url}>
                            {k > 0 && " · "}
                            <a
                              href={safeUrl(s.url) || "#"}
                              target="_blank"
                              rel="noopener noreferrer"
                            >
                              {s.title}
                            </a>
                          </span>
                        ))}
                      </p>
                    )}
                  </>
                ) : (
                  <p>{m.content}</p>
                )}
              </div>
            ))}
          </div>

          <form className="gc__form" onSubmit={onSubmit}>
            {step && (
              <p className="gc__ctx">
                About step {step}: {g.steps[step - 1]?.title}
                <button
                  type="button"
                  aria-label="Clear step"
                  onClick={() => setStep(null)}
                >
                  <I.X />
                </button>
              </p>
            )}
            <div className="gc__row">
              <textarea
                ref={box}
                rows={2}
                value={input}
                placeholder="Ask a question or paste an error…"
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={onKey}
                maxLength={4000}
              />
              {busy ? (
                <button
                  className="btn btn--sm"
                  type="button"
                  onClick={() => ctrl.current?.abort()}
                >
                  Stop
                </button>
              ) : (
                <button
                  className="btn btn--primary btn--sm"
                  type="submit"
                  disabled={!input.trim()}
                >
                  Send
                </button>
              )}
            </div>
            <p className="gc__hint">
              Don't paste client secrets or tokens. If you do, they're removed
              before saving.
            </p>
          </form>
        </section>
      )}
    </>,
    document.body,
  );
}

// ------------------------------------------------------------ the helper's avatar

/** A small illustrated woman: blinks, and her head sways gently. Original drawing, no external image. */
function HelperAvatar() {
  return (
    <svg className="gc-face" viewBox="0 0 40 40" aria-hidden="true">
      <circle cx="20" cy="20" r="20" fill="#dbe7ff" />
      {/* shoulders */}
      <path d="M6 40c1.5-7 7-10.5 14-10.5S32.5 33 34 40z" fill="#3b82f6" />
      <path d="M17 29.5h6l-.6 3.2a2.4 2.4 0 0 1-4.8 0z" fill="#e8b896" />
      <g className="gc-face__head">
        {/* hair, back */}
        <path d="M9.5 19c0-7 4.6-11.5 10.5-11.5S30.5 12 30.5 19v10.5c-2.2 1.3-4.6 1.8-7 1.6V22h-7v9.1c-2.4.2-4.8-.3-7-1.6z" fill="#3a2418" />
        {/* face */}
        <ellipse cx="20" cy="19.5" rx="7" ry="8.2" fill="#f1c7a5" />
        {/* hair, fringe */}
        <path d="M12.6 17.5c.6-5.3 3.6-8 7.4-8 4.4 0 7.4 3.2 7.6 8.2-3.4-.4-6.6-2-8.6-4.6-1.2 2.4-3.4 4-6.4 4.4z" fill="#3a2418" />
        {/* eyes */}
        <g className="gc-face__eyes" fill="#2a1a12">
          <ellipse cx="17.2" cy="20" rx="0.95" ry="1.15" />
          <ellipse cx="22.8" cy="20" rx="0.95" ry="1.15" />
        </g>
        {/* cheeks and smile */}
        <circle cx="15.6" cy="22.8" r="1.2" fill="#f19c8a" opacity=".45" />
        <circle cx="24.4" cy="22.8" r="1.2" fill="#f19c8a" opacity=".45" />
        <path d="M18 24.2c1.2 1.1 2.8 1.1 4 0" fill="none" stroke="#a24d3c" strokeWidth=".9" strokeLinecap="round" />
        {/* earrings */}
        <circle cx="12.9" cy="22.6" r=".8" fill="#f5c542" />
        <circle cx="27.1" cy="22.6" r=".8" fill="#f5c542" />
      </g>
    </svg>
  );
}

// ------------------------------------------------------------ a small, safe markdown renderer

function inline(text: string, key: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re =
    /(`[^`]+`)|(\*\*[^*]+\*\*)|\[([^\]]+)\]\(([^)\s]+)\)|(https?:\/\/[^\s)]+)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const k = `${key}-${i++}`;
    if (m[1]) out.push(<code key={k}>{m[1].slice(1, -1)}</code>);
    else if (m[2]) out.push(<strong key={k}>{m[2].slice(2, -2)}</strong>);
    else {
      const href = safeUrl(m[4] || m[5]);
      const label = m[3] || m[5];
      out.push(
        href ? (
          <a key={k} href={href} target="_blank" rel="noopener noreferrer">
            {label}
          </a>
        ) : (
          label
        ),
      );
    }
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

function CodeBlock({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="gc__code">
      <button
        type="button"
        className="gc__copy"
        onClick={async () => {
          await copyText(code);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        }}
      >
        {copied ? <I.Check /> : <I.Copy />} {copied ? "Copied" : "Copy"}
      </button>
      <pre>{code}</pre>
    </div>
  );
}

function Markdown({ text }: { text: string }) {
  const blocks: ReactNode[] = [];
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  let i = 0;
  let n = 0;
  while (i < lines.length) {
    const line = lines[i];
    const key = `b${n++}`;
    if (/^```/.test(line)) {
      const body: string[] = [];
      i++;
      while (i < lines.length && !/^```/.test(lines[i])) body.push(lines[i++]);
      i++;
      blocks.push(<CodeBlock key={key} code={body.join("\n")} />);
    } else if (/^#{1,4}\s/.test(line)) {
      blocks.push(
        <p key={key} className="gc__h">
          {inline(line.replace(/^#+\s/, ""), key)}
        </p>,
      );
      i++;
    } else if (/^\s*([-*]|\d+\.)\s/.test(line)) {
      const ordered = /^\s*\d+\./.test(line);
      const items: string[] = [];
      while (i < lines.length && /^\s*([-*]|\d+\.)\s/.test(lines[i]))
        items.push(lines[i++].replace(/^\s*([-*]|\d+\.)\s/, ""));
      const Tag = ordered ? "ol" : "ul";
      blocks.push(
        <Tag key={key}>
          {items.map((t, k) => (
            <li key={k}>{inline(t, `${key}-${k}`)}</li>
          ))}
        </Tag>,
      );
    } else if (/^>\s?/.test(line)) {
      const body: string[] = [];
      while (i < lines.length && /^>\s?/.test(lines[i]))
        body.push(lines[i++].replace(/^>\s?/, ""));
      const quote = body.join("\n");
      blocks.push(
        <div key={key} className="gc__quote">
          <CodeBlock code={quote.replace(/\*\*/g, "")} />
        </div>,
      );
    } else if (!line.trim()) {
      i++;
    } else {
      const para: string[] = [];
      while (
        i < lines.length &&
        lines[i].trim() &&
        !/^(```|#{1,4}\s|\s*([-*]|\d+\.)\s|>)/.test(lines[i])
      )
        para.push(lines[i++]);
      blocks.push(<p key={key}>{inline(para.join(" "), key)}</p>);
    }
  }
  return <div className="gc__md">{blocks}</div>;
}
