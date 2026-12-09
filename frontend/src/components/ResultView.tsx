import { useEffect, useRef, useState, type ReactNode } from "react";
import "../lib/walkthroughs.js";
import { downloadMarkdown, localhostText, reviewRequired, reviewTime, str } from "../lib/guide";
import type { EndpointCheck, GlossaryItem, Guide } from "../lib/types";
import { hostOf, safeUrl, shortUrl } from "../lib/url";
import { AgentPromptBox, LocalhostNote, Recording } from "./AgentPrompt";
import { CodeTabs } from "./CodeTabs";
import { ScopeNote } from "./ScopeNote";
import { SetupDiagram } from "./SetupDiagram";
import { askChat, GuideChat } from "./GuideChat";
import { ExtLink, Logo, useCopy, useToast } from "./common";
import * as I from "./Icons";

const LEVELS = ["Trivial", "Easy", "Moderate", "Hard", "Very hard"];

interface Props {
  guide: Guide;
  isSample: boolean;
  savedAt: string | null;
  cached: boolean;
  onShare: () => void;
  onHome: () => void;
  onRefresh: (() => void) | null;
  /** While the guide is still being written: shown on top, and unfinished sections stay hidden. */
  writingBar?: ReactNode;
  /** The saved guide's id (the chat keeps its history per guide); null for samples and share links. */
  guideId?: string | null;
  /** The backend is live, so the chat can answer. */
  live?: boolean;
}

export function ResultView({
  guide: g,
  isSample,
  savedAt,
  cached,
  onShare,
  onHome,
  onRefresh,
  writingBar,
  guideId = null,
  live = false,
}: Props) {
  const toast = useToast();
  const p = g.product;
  const writing = Boolean(writingBar);
  const title = useRef<HTMLHeadingElement>(null);
  // Focus the title when a guide opens, not on every live update while it is written.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!writing) title.current?.focus({ preventScroll: true });
  }, [p.name]);
  const n = g.steps.length;
  const [done, toggleDone] = useProgress(g);
  // Closed bars would print empty: open them all for printing.
  useEffect(() => {
    const open = () =>
      document
        .querySelectorAll<HTMLDetailsElement>(".rv details")
        .forEach((d) => (d.open = true));
    window.addEventListener("beforeprint", open);
    return () => window.removeEventListener("beforeprint", open);
  }, []);

  return (
    <section
      className={`view rv${writing ? " rv--writing" : ""}`}
      aria-labelledby="result-title"
      aria-busy={writing}
    >
      {writingBar}
      <button className="back-link" type="button" onClick={onHome}>
        <I.Back />
        Back
      </button>
      {isSample && (
        <div className="sample-banner" role="note">
          <I.Alert />
          <span>
            <strong>Sample guide.</strong> Hand-written demo data for Notion,
            not a live research run. Verify every item against the linked
            sources.
          </span>
        </div>
      )}
      {cached && savedAt && (
        <div className="sample-banner saved-banner" role="note">
          <I.Info />
          <span>
            <strong>Saved</strong>{" "}
            {new Date(savedAt).toLocaleDateString(undefined, {
              dateStyle: "medium",
            })}
          </span>
          {onRefresh && (
            <button className="btn btn--sm" type="button" onClick={onRefresh}>
              <I.Refresh /> Research again
            </button>
          )}
        </div>
      )}

      <div className="rv-layout">
        {/* ---------- left: the company, the guide at a glance, and progress ---------- */}
        <aside className="rv-side rv-side--info">
          <div className="rv-co">
            <Logo product={p} />
            <div className="rv-co__id">
              <p className="rv-co__name">{p.name}</p>
              {(safeUrl(p.website) || safeUrl(p.developer_portal)) && (
                <p className="rv-co__links">
                  {safeUrl(p.website) && (
                    <a
                      className="rv-co__host"
                      href={safeUrl(p.website)!}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      {hostOf(p.website)}
                    </a>
                  )}
                  {safeUrl(p.developer_portal) && (
                    <a
                      className="rv-co__host"
                      href={safeUrl(p.developer_portal)!}
                      target="_blank"
                      rel="noopener noreferrer"
                      title={p.developer_portal}
                    >
                      Docs <I.Ext />
                    </a>
                  )}
                </p>
              )}
            </div>
          </div>
          <header className="rv-sum">
            <h1
              id="result-title"
              className="visually-hidden"
              ref={title}
              tabIndex={-1}
            >
              {n
                ? `${n} steps to a ${p.name} OAuth app`
                : `${p.name} OAuth app guide`}
            </h1>
            <FactList g={g} />
            <SideNote g={g} />
            <BlockersNote g={g} />
            <StuckNote g={g} />
            <SupportContacts g={g} />
            <ScopeNote party={p.party ?? "provider"} />
            <div
              className="rv-actions"
              role="group"
              aria-label="Share and export"
              hidden={writing}
            >
              {safeUrl(p.developer_portal) && (
                <a
                  className="btn btn--ghost btn--sm"
                  href={safeUrl(p.developer_portal)!}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <I.Ext /> Developer portal
                </a>
              )}
              <button
                className="btn btn--ghost btn--sm"
                type="button"
                onClick={onShare}
              >
                <I.Link /> Share
              </button>
              <button
                className="btn btn--ghost btn--sm"
                type="button"
                onClick={() => {
                  downloadMarkdown(g, isSample);
                  toast("Markdown downloaded");
                }}
              >
                <I.Download /> Markdown
              </button>
              <button
                className="btn btn--ghost btn--sm"
                type="button"
                onClick={() => window.print()}
              >
                <I.Print /> PDF
              </button>
            </div>
          </header>
        </aside>

        <div className="rv-main">
          {/* Both fill in while the guide streams. The diagram waits for the guide's own setup_flow (written before the
              steps) rather than flashing the fallback one, unless the steps have started and no flow came. */}
          {(!writing || !g.setup_flow.derived || n > 0) && <SetupDiagram g={g} />}
          <AgentPromptBox g={g} writing={writing} />

          {/* ---------- steps ---------- */}
          {n || !writing ? null : <SkeletonSteps />}
          {n ? (
            <div id="sec-steps" className="ck-groups rv-anchor">
              {stepGroups(g).map((grp, k) => (
                <StepGroup
                  key={`${grp.kind}-${grp.indexes[0]}`}
                  g={g}
                  group={grp}
                  done={done}
                  onToggle={toggleDone}
                  recording={k === 0 && grp.kind !== "code"}
                />
              ))}
            </div>
          ) : writing ? null : (
            <p className="muted rv-empty">
              No steps were returned. Check the developer portal or contact the
              provider.
            </p>
          )}
          {writing && n > 0 && <SkeletonSteps count={1} />}

          {/* ---------- everything else: only once the guide is finished and checked ---------- */}
          {writing ? (
            <p className="rv-writing-note">
              OAuth details, scopes, review rules and sources appear here once
              every quote and endpoint has been checked against the docs.
            </p>
          ) : (
            <>
              <header className="rv-hero rv-hero--sm">
                <span className="rv-pill">The details</span>
                <h2 className="rv-h2">Everything else you'll need.</h2>
              </header>
              <div className="rv-bars">
                {g.conflicts.length > 0 && <ConflictsCard g={g} />}
                <ReviewCard g={g} />
                <GlossaryCard g={g} />
                {g.community_tips.length > 0 && <CommunityCard g={g} />}
                {g.sources.length > 0 && <SourcesCard g={g} />}
              </div>

              <div className="rv-foot">
                <button className="btn" type="button" onClick={onHome}>
                  Research another product
                </button>
              </div>
            </>
          )}
        </div>
      </div>
      {!writing && (
        <GuideChat g={g} guideId={guideId} doneSteps={done} live={live} />
      )}
    </section>
  );
}

// ------------------------------------------------------------ shared pieces

/** Placeholder step cards while steps are still being written. */
function SkeletonSteps({ count = 2 }: { count?: number }) {
  return (
    <div className="rv-skeletons" aria-hidden="true">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="rv-skeleton">
          <span />
          <span />
          <span />
        </div>
      ))}
    </div>
  );
}

/** Checked steps, saved per guide in localStorage. Stored by step title so a refreshed guide keeps what still matches. */
function useProgress(g: Guide): [Set<number>, (n: number) => void] {
  const key = `hackier:done:${g.product.name.toLowerCase()}`;
  const read = () => {
    try {
      const titles = new Set<string>(
        JSON.parse(localStorage.getItem(key) || "[]"),
      );
      return new Set(
        g.steps.filter((s) => titles.has(s.title)).map((s) => s.n),
      );
    } catch {
      return new Set<number>();
    }
  };
  const [done, setDone] = useState(read);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => setDone(read()), [g]);
  const toggle = (n: number) =>
    setDone((cur) => {
      const next = new Set(cur);
      if (next.has(n)) next.delete(n);
      else next.add(n);
      try {
        localStorage.setItem(
          key,
          JSON.stringify(
            g.steps.filter((s) => next.has(s.n)).map((s) => s.title),
          ),
        );
      } catch {
        /* storage full or blocked: progress just isn't kept */
      }
      return next;
    });
  return [done, toggle];
}

// ------------------------------------------------------------ step groups

type GroupKind = "web" | "code" | "review";
interface StepGroupData {
  kind: GroupKind;
  /** Positions in g.steps, in order. */
  indexes: number[];
}

/**
 * The steps cut into runs by where they happen: the provider's website (console, with any review steps
 * next to it), the code, or review on its own (e.g. submitting after the code is built). Runs keep the
 * guide's order, so step numbers stay continuous across groups.
 */
function stepGroups(g: Guide): StepGroupData[] {
  const out: StepGroupData[] = [];
  g.steps.forEach((st, i) => {
    const side = st.where === "code" ? "code" : "web";
    const last = out[out.length - 1];
    const lastSide = last && (last.kind === "code" ? "code" : "web");
    if (last && lastSide === side) last.indexes.push(i);
    else out.push({ kind: side === "code" ? "code" : "web", indexes: [i] });
  });
  // A provider-side run with no console step is review only.
  for (const grp of out)
    if (
      grp.kind === "web" &&
      grp.indexes.every((i) => g.steps[i].where === "review")
    )
      grp.kind = "review";
  return out;
}

function StepGroup({
  g,
  group,
  done,
  onToggle,
  recording,
}: {
  g: Guide;
  group: StepGroupData;
  done: Set<number>;
  onToggle: (n: number) => void;
  recording: boolean;
}) {
  const steps = group.indexes.map((i) => g.steps[i]);
  const finished = steps.filter((s) => done.has(s.n)).length;
  const allDone = finished === steps.length;
  // Open by default; folds itself once every step in it is ticked. The person can open or fold it any time.
  const [open, setOpen] = useState(!allDone);
  const wasDone = useRef(allDone);
  useEffect(() => {
    if (allDone && !wasDone.current) setOpen(false);
    wasDone.current = allDone;
  }, [allDone]);

  // Provider-side steps after the code are testing and launch, not setup.
  const afterCode = g.steps
    .slice(0, group.indexes[0])
    .some((s) => s.where === "code");
  const title =
    group.kind === "code"
      ? "In your code"
      : group.kind === "review"
        ? `Review on ${g.product.name}'s side`
        : afterCode
          ? `Test & launch on ${g.product.name}'s website`
          : `Set up on ${g.product.name}'s website`;
  const agent =
    group.kind === "code"
      ? { href: "#agent-code", label: "Agent step 2" }
      : group.kind === "web"
        ? { href: "#agent-web", label: "Agent step 1" }
        : null;
  return (
    <details
      className={`ck-group${allDone ? " is-done" : ""}`}
      open={open}
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary className="ck-group__head">
        <span className="ck-group__title">{title}</span>
        <span className="ck-group__meta">
          {steps.length} step{steps.length === 1 ? "" : "s"} · {finished} of{" "}
          {steps.length} done
        </span>
        {agent && (
          <a
            className="ck-group__agent"
            href={agent.href}
            onClick={(e) => e.stopPropagation()}
          >
            or use {agent.label} ↑
          </a>
        )}
      </summary>
      {recording && <Recording g={g} />}
      <ol className="ck-list" aria-label={title}>
        {group.indexes.map((i) => (
          <StepCard
            key={g.steps[i].n}
            g={g}
            index={i}
            checked={done.has(g.steps[i].n)}
            onToggle={() => onToggle(g.steps[i].n)}
          />
        ))}
      </ol>
    </details>
  );
}

// ------------------------------------------------------------ step checklist item

/** One step as a plain checklist line: tick box, title, a short instruction, fields to fill as bullets. */
/** A form field for the app's own name, e.g. "Connection name", "App name", "Integration name". */
const APP_NAME_FIELD =
  /^(name|(app|application|connection|integration|client|project|oauth app)\s*name)$/i;

/** A form field for the redirect URI, e.g. "Redirect URIs", "OAuth callback URL". */
const REDIRECT_FIELD = /redirect|callback/i;

/** The step where the redirect URI is entered: the localhost note goes there. First console step as a fallback. */
function redirectStepN(g: Guide): number | null {
  const cons = g.steps.filter((s) => s.where === "console");
  const hit =
    cons.find((s) => s.fields.some((f) => REDIRECT_FIELD.test(f.name))) ??
    cons.find((s) => REDIRECT_FIELD.test(`${s.title} ${s.detail}`)) ??
    cons[0];
  return hit?.n ?? null;
}

const WHERE_LABEL = {
  console: "Platform",
  review: "Review",
  code: "Code",
} as const;

function StepCard({
  g,
  index,
  checked,
  onToggle,
}: {
  g: Guide;
  index: number;
  checked: boolean;
  onToggle: () => void;
}) {
  const st = g.steps[index];
  const actions = sentences(st.detail);
  const used = new Set<string>(); // glossary tooltips: first mention per step only
  return (
    <li
      id={`step-${st.n}`}
      className={`ck-item rv-anchor${checked ? " is-done" : ""}`}
    >
      <span className="ck-n" aria-hidden="true">
        {st.n}
      </span>
      <input
        id={`ck-${st.n}`}
        type="checkbox"
        className="ck-box"
        checked={checked}
        onChange={onToggle}
        aria-label={`Mark step ${st.n} done`}
      />
      <div className="ck-body">
        <label htmlFor={`ck-${st.n}`} className="ck-title">
          <span className="ck-tag" data-where={st.where}>
            {WHERE_LABEL[st.where]}
          </span>
          {st.title}
        </label>
        {!checked && (
          <>
            {actions.length > 0 && (
              <ul className="ck-text">
                {actions.map((a, k) => (
                  <li key={k}>
                    <WithTerms text={a} glossary={g.glossary} used={used} />
                  </li>
                ))}
              </ul>
            )}
            {st.fields.length > 0 && (
              <details className="ck-fold">
                <summary>
                  {st.fields.length} field{st.fields.length === 1 ? "" : "s"}{" "}
                  explained
                  {st.fields.some((f) => f.changeable_later === "no") && (
                    <span className="ck-perm"> · some can't change later</span>
                  )}
                </summary>
                <ul className="ck-fields">
                  {st.fields.map((f) => (
                    <li key={f.name}>
                      <b>{f.name}</b>
                      {f.meaning && ` — ${f.meaning}`}
                      {f.example && (
                        <>
                          {" "}
                          (e.g. <code>{f.example}</code>)
                        </>
                      )}
                      {f.changeable_later === "no" && (
                        <span className="ck-perm"> · can't change later</span>
                      )}
                      {REDIRECT_FIELD.test(f.name) && (
                        <span
                          className={
                            g.oauth.localhost_redirect === "no"
                              ? "ck-perm"
                              : "ck-hint"
                          }
                        >
                          {" "}
                          · localhost: {localhostText(g).short.toLowerCase()}
                        </span>
                      )}
                      {APP_NAME_FIELD.test(f.name.trim()) && (
                        <span className="ck-hint">
                          {" "}
                          · use your app name (same as{" "}
                          <a href="#agent-web">Agent step 1</a>)
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              </details>
            )}
            {redirectStepN(g) === st.n && <LocalhostNote g={g} />}
            {st.snippets.length > 0 && <CodeTabs snippets={st.snippets} />}
            {st.gotchas.length > 0 && (
              <ul className="ck-note" aria-label="Notes">
                {st.gotchas.map((x, k) => (
                  <li key={k}>
                    <I.Alert />
                    <span>
                      <WithTerms text={x} glossary={g.glossary} used={used} />
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <div className="ck-foot">
              <button
                type="button"
                className="ck-ask"
                onClick={() =>
                  askChat({ step: st.n, text: `I'm stuck on step ${st.n}: ` })
                }
              >
                Stuck here? Ask
              </button>
            </div>
          </>
        )}
      </div>
    </li>
  );
}

// ------------------------------------------------------------ building blocks

/** "Yes — a public connection can…" → "Yes". The first clause of a model-written sentence, kept short. */
function short(v: string, max = 32): string {
  const t = (v || "").trim();
  if (!t) return "";
  const yn = /^(yes|no)\b/i.exec(t);
  if (yn) return yn[1][0].toUpperCase() + yn[1].slice(1).toLowerCase();
  const first = t
    .split(/\s+[—–-]\s+|[;(]|\.\s/)[0]
    .trim()
    .replace(/[.,:]$/, "");
  return first.length > max ? `${first.slice(0, max - 1).trimEnd()}…` : first;
}

/** Listed first in the sidebar; the other facts follow. */
const TOP_FACTS = [
  "Difficulty",
  "Steps",
  "Review time",
  "Works before approval",
  "Localhost redirect",
];

function FactList({ g }: { g: Guide }) {
  const all = facts(g);
  const top = all.filter(([k]) => TOP_FACTS.includes(k));
  const more = all.filter(([k]) => !TOP_FACTS.includes(k));
  const item = ([k, v, full]: [string, string, string]) => (
    <div key={k}>
      <dt>{k}</dt>
      <dd title={full && full !== v ? full : undefined}>
        {k === "Difficulty" && (
          <span
            className="rv-level"
            data-level={g.summary.difficulty}
            aria-hidden="true"
          />
        )}
        {v}
      </dd>
    </div>
  );
  return <dl className="rv-facts">{[...top, ...more].map(item)}</dl>;
}

/** The guide at a glance as label/value facts: [label, short value, full text]. Empty values are left out. */
function facts(g: Guide): [string, string, string][] {
  const s = g.summary;
  const m = g.marketplace;
  const review = reviewRequired(m.review_required);
  const rows: [string, string, string][] = [
    ["Difficulty", LEVELS[s.difficulty] ?? "", s.difficulty_reason],
    ["Steps", String(g.steps.length), ""],
    ["Setup time", short(s.setup_time), s.setup_time],
    ["Review required", short(review), review],
    ["Review time", short(reviewTime(g)), reviewTime(g)],
    ["Marketplace", m.exists ? short(m.name || "Yes") : "None", m.name],
    [
      "Works before approval",
      short(s.works_before_approval),
      s.works_before_approval,
    ],
    ["Cost", short(s.cost), s.cost],
    ["Localhost redirect", localhostText(g).short, localhostText(g).long],
  ];
  return rows.filter(([, v]) => v && !/^contact provider$/i.test(v));
}

/** A full-width bar that opens to show its content. Closed by default; the nav opens it when you jump to it. */
function Card({
  id,
  icon,
  title,
  children,
}: {
  id?: string;
  icon: ReactNode;
  title: string;
  children: ReactNode;
}) {
  return (
    <details id={id} className="rv-card rv-card--wide rv-collapse rv-anchor">
      <summary className="rv-card__head">
        <span className="rv-num rv-num--icon" aria-hidden="true">
          {icon}
        </span>
        <h3 className="rv-card__title">{title}</h3>
        <span className="rv-collapse__hint">Show</span>
        <span className="rv-collapse__chev" aria-hidden="true">
          <I.Chevron />
        </span>
      </summary>
      <div className="rv-card__body">{children}</div>
    </details>
  );
}

/** Facts to know before starting: the agent's key_facts, or, for older guides, the difficulty sentence split into phrases. */
function keyFacts(g: Guide): string[] {
  if (g.summary.key_facts.length) return g.summary.key_facts;
  return g.summary.difficulty_reason
    .split(/[;.]\s+|\.$/)
    .map((x) =>
      x
        .trim()
        .replace(/^(the )?main risk is (the |an? )?/i, "Risk: ")
        .replace(/^(the )?only review is (the |an? )?/i, "Only review: ")
        .replace(/^fully /i, "")
        .replace(/\s+flow\b/i, "")
        .replace(/[.,]$/, ""),
    )
    .filter((x) => x.length > 2)
    .map((x) => x[0].toUpperCase() + x.slice(1))
    .slice(0, 4);
}

/** Before you start, in the sidebar: a few short facts, not prose. */
function SideNote({ g }: { g: Guide }) {
  const facts = keyFacts(g);
  if (!facts.length) return null;
  return (
    <div className="rv-note">
      <p className="rv-note__label">Before you start</p>
      <ul className="rv-note__list">
        {facts.slice(0, 3).map((f) => (
          <li key={f}>
            <Lead text={f} />
          </li>
        ))}
      </ul>
    </div>
  );
}

/** "Decide now: any workspace…" → **Decide now:** any workspace…; without a colon, the first 3 words are bold. */
function Lead({ text }: { text: string }) {
  const colon = /^([^:]{2,30}):\s*(.*)$/.exec(text);
  if (colon)
    return (
      <>
        <b>{colon[1]}:</b> {colon[2]}
      </>
    );
  const words = text.split(" ");
  if (words.length <= 4) return <b>{text}</b>;
  return (
    <>
      <b>{words.slice(0, 3).join(" ")}</b> {words.slice(3).join(" ")}
    </>
  );
}

/** Sidebar: what commonly stops people, each with its fix. */
function BlockersNote({ g }: { g: Guide }) {
  if (!g.blockers.length) return null;
  return (
    <details className="rv-note rv-blockers rv-fold">
      <summary className="rv-note__label">
        Common blockers · {g.blockers.length}
      </summary>
      <ul className="rv-blockers__list">
        {g.blockers.map((b) => (
          <li key={b.issue}>
            <I.Alert />
            <div>
              <p className="rv-blockers__issue">{b.issue}</p>
              {b.fix && (
                <p className="rv-blockers__fix">
                  <span>Fix:</span> {b.fix}
                </p>
              )}
            </div>
          </li>
        ))}
      </ul>
    </details>
  );
}

/** Support contacts, in the sidebar: emails from the provider's own pages, then a few public profiles. */
function SupportContacts({ g }: { g: Guide }) {
  const copy = useCopy();
  const { emails, people } = g.support;
  if (!emails.length && !people.length) return null;
  return (
    <details className="rv-note rv-support rv-fold">
      <summary className="rv-note__label">
        Support contacts · {emails.length + people.length}
      </summary>
      {emails.length > 0 && (
        <ul className="rv-support__list" aria-label="Support emails">
          {emails.map((e) => (
            <li key={e.address} className="rv-support__item">
              <button
                className="rv-support__email"
                type="button"
                title="Copy"
                onClick={() => copy(e.address)}
              >
                <span>{e.address}</span>
                <I.Copy />
              </button>
              <span className="rv-support__meta">
                {e.label}
                {e.guessed ? (
                  <>
                    {e.label ? " · " : ""}
                    <span className="rv-support__guess">Guessed</span> common
                    address
                  </>
                ) : (
                  <>
                    {e.label && safeUrl(e.source) ? " · " : ""}
                    {safeUrl(e.source) && (
                      <ExtLink href={e.source}>{hostOf(e.source)}</ExtLink>
                    )}
                  </>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
      {people.length > 0 && (
        <ul className="rv-support__list" aria-label="Support people">
          {people.map((x) => (
            <li key={x.profile_url} className="rv-support__item">
              <ExtLink href={x.profile_url} className="rv-support__person">
                {x.name}
              </ExtLink>
              {x.role && <span className="rv-support__meta">{x.role}</span>}
              {x.location && (
                <span className="rv-support__meta">{x.location}</span>
              )}
              {x.email && (
                <>
                  <button
                    className="rv-support__email"
                    type="button"
                    title="Copy"
                    onClick={() => copy(x.email)}
                  >
                    <span>{x.email}</span>
                    <I.Copy />
                  </button>
                  {x.email_guessed ? (
                    <span className="rv-support__meta">
                      <span className="rv-support__guess">Guessed</span>
                      {x.email_pattern ? ` · ${x.email_pattern} format` : ""}
                      {safeUrl(x.email_source) && (
                        <>
                          {" "}
                          from{" "}
                          <ExtLink href={x.email_source}>
                            {hostOf(x.email_source)}
                          </ExtLink>
                        </>
                      )}
                    </span>
                  ) : (
                    safeUrl(x.email_source) && (
                      <span className="rv-support__meta">
                        Published on{" "}
                        <ExtLink href={x.email_source}>
                          {hostOf(x.email_source)}
                        </ExtLink>
                      </span>
                    )
                  )}
                </>
              )}
            </li>
          ))}
          <li className="rv-support__hint">
            Public LinkedIn profiles, not verified by {g.product.name}.
          </li>
        </ul>
      )}
    </details>
  );
}

/** A compact key/value row. Long or empty values stay readable. */
const Row = ({ k, children }: { k: string; children: ReactNode }) => (
  <div className="rv-row">
    <span className="rv-row__k">{k}</span>
    <span className="rv-row__v">{children}</span>
  </div>
);

const CHECK_TEXT: Record<EndpointCheck, string> = {
  ok: "Answers",
  not_found: "404: check this URL",
  unreachable: "Host unreachable",
  unchecked: "",
};

function UrlRow({
  k,
  value,
  check = "unchecked",
  fromMeta,
}: {
  k: string;
  value: string;
  check?: EndpointCheck;
  fromMeta?: boolean;
}) {
  const copy = useCopy();
  const [v, ...rest] = str(value)
    .replace(/%20/g, " ")
    .trim()
    .split(/\s+(?=\S)/);
  const note = rest.join(" ").replace(/^\((.*)\)$/, "$1");
  if (!safeUrl(v)) return <Row k={k}>{str(value)}</Row>;
  return (
    <Row k={k}>
      <button
        className="rv-code"
        type="button"
        title="Copy"
        onClick={() => copy(v)}
      >
        <code>{shortUrl(v)}</code>
        <I.Copy />
      </button>
      {note && <span className="rv-row__note">{note}</span>}
      {check !== "unchecked" && (
        <span
          className={`rv-check rv-check--${check}`}
          title={
            fromMeta
              ? "Taken from the provider's OAuth metadata (.well-known)"
              : "Checked by calling the URL"
          }
        >
          {CHECK_TEXT[check]}
          {fromMeta && check === "ok" ? " · from provider metadata" : ""}
        </span>
      )}
    </Row>
  );
}

// ------------------------------------------------------------ detail cards

function ReviewCard({ g }: { g: Guide }) {
  const m = g.marketplace;
  return (
    <Card
      id="sec-review"
      icon={<I.Alert />}
      title={m.exists ? `Review · ${m.name}` : "Review"}
    >
      {m.exists ? (
        <>
          <Row k="Required">{reviewRequired(m.review_required)}</Row>
          <Row k="Wait">{m.review_time}</Row>
          <Row k="If unlisted">{m.limits_if_unlisted}</Row>
          {m.requirements.length > 0 && (
            <ul className="rv-list">
              {m.requirements.map((r) => (
                <li key={r}>{r}</li>
              ))}
            </ul>
          )}
        </>
      ) : (
        <p>
          No public marketplace or listing review found.
          {m.limits_if_unlisted !== "contact provider"
            ? ` ${m.limits_if_unlisted}`
            : ""}
        </p>
      )}
      {safeUrl(m.source) && (
        <a
          className="rv-src"
          href={safeUrl(m.source)!}
          target="_blank"
          rel="noopener noreferrer"
        >
          {hostOf(m.source)} <I.Ext />
        </a>
      )}
    </Card>
  );
}

const SENS_TEXT = {
  basic: "Basic",
  sensitive: "Sensitive",
  restricted: "Restricted",
} as const;

/** Terms and scopes, each with a plain meaning. Scope names not found on the provider's pages are left out. */
/** App type, endpoints and token rules: the first part of the Glossary card. */
function OAuthRows({ g }: { g: Guide }) {
  const o = g.oauth;
  return (
    <div className="rv-gloss__oauth">
      <Row k="App type">{o.app_type_name}</Row>
      <UrlRow
        k="Authorize"
        value={o.auth_url}
        check={o.auth_url_check}
        fromMeta={o.endpoints_from_discovery}
      />
      <UrlRow
        k="Token"
        value={o.token_url}
        check={o.token_url_check}
        fromMeta={o.endpoints_from_discovery}
      />
      {o.grant_types.length > 0 && (
        <Row k="Grants">{o.grant_types.join(", ")}</Row>
      )}
      <Row k="PKCE">{o.pkce}</Row>
      <Row k="Redirect URIs">{o.redirect_uri_rules}</Row>
      <Row k="Localhost redirect">{localhostText(g).long}</Row>
      <Row k="Token expiry">{o.token_expiry}</Row>
      <Row k="Refresh tokens">{o.refresh_tokens}</Row>
    </div>
  );
}

function GlossaryCard({ g }: { g: Guide }) {
  const scopes = g.oauth.scopes.filter((x) => x.found_in_docs !== false);
  const dropped = g.oauth.scopes.length - scopes.length;
  return (
    <Card
      id="sec-glossary"
      icon={<span className="rv-glyph">Aa</span>}
      title={`Glossary · ${g.glossary.length + scopes.length}`}
    >
      <p id="sec-oauth" className="rv-gloss__head rv-anchor">
        OAuth details
      </p>
      <OAuthRows g={g} />
      {g.glossary.length > 0 && <p className="rv-gloss__head">Terms</p>}
      {g.glossary.length > 0 && (
        <dl className="rv-gloss">
          {g.glossary.map((x) => (
            <div key={x.term}>
              <dt>
                {x.term}
                {x.provider_specific_name &&
                  x.provider_specific_name.toLowerCase() !==
                    x.term.toLowerCase() && (
                    <span> · {x.provider_specific_name}</span>
                  )}
              </dt>
              <dd>{x.plain_meaning}</dd>
            </div>
          ))}
        </dl>
      )}
      {scopes.length > 0 && (
        <>
          <p id="sec-scopes" className="rv-gloss__head rv-anchor">
            Scopes your app can request
          </p>
          <dl className="rv-gloss">
            {scopes.map((x) => (
              <div key={x.name}>
                <dt>
                  <code>{x.name}</code>
                  <span
                    className={`rv-gloss__sens rv-gloss__sens--${x.sensitivity}`}
                  >
                    {SENS_TEXT[x.sensitivity]}
                  </span>
                  {x.needs_review && (
                    <span className="rv-gloss__sens rv-gloss__sens--review">
                      Needs review
                    </span>
                  )}
                </dt>
                <dd>{x.description || "No description in the docs."}</dd>
              </div>
            ))}
          </dl>
        </>
      )}
      {dropped > 0 && (
        <p className="rv-gloss__note">
          {dropped} scope name{dropped === 1 ? " was" : "s were"} left out: not
          found on {g.product.name}'s pages.
        </p>
      )}
    </Card>
  );
}

/** Sidebar: where to go for help, and a ready-to-send email to the provider. */
function StuckNote({ g }: { g: Guide }) {
  const copy = useCopy();
  const w = g.when_stuck;
  const support = safeUrl(w.support_url);
  const community = safeUrl(w.community_url);
  if (!support && !community && !w.draft_email_to_provider) return null;
  return (
    <div className="rv-note rv-stuck">
      <p className="rv-note__label">When you're stuck</p>
      <dl className="rv-stuck__links">
        {support && (
          <div>
            <dt>Support</dt>
            <dd>
              <ExtLink href={support}>{hostOf(support)}</ExtLink>
            </dd>
          </div>
        )}
        {community && (
          <div>
            <dt>Community</dt>
            <dd>
              <ExtLink href={community}>{hostOf(community)}</ExtLink>
            </dd>
          </div>
        )}
      </dl>
      {w.draft_email_to_provider && (
        <button
          className="btn btn--ghost btn--sm"
          type="button"
          onClick={() => copy(w.draft_email_to_provider, "Email copied")}
        >
          <I.Copy /> Copy draft email to {g.product.name}
        </button>
      )}
    </div>
  );
}

function ConflictsCard({ g }: { g: Guide }) {
  return (
    <Card
      id="sec-conflicts"
      icon={<I.Alert />}
      title={`Conflicting Info from Sources · ${g.conflicts.length}`}
    >
      <dl className="rv-conflicts">
        {g.conflicts.map((c) => (
          <div key={c.topic}>
            <dt>{c.topic}</dt>
            {c.claims.map((x, i) => (
              <dd key={i}>
                <span>{x.value}</span>
                {safeUrl(x.source) && (
                  <a
                    className="rv-src"
                    href={safeUrl(x.source)!}
                    target="_blank"
                    rel="noopener noreferrer"
                    title={x.source}
                  >
                    {hostOf(x.source)} <I.Ext />
                  </a>
                )}
              </dd>
            ))}
            {c.advice && <dd className="rv-conflicts__advice">{c.advice}</dd>}
          </div>
        ))}
      </dl>
    </Card>
  );
}

const KIND_LABEL: Record<Guide["community_tips"][number]["kind"], string> = {
  reddit: "Reddit",
  github: "GitHub",
  stackoverflow: "Stack Overflow",
  youtube: "YouTube",
  blog: "Blog",
  forum: "Forum",
};

/** Practical tips other developers posted: errors and fixes, review experiences, workarounds. */
function CommunityCard({ g }: { g: Guide }) {
  return (
    <Card
      id="sec-community"
      icon={<I.Info />}
      title={`From the community · ${g.community_tips.length}`}
    >
      <p className="rv-gloss__note">
        Not from {g.product.name}'s docs. Check before relying on it.
      </p>
      <ul className="rv-community">
        {g.community_tips.map((t, i) => (
          <li key={i}>
            <span
              className={`rv-community__kind rv-community__kind--${t.kind}`}
            >
              {KIND_LABEL[t.kind]}
            </span>
            <span className="rv-community__tip">{t.tip}</span>
            {safeUrl(t.source) && (
              <a
                className="rv-src"
                href={safeUrl(t.source)!}
                target="_blank"
                rel="noopener noreferrer"
                title={t.source}
              >
                {hostOf(t.source)} <I.Ext />
              </a>
            )}
          </li>
        ))}
      </ul>
    </Card>
  );
}

function SourcesCard({ g }: { g: Guide }) {
  return (
    <Card
      id="sec-sources"
      icon={<I.Ext />}
      title={`Sources · ${g.sources.length}`}
    >
      <ol className="rv-sources">
        {g.sources.map((x) => (
          <li key={x.url}>
            <ExtLink href={x.url}>{x.title}</ExtLink>
            <small>{hostOf(x.url)}</small>
          </li>
        ))}
      </ol>
    </Card>
  );
}

// ------------------------------------------------------------ glossary terms inside step text

/** "Go to X. Click Y." → ["Go to X.", "Click Y."]: one bullet per action. Keeps "e.g." and URLs whole. */
function sentences(text: string): string[] {
  return (text || "")
    .split(/(?<!\b(?:e\.g|i\.e|etc|vs)\.)(?<=[.!?])\s+(?=["“'(A-Z])/)
    .map((x) => x.trim())
    .filter(Boolean);
}

// A link, or a UI label in quotes ("New connection", “OAuth”): both stand out in step text.
const MARK_RE = /(https?:\/\/[^\s<>"'“”]+)|"([^"\n]{1,60})"|“([^”\n]{1,60})”/g;

/** "app.notion.com/developers/connections" → "app.notion.com/…/connections": host and last part only. */
function linkText(url: string): string {
  try {
    const u = new URL(url);
    const parts = u.pathname.split("/").filter(Boolean);
    const host = u.hostname.replace(/^www\./, "");
    if (parts.length <= 1) return host + (parts[0] ? `/${parts[0]}` : "");
    return `${host}/…/${parts[parts.length - 1]}`;
  } catch {
    return shortUrl(url);
  }
}

/** Text with links made clickable, UI labels in quotes in bold, and the first mention of each glossary
 *  term as a tooltip. Pass one `used` set to several calls to show each term's tooltip only once across them. */
function WithTerms({
  text,
  glossary,
  used = new Set<string>(),
}: {
  text: string;
  glossary: GlossaryItem[];
  used?: Set<string>;
}) {
  const out: ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(MARK_RE)) {
    const at = m.index;
    if (m[1]) {
      // Leave sentence punctuation after a URL out of the link: "…/connections." → "…/connections" + "."
      const url = m[1].replace(/[.,;:!?)\]]+$/, "");
      out.push(
        <Terms
          key={`t${last}`}
          text={text.slice(last, at)}
          glossary={glossary}
          used={used}
        />,
      );
      out.push(
        <ExtLink key={`u${at}`} className="ck-link" href={url}>
          {linkText(url)}
        </ExtLink>,
      );
      last = at + url.length;
    } else {
      out.push(
        <Terms
          key={`t${last}`}
          text={text.slice(last, at)}
          glossary={glossary}
          used={used}
        />,
      );
      out.push(
        <b key={`q${at}`} className="ck-ui">
          {m[2] ?? m[3]}
        </b>,
      );
      last = at + m[0].length;
    }
  }
  out.push(
    <Terms
      key={`t${last}`}
      text={text.slice(last)}
      glossary={glossary}
      used={used}
    />,
  );
  return <>{out}</>;
}

function Terms({
  text,
  glossary,
  used,
}: {
  text: string;
  glossary: GlossaryItem[];
  used: Set<string>;
}) {
  if (!glossary.length || !text) return <>{text}</>;
  const terms = [...glossary].sort((a, b) => b.term.length - a.term.length);
  const pattern = new RegExp(
    `\\b(${terms.map((t) => t.term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})\\b`,
    "gi",
  );
  const out: ReactNode[] = [];
  let last = 0;
  // First occurrence of each term becomes a tooltip.
  for (const m of text.matchAll(pattern)) {
    const t = terms.find((x) => x.term.toLowerCase() === m[0].toLowerCase());
    if (!t || used.has(t.term.toLowerCase())) continue;
    used.add(t.term.toLowerCase());
    out.push(text.slice(last, m.index));
    const alias =
      t.provider_specific_name &&
      t.provider_specific_name.toLowerCase() !== t.term.toLowerCase();
    out.push(
      <span
        key={m.index}
        className="term"
        tabIndex={0}
        role="button"
        aria-label={`${m[0]}: ${t.plain_meaning}`}
      >
        {m[0]}
        <span className="term__tip" aria-hidden="true">
          <strong>{t.term}</strong>
          {t.plain_meaning}
          {alias && <em>Here: {t.provider_specific_name}</em>}
        </span>
      </span>,
    );
    last = m.index + m[0].length;
  }
  out.push(text.slice(last));
  return <>{out}</>;
}
