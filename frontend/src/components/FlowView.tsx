// Onboarding: find the product, confirm it, then watch the research run.
import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { estimate, remainingText } from "../lib/estimate";
import type {
  Health,
  OAuthCheck,
  Product,
  ProgressEvent,
  RawGuide,
} from "../lib/types";
import { hostOf, isOfficial, safeUrl, shortUrl } from "../lib/url";
import { AsciiField } from "./AsciiField";
import { ExtLink, Logo, TileIcon } from "./common";
import { NOT_PROVIDER, ScopeNote } from "./ScopeNote";
import * as I from "./Icons";

export const STAGES: Record<number, string> = {
  1: "Find your product",
  2: "Read the official docs",
  3: "Check review and listing rules",
  4: "Write your guide",
};

/** Which onboarding step a progress event belongs to (0 = no change). */
export const stageFor = (id: string) =>
  /^ratelimit/.test(id)
    ? 0
    : /^(q-market|q-review|q-changes|q-community)$/.test(id)
      ? 3
      : /^(collect|write|verify|followup-\d+|cache|q-support)$/.test(id)
        ? 4
        : 2;

export type FrameState = "busy" | "idle" | "error";

interface ShellProps {
  title: string;
  stage: number;
  frameState: FrameState;
  productName: string;
  live: boolean;
  pages: number;
  pagesSub: string;
  elapsed: string;
  allDone?: boolean;
  onHome: () => void;
  children: ReactNode;
}

export function FlowShell({
  title,
  stage,
  frameState,
  pages,
  pagesSub,
  elapsed,
  allDone,
  onHome,
  children,
}: ShellProps) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus({ preventScroll: true }), []);
  const stateOf = (k: number) =>
    allDone || k < stage
      ? "done"
      : k === stage
        ? frameState === "error"
          ? "error"
          : "active"
        : "todo";

  return (
    <section className="view" aria-labelledby="flow-title">
      {/* Above both columns, so the stat card and the main card start level. */}
      <button className="back-link flow__back" type="button" onClick={onHome}>
        <I.Back />
        New search
      </button>
      <div className="flow" data-state={frameState}>
        <div className="flow__main">
          {/* Not shown, but names the page for screen readers and takes focus when the step changes. */}
          <h2
            id="flow-title"
            className="visually-hidden"
            ref={heading}
            tabIndex={-1}
          >
            {title}
          </h2>
          <div>{children}</div>
        </div>

        <aside className="flow__side">
          <div className="stat-card">
            <div className="stat-card__row">
              <div className="stat-card__col">
                <span className="stat-card__k">
                  <I.Doc />
                  Pages read
                </span>
                <span className="stat-card__v">{pages}</span>
                <span className="stat-card__s">{pagesSub}</span>
              </div>
              <span className="stat-card__sep" aria-hidden="true" />
              <div className="stat-card__col">
                <span className="stat-card__k">
                  <svg
                    viewBox="0 0 24 24"
                    width="16"
                    height="16"
                    aria-hidden="true"
                  >
                    <circle
                      cx="12"
                      cy="12"
                      r="8"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.8"
                    />
                    <path
                      d="M12 8v4l3 2"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      strokeLinecap="round"
                    />
                  </svg>
                  Elapsed
                </span>
                <span className="stat-card__v mono" aria-label="Elapsed time">
                  {elapsed}
                </span>
                <span className="stat-card__s">for 6 searches</span>
              </div>
            </div>
          </div>
          <ol className="stepper" aria-label="Progress">
            {[1, 2, 3, 4].map((k) => {
              const st = stateOf(k);
              return (
                <li
                  key={k}
                  className="stepper__item"
                  data-state={st}
                  aria-current={k === stage ? "step" : undefined}
                >
                  <span className="stepper__n">
                    {st === "done" ? (
                      <I.Check />
                    ) : st === "active" && frameState === "busy" ? (
                      <span
                        className="spinner spinner--sm"
                        aria-hidden="true"
                      />
                    ) : (
                      k
                    )}
                  </span>
                  <span className="stepper__text">
                    <span className="stepper__k">Step {k}</span>
                    {STAGES[k]}
                    <span className="visually-hidden">
                      ,{" "}
                      {st === "todo"
                        ? "not started"
                        : st === "active"
                          ? "in progress"
                          : st === "error"
                            ? "failed"
                            : "done"}
                    </span>
                  </span>
                </li>
              );
            })}
          </ol>
        </aside>
      </div>
    </section>
  );
}

// ------------------------------------------------------------ bodies

function ProductHead({ p, pill }: { p: Product; pill?: string }) {
  const host = hostOf(p.website) || hostOf(p.developer_portal);
  return (
    <div className="pcard__head">
      <Logo product={p} />
      <div className="pcard__id">
        <p className="pcard__name">{p.name}</p>
        {host && <p className="pcard__host">{host}</p>}
      </div>
      {pill && (
        <span className="found">
          <I.Check />
          {pill}
        </span>
      )}
    </div>
  );
}

export function Identifying({
  query,
  status,
}: {
  query: string;
  status: string;
}) {
  return (
    <div className="pcard" aria-busy="true">
      <div className="pcard__head">
        <span className="logo">
          <span className="spinner" />
        </span>
        <div className="pcard__id">
          <p className="pcard__name">Looking up “{query}”…</p>
          <p className="pcard__host" role="status">
            {status}
          </p>
        </div>
      </div>
      <div className="sk sk--inline" style={{ width: "88%" }} />
      <div className="sk sk--inline" style={{ width: "62%" }} />
      <div className="facts">
        <span className="sk sk--fact" />
        <span className="sk sk--fact" />
        <span className="sk sk--fact" />
      </div>
    </div>
  );
}

export function ErrorBlock({
  message,
  label,
  onRetry,
}: {
  message: string;
  label: string;
  onRetry: () => void;
}) {
  return (
    <>
      <div className="notice notice--error" role="alert">
        <strong>Something went wrong.</strong> {message}
      </div>
      <button className="btn" type="button" onClick={onRetry}>
        {label}
      </button>
    </>
  );
}

export function DemoOnly({
  query,
  health,
  onSample,
  onHome,
}: {
  query: string;
  health: Health | null;
  onSample: () => void;
  onHome: () => void;
}) {
  const missing = health?.missing ?? [];
  return (
    <div className="pcard">
      <div className="notice">
        <strong>Live research is off,</strong> so Hackier can only show its
        built-in Notion sample.{" "}
        {health && !health.reachable ? (
          <>
            The backend isn't answering: check it is running and that{" "}
            <code>VITE_API_URL</code> points at it.
          </>
        ) : (
          <>
            The backend is missing{" "}
            {missing.length
              ? missing.map((k, i) => (
                  <span key={k}>
                    {i ? (i === missing.length - 1 ? " and " : ", ") : ""}
                    <code>{k}</code>
                  </span>
                ))
              : "its API keys"}
            . Add {missing.length === 1 ? "it" : "them"} to its environment
            variables (<code>backend/.env</code> locally, or your host's
            settings) and restart it
          </>
        )}{" "}
        to research “{query}”.
      </div>
      <div className="pcard__actions">
        <button className="btn btn--ink" type="button" onClick={onSample}>
          Open the Notion sample
        </button>
        <button className="btn" type="button" onClick={onHome}>
          New search
        </button>
      </div>
    </div>
  );
}

export function NotFound({
  query,
  onRefine,
}: {
  query: string;
  onRefine: () => void;
}) {
  return (
    <div className="pcard">
      <p className="muted" style={{ margin: 0 }}>
        Hackier could not find a product called “{query}”. Try its website
        address, for example <code>slack.com</code>.
      </p>
      <div className="pcard__actions">
        <button className="btn" type="button" onClick={onRefine}>
          Search again
        </button>
      </div>
    </div>
  );
}

export function Candidates({
  candidates,
  footer,
  onPick,
  onRefine,
}: {
  candidates: Product[];
  footer: string;
  onPick: (p: Product) => void;
  onRefine: () => void;
}) {
  return (
    <>
      <div className="candidates" role="list">
        {candidates.map((c) => (
          <div role="listitem" key={c.name + c.website}>
            <button
              className="candidate"
              type="button"
              onClick={() => onPick(c)}
            >
              <Logo product={c} />
              <span style={{ minWidth: 0 }}>
                <span className="candidate__name">{c.name}</span>
                <span className="candidate__meta" style={{ display: "block" }}>
                  {c.description}
                </span>
                <span className="candidate__host">{hostOf(c.website)}</span>
              </span>
              <I.Chevron />
            </button>
          </div>
        ))}
      </div>
      <p className="muted" style={{ marginTop: 16, fontSize: 14 }}>
        {footer}{" "}
        <button
          className="back-link"
          style={{ display: "inline" }}
          type="button"
          onClick={onRefine}
        >
          Search with a website instead
        </button>
      </p>
    </>
  );
}

interface ConfirmProps {
  product: Product;
  hasOthers: boolean;
  onConfirm: (notes: string) => void;
  onOthers: () => void;
  onAnother: () => void;
}

const COVERS = [
  "App registration & client secret",
  "Scopes & redirect URLs",
  "Review, verification & listing",
];

/** Chat-style confirm step: what Hackier found, an optional question from the developer, then go. */
export function Confirm({
  product: c,
  hasOthers,
  onConfirm,
  onOthers,
  onAnother,
}: ConfirmProps) {
  const [notes, setNotes] = useState("");
  const box = useRef<HTMLTextAreaElement>(null);
  useEffect(() => box.current?.focus({ preventScroll: true }), [c]);
  const host = hostOf(c.website) || hostOf(c.developer_portal);
  const other = c.party && c.party !== "provider" ? NOT_PROVIDER[c.party] : null;
  const docs = safeUrl(c.developer_portal) || safeUrl(c.website);
  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    onConfirm(notes);
  };

  return (
    <div className="chat">
      <article className="summary" aria-label={c.name}>
        <div className="summary__head">
          <Logo product={c} />
          <div className="summary__id">
            <h3 className="summary__name">{c.name}</h3>
            {host && <p className="summary__host">{host}</p>}
          </div>
        </div>
        {c.description && <p className="summary__desc">{c.description}</p>}
        <dl className="summary__grid">
          <div>
            <dt>Website</dt>
            <dd>
              {safeUrl(c.website) ? (
                <ExtLink href={c.website}>{hostOf(c.website)}</ExtLink>
              ) : (
                <span className="muted">Not found</span>
              )}
            </dd>
          </div>
          <div>
            <dt>Developer docs</dt>
            <dd>
              {safeUrl(c.developer_portal) ? (
                <ExtLink href={c.developer_portal}>
                  {shortUrl(c.developer_portal)}
                </ExtLink>
              ) : (
                <span className="muted">Not found</span>
              )}
            </dd>
          </div>
          <div className="summary__wide">
            <dt>Your guide will cover</dt>
            <dd className="summary__tags">
              {COVERS.map((t) => (
                <span key={t} className="tag">
                  <I.Check />
                  {t}
                </span>
              ))}
            </dd>
          </div>
        </dl>
        {other ? (
          <div className="party-note" role="note">
            <I.Info />
            <div className="party-note__body">
              <p className="party-note__title">
                {c.name} is {other.kind}, not a provider
              </p>
              <p className="party-note__what">
                {other.what} Hackier's guides are written for providers.
              </p>
              <p className="party-note__what">
                {docs && (
                  <>
                    Its own docs: <ExtLink href={docs}>{shortUrl(docs)}</ExtLink>.{" "}
                  </>
                )}
                You can still try: the guide will cover setting up OAuth through {c.name}.
              </p>
            </div>
          </div>
        ) : (
          <ScopeNote className="summary__scope" />
        )}
        {hasOthers && (
          <button
            className="back-link summary__other"
            type="button"
            onClick={onOthers}
          >
            Not the right {c.name}? See other matches
          </button>
        )}
      </article>

      <form className="field-form" onSubmit={submit}>
        <div className="field">
          <label className="field__label" htmlFor="notes">
            Any particular issues or use cases?{" "}
            <span className="field__opt">Optional</span>
          </label>
          <textarea
            ref={box}
            id="notes"
            className="field__input"
            rows={3}
            maxLength={1000}
            aria-describedby="notes-help"
            placeholder={`e.g. Our app keeps getting rejected in review, or how do we get listed in the ${c.name} marketplace?`}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
          <span className="field__count" aria-hidden="true">
            {notes.length}/1000
          </span>
        </div>
        <div className="field-form__actions">
          <button className="btn" type="button" onClick={onAnother}>
            Research another product
          </button>
          <button className="btn btn--go" type="submit">
            {other ? "Try anyway" : "Create guide"} <span aria-hidden="true">→</span>
          </button>
        </div>
      </form>
    </div>
  );
}

// ------------------------------------------------------------ research progress

export interface ResearchStats {
  pages: number;
  pagesSub: string;
  count: string | null;
  hosts: string[];
  collected: boolean;
}

/** Everything the research panel shows is derived from the progress events. */
export function researchStats(events: ProgressEvent[]): ResearchStats {
  let pages = 0;
  let pagesSub = "official docs first";
  let count: string | null = null;
  let collected = false;
  const hosts: string[] = [];
  for (const p of events) {
    const m =
      p.status === "done" &&
      /^(\d+) pages?(?: found)? · (.+)$/.exec(p.detail || "");
    if (m) {
      pages += Number(m[1]);
      pagesSub = "so far";
      count = `${pages} pages`;
      for (const h of m[2].split(/,\s*/)) {
        const host = h.trim().replace(/^www\./, "");
        if (host && !hosts.includes(host)) hosts.push(host);
      }
    }
    const c =
      p.id === "collect" && /(\d+) pages? \((\d+) official\)/.exec(p.label);
    if (c) {
      pages = Number(c[1]);
      pagesSub = `${c[2]} from official docs`;
      count = `${c[1]} pages · ${c[2]} official`;
      collected = true;
    }
  }
  return { pages, pagesSub, count, hosts, collected };
}

/** The current time, refreshed every second while `on`. */
function useNow(on: boolean): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!on) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [on]);
  return now;
}

const STATUS_TEXT = { running: "in progress", done: "done", error: "failed" };

function ProgressRow({ p }: { p: ProgressEvent }) {
  const count = /^(\d+ pages?)(?: found)? · /.exec(p.detail || "");
  const icon =
    p.status === "running" ? (
      /^ratelimit/.test(p.id) ? (
        <I.Clock />
      ) : (
        <span className="spinner spinner--sm" aria-hidden="true" />
      )
    ) : p.status === "error" ? (
      <span className="err">
        <I.X />
      </span>
    ) : (
      <span className="ok">
        <I.Check />
      </span>
    );
  return (
    <li className="qchip" data-status={p.status}>
      <span className="qchip__icon">{icon}</span>
      <span className="qchip__label">
        {p.label}
        {p.status === "running" ? "…" : ""}
        <span className="visually-hidden">
          , {STATUS_TEXT[p.status]}
          {count ? `, ${p.detail}` : ""}
        </span>
        {p.detail && !count && (
          <span className="qchip__detail">{p.detail}</span>
        )}
      </span>
      {count && (
        <span className="qchip__count" aria-hidden="true">
          {count[1]}
        </span>
      )}
    </li>
  );
}

interface ResearchingProps {
  product: Product;
  events: ProgressEvent[];
  error: string | null;
  /** Set when the check before research found no OAuth: research stops and says so. */
  noOAuth?: OAuthCheck | null;
  /** The guide while the model is still writing it (incomplete JSON, parsed). */
  draft?: RawGuide | null;
  onCancel: () => void;
  onRetry: () => void;
  onAnyway?: () => void;
}

// ------------------------------------------------------------ draft guide (streams in while it is written)

const LEVELS = ["Trivial", "Easy", "Moderate", "Hard", "Very hard"];
const txt = (v: unknown): string =>
  typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "";
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const objs = (v: unknown): Record<string, any>[] =>
  Array.isArray(v) ? v.filter((x) => x && typeof x === "object") : [];
const known = (v: string) => v && v.toLowerCase() !== "contact provider";

/** The guide as far as the model has written it. Shows only what has arrived; nothing is filled in. */
function DraftGuide({ draft, writing }: { draft: RawGuide; writing: boolean }) {
  const s =
    draft.summary && typeof draft.summary === "object" ? draft.summary : {};
  const o = draft.oauth && typeof draft.oauth === "object" ? draft.oauth : {};
  const level = Number.isInteger(s.difficulty)
    ? LEVELS[Math.max(0, Math.min(4, s.difficulty))]
    : "";
  const facts = (
    [
      ["Difficulty", level],
      ["Setup", txt(s.setup_time)],
      ["Approval wait", txt(s.approval_wait)],
      ["Cost", txt(s.cost)],
      ["Works before approval", txt(s.works_before_approval)],
      ["App type", txt(o.app_type_name)],
    ] as [string, string][]
  ).filter(([, v]) => known(v));
  const keyFacts = (Array.isArray(s.key_facts) ? s.key_facts : [])
    .map(txt)
    .filter(Boolean);
  const phases = objs(draft.process)
    .map((p) => txt(p.title))
    .filter(Boolean);
  const steps = objs(draft.steps).filter((x) => txt(x.title));
  if (!facts.length && !keyFacts.length && !phases.length && !steps.length)
    return null;

  return (
    <section className="sec draft" aria-labelledby="draft-label">
      <h3 className="sec__label" id="draft-label">
        Your guide so far <span className="draft__badge">Draft</span>
      </h3>
      {facts.length > 0 && (
        <dl className="summary__grid draft__facts">
          {facts.map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd className="wrap">{v}</dd>
            </div>
          ))}
        </dl>
      )}
      {keyFacts.length > 0 && (
        <div className="summary__tags draft__tags">
          {keyFacts.map((f: string) => (
            <span key={f} className="tag">
              <I.Check />
              {f}
            </span>
          ))}
        </div>
      )}
      {phases.length > 0 && (
        <>
          <h4 className="draft__sub">Process</h4>
          <ol className="draft__phases">
            {phases.map((t, i) => (
              <li key={i}>{t}</li>
            ))}
          </ol>
        </>
      )}
      {steps.length > 0 && (
        <>
          <h4 className="draft__sub">Steps</h4>
          <ol className="draft__steps">
            {steps.map((x, i) => (
              <li
                key={i}
                className={
                  writing && i === steps.length - 1 ? "is-writing" : undefined
                }
              >
                <p className="draft__title">{txt(x.title)}</p>
                {txt(x.detail) && (
                  <p className="draft__detail">{txt(x.detail)}</p>
                )}
              </li>
            ))}
          </ol>
        </>
      )}
      <p className="draft__note">
        {writing
          ? "Still writing. Quotes, scopes and endpoints are checked against the docs before your guide opens."
          : "Checking quotes, scopes and endpoints against the docs…"}
      </p>
    </section>
  );
}

/** What the OAuth check found, shown in place of research when the answer is No. */
function NoOAuth({ product, check }: { product: Product; check: OAuthCheck }) {
  return (
    <div className="sec" role="status">
      <div className="notice">
        <strong>
          {product.name} does not offer OAuth to third-party apps.
        </strong>
        {check.reason ? ` ${check.reason}` : ""}
      </div>
      <dl className="summary__grid">
        <div>
          <dt>OAuth</dt>
          <dd>Not offered</dd>
        </div>
        <div>
          <dt>Offers instead</dt>
          <dd>
            {check.methods.length ? (
              check.methods.join(", ")
            ) : (
              <span className="muted">Not stated</span>
            )}
          </dd>
        </div>
        {check.evidence && (
          <div className="summary__wide">
            <dt>The docs say</dt>
            <dd className="wrap">“{check.evidence}”</dd>
          </div>
        )}
        {safeUrl(check.source) && (
          <div className="summary__wide">
            <dt>Source</dt>
            <dd>
              <ExtLink href={check.source}>{shortUrl(check.source)}</ExtLink>
            </dd>
          </div>
        )}
      </dl>
    </div>
  );
}

/** Progress of a research run, shared by the progress screen and the bar over the live guide. */
export function useResearchProgress(events: ProgressEvent[], stopped: boolean) {
  const written = events.some((e) => e.id === "write" && e.status === "done");
  const active = !stopped && !written;

  // When each step was first seen: the time estimate uses how long the current one has run.
  const seen = useRef(new Map<string, number>());
  for (const e of events) {
    if (!seen.current.has(e.id)) seen.current.set(e.id, Date.now());
    if (
      e.id === "write" &&
      /^Drafting/.test(e.detail || "") &&
      !seen.current.has("write:draft")
    )
      seen.current.set("write:draft", Date.now());
  }
  const now = useNow(active);
  const est = estimate(events, seen.current, now);
  // The bar only moves forward, even when a rate-limit pause adds time.
  const shown = useRef(0);
  shown.current = written ? 1 : Math.max(shown.current, est.fraction);
  const pct = Math.round(shown.current * 100);

  // The step on top: the newest one still running (support lookups run beside writing, so they yield).
  const running = events.filter((e) => e.status === "running");
  const waits = running.filter((e) => /^ratelimit/.test(e.id));
  const work = running.filter((e) => !/^ratelimit/.test(e.id));
  const current =
    [...work].reverse().find((e) => e.id !== "q-support") ??
    work.at(-1) ??
    events.at(-1);
  const doneCount = events.filter(
    (e) => e.status === "done" && !/^ratelimit/.test(e.id),
  ).length;

  // A rate-limit pause counts down from the seconds it announced.
  const live = (p: ProgressEvent): ProgressEvent => {
    const m =
      /^ratelimit/.test(p.id) &&
      p.status === "running" &&
      /Waiting (\d+)s/.exec(p.label);
    if (!m) return p;
    const left = Math.ceil(
      Number(m[1]) - (now - (seen.current.get(p.id) ?? now)) / 1000,
    );
    return {
      ...p,
      label:
        left > 0 ? p.label.replace(m[0], `Waiting ${left}s`) : "Retrying now",
    };
  };
  return { written, est, pct, waits, current, doneCount, live };
}

/** Sits on top of the guide while it is being written: what is happening, how far, and a way to stop. */
export function WritingBar({
  events,
  onCancel,
}: {
  events: ProgressEvent[];
  onCancel: () => void;
}) {
  const { written, est, pct, waits, current, live } = useResearchProgress(
    events,
    false,
  );
  const top = waits[0] ? live(waits[0]) : current;
  return (
    <div className="writing-bar" role="status" aria-live="polite">
      <span className="spinner spinner--sm" aria-hidden="true" />
      <div className="writing-bar__text">
        <strong>
          {written
            ? "Checking quotes, scopes and endpoints…"
            : "Writing your guide…"}
        </strong>
        <span>
          {top?.label}
          {top?.detail ? ` · ${top.detail}` : ""}
        </span>
      </div>
      <div className="writing-bar__eta">
        <span>
          {pct}% · {written ? "almost done" : remainingText(est.remaining)}
        </span>
        <span className="writing-bar__track" aria-hidden="true">
          <span style={{ width: `${pct}%` }} />
        </span>
      </div>
      <button
        className="btn btn--sm btn--ghost"
        type="button"
        onClick={onCancel}
      >
        Stop
      </button>
    </div>
  );
}

export function Researching({
  product,
  events,
  error,
  noOAuth,
  draft,
  onCancel,
  onRetry,
  onAnyway,
}: ResearchingProps) {
  const st = researchStats(events);
  const ghosts = error || st.collected ? 0 : Math.max(0, 4 - st.hosts.length);
  // The field thickens as research steps finish (about 9 in a typical run).
  const finished = events.filter((e) => e.status === "done").length;
  const { written, est, pct, waits, current, doneCount, live } =
    useResearchProgress(events, Boolean(error || noOAuth));

  return (
    <div className="pcard">
      <AsciiField
        level={Math.min(1, 0.15 + finished / 9)}
        state={error ? "error" : written || noOAuth ? "done" : "busy"}
      />
      <ProductHead p={product} pill="Confirmed" />
      {draft && !noOAuth && (
        <DraftGuide draft={draft} writing={!written && !error} />
      )}
      <div className="sec">
        <h3 className="sec__label" id="reading-label">
          What Hackier is doing
        </h3>
        <ol
          className="qlist qlist--now"
          aria-labelledby="reading-label"
          aria-live="polite"
          aria-relevant="additions text"
        >
          {current && <ProgressRow key={current.id} p={current} />}
          {waits.map((p) => (
            <ProgressRow key={p.id} p={live(p)} />
          ))}
          {error && (
            <li className="qchip" data-status="error">
              <span className="qchip__icon err">
                <I.X />
              </span>
              <span className="qchip__label">{error}</span>
            </li>
          )}
        </ol>
        {!error && !noOAuth && (
          <div className="eta">
            <div
              className="eta__bar"
              role="progressbar"
              aria-label="Research progress"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={pct}
              aria-valuetext={`${pct}%, ${remainingText(written ? null : est.remaining)}`}
            >
              <span style={{ width: `${pct}%` }} />
            </div>
            <p className="eta__text" aria-hidden="true">
              <span>{pct}%</span>
              <span>
                {written ? "Opening your guide" : remainingText(est.remaining)}
              </span>
            </p>
          </div>
        )}
        {events.length > 1 && (
          <details className="steplog">
            <summary>
              Manual Steps <span className="steplog__count">{doneCount} done</span>
            </summary>
            <ol className="qlist">
              {events.map((p) => (
                <ProgressRow key={p.id} p={live(p)} />
              ))}
            </ol>
          </details>
        )}
      </div>
      {noOAuth && <NoOAuth product={product} check={noOAuth} />}
      <div className="sec" hidden={Boolean(noOAuth)}>
        <h3 className="sec__label">
          Sources{" "}
          {st.count && (
            <span className="count-pill">
              <I.Check />
              {st.count}
            </span>
          )}
        </h3>
        <div className="tiles">
          {st.hosts.map((host) => {
            const official = isOfficial(host, product);
            return (
              <div
                key={host}
                className={`tile${official ? "" : " tile--community"}`}
              >
                <TileIcon host={host} />
                <span className="tile__host" title={host}>
                  {host}
                </span>
                <span className="tile__kind">
                  {official ? "Official" : "Community"}
                </span>
              </div>
            );
          })}
          {Array.from({ length: ghosts }, (_, i) => (
            <div
              key={`g${i}`}
              className="tile tile--ghost"
              aria-hidden="true"
            />
          ))}
        </div>
      </div>
      <div className="pcard__actions">
        {noOAuth ? (
          <>
            <button className="btn btn--sm" type="button" onClick={onCancel}>
              Back
            </button>
            {onAnyway && (
              <button
                className="btn btn--ink btn--sm"
                type="button"
                onClick={onAnyway}
              >
                Research anyway
              </button>
            )}
          </>
        ) : error ? (
          <>
            <button
              className="btn btn--ink btn--sm"
              type="button"
              onClick={onRetry}
            >
              Try again
            </button>
            <button className="btn btn--sm" type="button" onClick={onCancel}>
              Back
            </button>
          </>
        ) : (
          <button className="btn btn--sm" type="button" onClick={onCancel}>
            Cancel
          </button>
        )}
      </div>
    </div>
  );
}
