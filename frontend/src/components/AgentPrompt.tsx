import { useEffect, useMemo, useRef, useState } from "react";
import {
  AGENTS,
  STACKS,
  WEB_AGENTS,
  buildAgentPrompt,
  buildWebPrompt,
  defaultRedirect,
  downloadPrompt,
  isLocalRedirect,
  type Agent,
  type Stack,
  type WebAgent,
} from "../lib/agentPrompt";
import { localhostText } from "../lib/guide";
import type { Guide } from "../lib/types";
import { faviconUrl, rootOf } from "../lib/url";
import { copyText } from "./common";
import * as I from "./Icons";

/** Logos of the agents a prompt works with, from each product's own favicon. */
type Mark = { name: string; host: string };
const WEB_MARKS: Mark[] = [
  { name: "Claude Cowork", host: "claude.ai" },
  { name: "ChatGPT agent", host: "chatgpt.com" },
  { name: "Perplexity Comet", host: "perplexity.ai" },
  { name: "Gemini in Chrome", host: "gemini.google.com" },
];
const CODE_MARKS: Mark[] = [
  { name: "Claude Code", host: "claude.ai" },
  { name: "Cursor", host: "cursor.com" },
  { name: "Codex", host: "openai.com" },
];

function AgentLogos({ marks }: { marks: Mark[] }) {
  return (
    <span
      className="ap-logos"
      title={`Works with ${marks.map((m) => m.name).join(", ")}`}
    >
      {marks.map((m) => (
        <span key={m.host} className="ap-logo">
          <img
            src={faviconUrl(m.host, 64)}
            alt={m.name}
            width="18"
            height="18"
            loading="lazy"
          />
        </span>
      ))}
    </span>
  );
}

/** Copy button with a short "Copied" state. */
function CopyPill({ text, writing = false }: { text: string; writing?: boolean }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<number>(0);
  useEffect(() => () => clearTimeout(timer.current), []);
  return (
    <button
      className={`ap-pill ap-pill--copy${copied ? " is-copied" : ""}`}
      type="button"
      disabled={writing}
      title={writing ? "Ready once the guide is finished and checked" : undefined}
      onClick={async () => {
        await copyText(text);
        setCopied(true);
        clearTimeout(timer.current);
        timer.current = window.setTimeout(() => setCopied(false), 1800);
      }}
    >
      {copied ? <I.Check /> : <I.Copy />}
      <span aria-live="polite">
        {writing ? "Writing prompt…" : copied ? "Copied" : "Copy prompt"}
      </span>
    </button>
  );
}

/**
 * On top of the guide, the two hand-offs in order:
 *   1. the provider's website (a browser agent such as Claude Cowork, or by hand with the manual steps below),
 *   2. the code (a coding agent), which needs the client ID and redirect URI from step 1.
 */
/** `writing`: the guide is still streaming in, so the prompts fill in live but can't be copied or downloaded yet. */
export function AgentPromptBox({ g, writing = false }: { g: Guide; writing?: boolean }) {
  const [agent, setAgent] = useState<Agent>("Claude Code");
  const [webAgent, setWebAgent] = useState<WebAgent>("Claude Cowork");
  const [stack, setStack] = useState<Stack>("Auto-detect");
  const [appName, setAppName] = useState("");
  // Empty until the developer types theirs: the example shows as a placeholder and the prompts use it meanwhile.
  const [redirectInput, setRedirectInput] = useState("");
  useEffect(() => setRedirectInput(""), [g.product.name]);
  const exampleRedirect = defaultRedirect(g);
  const redirectUri = redirectInput.trim() || exampleRedirect;

  const code = useMemo(
    () => buildAgentPrompt(g, { agent, stack, redirectUri }),
    [g, agent, stack, redirectUri],
  );
  const web = useMemo(
    () => buildWebPrompt(g, { agent: webAgent, appName, redirectUri }),
    [g, webAgent, appName, redirectUri],
  );

  // Shared by both prompts: the redirect URI must match between the console and the code.
  const redirectField = (
    <label className="ap__opt ap__opt--grow">
      <span>Redirect URI (same in both)</span>
      <input
        type="url"
        className={redirectInput.trim() ? "" : "is-empty"}
        value={redirectInput}
        placeholder={exampleRedirect}
        spellCheck={false}
        autoComplete="off"
        onChange={(e) => setRedirectInput(e.target.value)}
      />
      {!redirectInput.trim() && (
        <small className="ap__hint">
          Enter your app's callback URL. Until then, the prompts use this
          example.
        </small>
      )}
      <LocalhostNote g={g} redirectUri={redirectUri} />
    </label>
  );

  return (
    <section className="ap" aria-labelledby="ap-title">
      <h2 id="ap-title" className="ap-manual">
        Agent setup
      </h2>

      <div className="ap-stack">
        {/* ---------- 1. the provider's website: a browser agent ---------- */}
        <div className="ap-card" id="agent-web">
          <p className="ap-card__k">
            <span className="ap-card__step">Agent step 1</span>
            In the browser
          </p>
          <h3 className="ap-card__title">
            Set up the app on {g.product.name}'s website using Agent's Cowork
            (Claude Cowork,ChatGPT work,etc)
          </h3>

          <div className="ap__row">
            <CopyPill text={web.text} writing={writing} />
            <AgentLogos marks={WEB_MARKS} />
          </div>
          <details className="ap__more">
            <summary>Details & customize</summary>
            <dl className="ap-facts">
              <div>
                <dt>Localhost redirect</dt>
                <dd>{localhostText(g).short}</dd>
              </div>
              <div>
                <dt>Stops for</dt>
                <dd>Legal terms, payment, sign-in checks, review submission</dd>
              </div>
            </dl>
            <p className="ap-card__note">
              <I.Alert />
              <span>
                Watch it run. Take over any time; it picks up your changes.
              </span>
            </p>
            <div className="ap__opts">
              <label className="ap__opt">
                <span>Agent</span>
                <select
                  value={webAgent}
                  onChange={(e) => setWebAgent(e.target.value as WebAgent)}
                >
                  {WEB_AGENTS.map((a) => (
                    <option key={a}>{a}</option>
                  ))}
                </select>
              </label>
              <label className="ap__opt ap__opt--grow">
                <span>App name</span>
                <input
                  type="text"
                  value={appName}
                  placeholder="Ask me"
                  onChange={(e) => setAppName(e.target.value)}
                />
              </label>
              {redirectField}
              <button
                className="btn btn--ghost btn--sm ap__dl"
                type="button"
                disabled={writing}
                onClick={() => downloadPrompt(g, web.text, "web-setup")}
              >
                <I.Download /> .md
              </button>
            </div>
            <pre className="ap__pre" tabIndex={0}>
              {web.text}
            </pre>
          </details>
        </div>

        {/* ---------- 2. the codebase: a coding agent, once the app exists ---------- */}
        <div className="ap-card" id="agent-code">
          <p className="ap-card__k">
            <span className="ap-card__step">Agent step 2</span>
            In your codebase
          </p>
          <h3 className="ap-card__title">
            Add {g.product.name} OAuth to your project code
          </h3>
          <div className="ap__row">
            <CopyPill text={code.text} writing={writing} />
            <AgentLogos marks={CODE_MARKS} />
          </div>
          <details className="ap__more">
            <summary>Details & customize</summary>
            <dl className="ap-facts">
              <div>
                <dt>Localhost redirect</dt>
                <dd>{localhostText(g).short}</dd>
              </div>
              <div>
                <dt>Needs</dt>
                <dd>Client ID and redirect URI from agent step 1</dd>
              </div>
            </dl>
            <p className="ap-card__note">
              <I.Alert />
              <span>
                Review every change before you commit, especially token storage.
              </span>
            </p>
            <div className="ap__opts">
              <label className="ap__opt">
                <span>Agent</span>
                <select
                  value={agent}
                  onChange={(e) => setAgent(e.target.value as Agent)}
                >
                  {AGENTS.map((a) => (
                    <option key={a}>{a}</option>
                  ))}
                </select>
              </label>
              <label className="ap__opt">
                <span>Stack</span>
                <select
                  value={stack}
                  onChange={(e) => setStack(e.target.value as Stack)}
                >
                  {STACKS.map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
              </label>
              {redirectField}
              <button
                className="btn btn--ghost btn--sm ap__dl"
                type="button"
                disabled={writing}
                onClick={() => downloadPrompt(g, code.text, "coding-agent")}
              >
                <I.Download /> .md
              </button>
            </div>
            {code.unknown.length > 0 && (
              <p className="ap__warn">
                <I.Alert />{" "}
                <span>
                  Unknown, the agent will ask you: {code.unknown.join(", ")}
                </span>
              </p>
            )}
            <pre className="ap__pre" tabIndex={0}>
              {code.text}
            </pre>
          </details>
        </div>
      </div>

      <p className="ap-or" role="separator" aria-label="or">
        <span>OR</span>
      </p>
      <h2 className="ap-manual">Manual Steps</h2>
      <p className="ap-manual__sub">
        Platform steps on {g.product.name}'s website first, then code.
      </p>
    </section>
  );
}

/** Whether the provider takes a localhost redirect URI, and a warning when the one entered won't work. */
export function LocalhostNote({ g, redirectUri }: { g: Guide; redirectUri?: string }) {
  const t = localhostText(g);
  const v = g.oauth.localhost_redirect;
  const clash = v === "no" && redirectUri && isLocalRedirect(redirectUri);
  return (
    <small className={`lh-note${clash ? " lh-note--warn" : ""}`} data-v={v}>
      {clash && <I.Alert />}
      <span>
        <b>Localhost redirect:</b> {t.long.replace(/\.+$/, "")}.
        {clash && ` This URI is on localhost, so ${g.product.name} will reject it.`}
      </span>
    </small>
  );
}

/** Real screen recordings of a provider's console, by root domain. Files live in public/walkthroughs/. */
const RECORDINGS: Record<string, { src: string; caption: string }> = {
  "notion.com": {
    src: "/walkthroughs/notion.gif",
    caption: "Notion · Developer connections",
  },
  "github.com": {
    src: "/walkthroughs/github.gif",
    caption: "GitHub · Developer settings › OAuth Apps",
  },
};
RECORDINGS["notion.so"] = RECORDINGS["notion.com"];

/** A recording of the provider's console, shown above the manual steps when there is one. */
export function Recording({ g }: { g: Guide }) {
  const rec =
    RECORDINGS[rootOf(g.product.developer_portal)] ??
    RECORDINGS[rootOf(g.product.website)];
  if (!rec) return null;
  return (
    <figure className="ap-rec">
      <img
        src={rec.src}
        alt={`Screen recording: ${rec.caption}`}
        loading="lazy"
      />
      <figcaption>Screen recording · {rec.caption}</figcaption>
    </figure>
  );
}
