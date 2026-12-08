import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Party } from "../lib/types";
import * as I from "./Icons";

// What Hackier covers: guides for providers. The info button opens, on hover or focus, every kind of
// party involved when a product connects to a user's account elsewhere, and how each one fits.

type Fit = "yes" | "part" | "no";

const PARTIES: {
  type: string;
  does: string;
  examples: string;
  fit: Fit;
  note: string;
}[] = [
  {
    type: "Provider",
    does: "Holds the data, shows consent; you register your OAuth app here",
    examples: "GitHub, Notion, Google, Slack",
    fit: "yes",
    note: "What every guide covers",
  },
  {
    type: "Your app (OAuth client)",
    does: "Asks for access; owns client ID and secret",
    examples: "The app you're registering",
    fit: "yes",
    note: "You, the reader",
  },
  {
    type: "End user",
    does: "Clicks Allow and grants access",
    examples: "Your users",
    fit: "part",
    note: "In the setup flow",
  },
  {
    type: "Tenant admin",
    does: "Approves or installs the app for a whole company",
    examples: "Workspace, Entra, Slack owner",
    fit: "part",
    note: "Feeds difficulty",
  },
  {
    type: "Auth broker",
    does: "Holds credentials and tokens, runs the flow",
    examples: "Composio, Nango, Pipedream, Paragon",
    fit: "no",
    note: "Not a provider",
  },
  {
    type: "Unified API",
    does: "One API per category, common data format",
    examples: "Merge, Unified.to, Apideck, Finch",
    fit: "no",
    note: "Not a provider",
  },
  {
    type: "Identity / sign-in",
    does: "Logs users in to your app",
    examples: "Auth0, Clerk, WorkOS, Supabase Auth",
    fit: "no",
    note: "Not covered",
  },
  {
    type: "Workflow platform",
    does: "Connects apps without code",
    examples: "Zapier, Make, n8n, Workato",
    fit: "no",
    note: "Not covered",
  },
  {
    type: "Marketplace",
    does: "Lists approved apps; often where review happens",
    examples: "Slack Marketplace, AppExchange",
    fit: "part",
    note: "Marketplace section",
  },
  {
    type: "Security assessor",
    does: "Audits your app before sensitive access",
    examples: "CASA, Salesforce review",
    fit: "part",
    note: "Feeds difficulty",
  },
  {
    type: "AI agent / MCP client",
    does: "Uses the connection on a user's behalf",
    examples: "Claude, ChatGPT, Cursor",
    fit: "no",
    note: "Not covered",
  },
];

/** For a product that is not a provider: what it is, shown on the confirm screen. */
export const NOT_PROVIDER: Record<
  Exclude<Party, "provider">,
  { kind: string; what: string }
> = {
  broker: {
    kind: "an integration platform (auth broker)",
    what: "It stores your OAuth apps for other providers and runs the flow for you; users don't connect their own accounts on it to your app.",
  },
  unified_api: {
    kind: "a unified API",
    what: "It puts one API over many providers in a category and holds the OAuth apps for them.",
  },
  identity: {
    kind: "a sign-in platform",
    what: "It sits in your app's login and can hold your OAuth credentials for Google, GitHub and others.",
  },
  workflow: {
    kind: "a workflow platform",
    what: "It connects apps without code; some let you bring your own OAuth app.",
  },
};

const FIT_LABEL: Record<Fit, string> = {
  yes: "Covered",
  part: "Partly",
  no: "No",
};

const GAP = 8; // between the button and the popover
const EDGE = 16; // kept clear of the window edges

/** The info button; on hover or focus it shows every party and how Hackier covers it. */
export function ScopeInfo() {
  const id = useId();
  const btn = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{
    top: number;
    left: number;
    maxH: number;
  } | null>(null);
  const closeT = useRef<number>(0);

  const show = () => {
    clearTimeout(closeT.current);
    setOpen(true);
  };
  // A short delay lets the pointer cross from the button into the popover.
  const hide = () => {
    clearTimeout(closeT.current);
    closeT.current = window.setTimeout(() => setOpen(false), 120);
  };

  // Rendered in <body> with fixed position, so no card or column can clip or cover it.
  // Placed below the button, or above when there is more room there; always inside the window.
  useLayoutEffect(() => {
    if (!open || !btn.current || !pop.current) return;
    const place = () => {
      const b = btn.current!.getBoundingClientRect();
      const w = pop.current!.offsetWidth;
      const h = pop.current!.scrollHeight;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const left = Math.min(
        Math.max(EDGE, b.left + b.width / 2 - w / 2),
        vw - w - EDGE,
      );
      const below = vh - b.bottom - GAP - EDGE;
      const above = b.top - GAP - EDGE;
      if (h <= below || below >= above)
        setPos({ top: b.bottom + GAP, left, maxH: below });
      else {
        const maxH = Math.min(h, above);
        setPos({ top: b.top - GAP - maxH, left, maxH });
      }
    };
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  useEffect(() => () => clearTimeout(closeT.current), []);

  return (
    <>
      <button
        ref={btn}
        type="button"
        className="scope__btn"
        aria-label="Who's involved in an OAuth connection"
        aria-describedby={open ? id : undefined}
        aria-expanded={open}
        onMouseEnter={show}
        onMouseLeave={hide}
        onFocus={show}
        onBlur={hide}
      >
        <I.Info />
      </button>
      {open &&
        createPortal(
          <div
            ref={pop}
            id={id}
            role="tooltip"
            className="scope__pop"
            style={
              pos
                ? { top: pos.top, left: pos.left, maxHeight: pos.maxH }
                : { top: 0, left: 0, visibility: "hidden" }
            }
            onMouseEnter={show}
            onMouseLeave={hide}
          >
            <p className="scope__pop-title">Parties in an OAuth connection</p>
            <table className="scope__table">
              <thead>
                <tr>
                  <th scope="col">Type</th>
                  <th scope="col">Examples</th>
                  <th scope="col">In Hackier</th>
                </tr>
              </thead>
              <tbody>
                {PARTIES.map((p) => (
                  <tr
                    key={p.type}
                    className={p.fit === "yes" ? "is-covered" : undefined}
                  >
                    <th scope="row">
                      {p.type}
                      <span className="scope__does">{p.does}</span>
                    </th>
                    <td>{p.examples}</td>
                    <td>
                      <span className={`scope__fit scope__fit--${p.fit}`}>
                        {FIT_LABEL[p.fit]}
                      </span>
                      <span className="scope__does">{p.note}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>,
          document.body,
        )}
    </>
  );
}

export const PARTY_LABEL: Record<Party, string> = {
  provider: "Provider",
  broker: "Auth broker",
  unified_api: "Unified API",
  identity: "Identity / sign-in",
  workflow: "Workflow platform",
};

/** The scope line with its info button: on the confirm screen and in the guide's sidebar.
 *  With `party`, a chip above it says what this product is. */
export function ScopeNote({
  className = "",
  party,
}: {
  className?: string;
  party?: Party;
}) {
  return (
    <>
      {party && (
        <p className="scope__party">
          <span className="scope__party-label">App Type</span>
          <span className={`scope__chip scope__chip--${party}`}>
            {PARTY_LABEL[party]}
          </span>
        </p>
      )}
      <div className={`scope ${className}`}>
        <p className="scope__text">
          Hackier writes guides for <strong>providers</strong>: the service that
          holds the data, where you register your OAuth app.
        </p>
        <ScopeInfo />
      </div>
    </>
  );
}
