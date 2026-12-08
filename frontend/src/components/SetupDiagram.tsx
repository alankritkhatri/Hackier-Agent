import { useLayoutEffect, useRef, useState, type MouseEvent, type ReactElement } from "react";
import type { FlowKind, FlowRole, Guide, SetupFlow } from "../lib/types";
import { Logo } from "./common";
import { reviewTime } from "../lib/guide";
import * as I from "./Icons";

const KIND_LABEL: Record<FlowKind, string> = {
  standard: "OAuth app",
  pkce: "OAuth app + PKCE",
  broker: "Through a broker",
  app_install: "Installable app",
  client_credentials: "Server to server",
  device: "Device code",
  other: "Custom setup",
};

// ------------------------------------------------------------ layout

const CW = 188; // column width
const T = 20; // half a tile
const TEXT_H = 64; // label and chips under a tile, where a downward line can start showing
const TEXT_MAX = 104; // the most text a node can have under its tile (label, two chip rows, steps)
const PAD_X = 12;
const PAD_TOP = 40; // room for connectors routed over the top

type Actor = SetupFlow["actors"][number];
type Link = SetupFlow["links"][number];
type Pt = [number, number];
interface Node {
  a: Actor;
  c: number;
  r: number;
  x: number;
  y: number;
}
interface Edge {
  key: string;
  pts: Pt[];
  fwd: boolean;
  back: boolean;
  links: Link[];
  at: Pt;
  /** The label sits above a horizontal segment, or on a vertical one. */
  horiz: boolean;
}

/**
 * One left-to-right row, so the diagram grows wide rather than tall. Tries every order (at most 7 actors)
 * and keeps the one with the fewest arrows that skip over an actor, then the fewest pointing backwards,
 * then the closest to the order the guide gives.
 */
function place(f: SetupFlow): Node[] {
  const n = f.actors.length;
  const idx = new Map(f.actors.map((a, i) => [a.id, i]));
  const links = f.links.map((l) => [idx.get(l.from)!, idx.get(l.to)!] as const).filter(([i, j]) => i !== j);
  const pairs = [...new Set(links.map(([i, j]) => (i < j ? `${i},${j}` : `${j},${i}`)))].map((k) => k.split(",").map(Number));
  let best = f.actors.map((_, i) => i);
  if (n <= 7) {
    let bestCost = Infinity;
    const pos = new Array<number>(n);
    const used = new Array<boolean>(n).fill(false);
    const order: number[] = [];
    const walk = () => {
      if (order.length === n) {
        order.forEach((a, p) => (pos[a] = p));
        let cost = 0;
        for (const [i, j] of pairs) cost += (Math.abs(pos[i] - pos[j]) - 1) * 100;
        for (const [i, j] of links) if (pos[i] > pos[j]) cost += 10;
        for (let i = 0; i < n; i++) cost += Math.abs(pos[i] - i);
        if (cost < bestCost) [bestCost, best] = [cost, [...pos]];
        return;
      }
      for (let a = 0; a < n; a++)
        if (!used[a]) {
          used[a] = true;
          order.push(a);
          walk();
          order.pop();
          used[a] = false;
        }
    };
    walk();
  }
  return f.actors.map((a, i) => ({ a, c: best[i], r: 0, x: PAD_X + best[i] * CW + CW / 2, y: PAD_TOP + T }));
}

function route(nodes: Node[], f: SetupFlow): Edge[] {
  const by = new Map(nodes.map((n) => [n.a.id, n]));
  const pairs = new Map<string, { A: Node; B: Node; links: Link[]; fwd: boolean; back: boolean }>();
  for (const l of f.links) {
    if (l.from === l.to) continue;
    const p = by.get(l.from)!;
    const q = by.get(l.to)!;
    const [A, B] = p.c < q.c || (p.c === q.c && p.r < q.r) ? [p, q] : [q, p];
    const key = `${A.a.id}>${B.a.id}`;
    const e = pairs.get(key) ?? { A, B, links: [], fwd: false, back: false };
    e.links.push(l);
    if (A === p) e.fwd = true;
    else e.back = true;
    pairs.set(key, e);
  }
  const between = (n: Node, A: Node, B: Node, axis: "row" | "col") =>
    axis === "row"
      ? n.r === A.r && n.c > Math.min(A.c, B.c) && n.c < Math.max(A.c, B.c)
      : n.c === A.c && n.r > Math.min(A.r, B.r) && n.r < Math.max(A.r, B.r);
  // Arrows that loop over the top clear the labels stacked on direct arrows; shorter loops sit lower.
  const direct = [...pairs.values()].filter(({ A, B }) => A.r === B.r && !nodes.some((n) => between(n, A, B, "row")));
  const stack = Math.max(1, ...direct.map((e) => e.links.length));
  const ordered = [...pairs.entries()].sort(([, x], [, y]) => Math.abs(x.A.c - x.B.c) - Math.abs(y.A.c - y.B.c));
  let lanes = 0;
  const out: Edge[] = [];
  for (const [key, { A, B, links, fwd, back }] of ordered) {
    let pts: Pt[];
    if (A.r === B.r) {
      if (nodes.some((n) => between(n, A, B, "row"))) {
        const ly = A.y - T - 18 - 46 * stack - 44 * lanes++;
        pts = [[A.x, A.y - T], [A.x, ly], [B.x, ly], [B.x, B.y - T]];
      } else pts = [[A.x + T, A.y], [B.x - T, B.y]];
    } else if (A.c === B.c) {
      if (nodes.some((n) => between(n, A, B, "col"))) {
        const sx = A.x + CW / 2 - 8;
        pts = [[A.x + T, A.y], [sx, A.y], [sx, B.y], [B.x + T, B.y]];
      } else pts = [[A.x, A.y + T], [B.x, B.y - T]];
    } else {
      const down = B.r > A.r;
      const colBlocked = nodes.some((n) => n.c === A.c && (down ? n.r > A.r && n.r <= B.r : n.r < A.r && n.r >= B.r));
      const rowBlocked = nodes.some((n) => n.r === B.r && n.c >= A.c && n.c < B.c);
      if (!colBlocked && !rowBlocked) pts = [[A.x, down ? A.y + T : A.y - T], [A.x, B.y], [B.x - T, B.y]];
      else pts = [[A.x + T, A.y], [B.x, A.y], [B.x, down ? B.y - T : B.y + T]];
    }
    const [at, horiz] = labelAt(pts);
    out.push({ key, pts, fwd, back, links, at, horiz });
  }
  return out;
}

/** The middle of the longest segment; a segment leaving a tile's bottom starts below its label. */
function labelAt(pts: Pt[]): [Pt, boolean] {
  let best: [Pt, Pt] = [pts[0], pts[1]];
  let len = -1;
  for (let i = 1; i < pts.length; i++) {
    const [a, b] = [pts[i - 1], pts[i]];
    const l = Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]);
    if (l > len) [best, len] = [[a, b], l];
  }
  let [[x1, y1], [x2, y2]] = best;
  if (x1 === x2) {
    // Skip the text under a tile, at whichever end leaves a tile downwards.
    if (y2 > y1 && best[0] === pts[0]) y1 += TEXT_H;
    if (y1 > y2 && best[1] === pts[pts.length - 1]) y2 += TEXT_H;
  }
  return [[(x1 + x2) / 2, (y1 + y2) / 2], y1 === y2];
}

/** The provider's own places (console, review) in one dashed box, when they sit together. */
function providerBox(nodes: Node[], g: Guide) {
  const own: FlowRole[] = ["console", "review"];
  const inside = nodes.filter((n) => own.includes(n.a.role));
  if (inside.length < 2) return null;
  const x1 = Math.min(...inside.map((n) => n.x)) - CW / 2 + 6;
  const x2 = Math.max(...inside.map((n) => n.x)) + CW / 2 - 6;
  const y1 = Math.min(...inside.map((n) => n.y)) - T - 28;
  const y2 = Math.max(...inside.map((n) => n.y)) - T + 2 * T + TEXT_H + 4;
  if (nodes.some((n) => !inside.includes(n) && n.x > x1 && n.x < x2 && n.y > y1 && n.y < y2)) return null;
  return { x: x1, y: y1, w: x2 - x1, h: y2 - y1, label: `On ${g.product.name}'s side` };
}

// ------------------------------------------------------------ pieces

function jumpToStep(e: MouseEvent, n: number) {
  const el = document.getElementById(`step-${n}`);
  if (!el) return;
  e.preventDefault();
  const group = el.closest("details");
  if (group && !group.open) group.open = true;
  el.scrollIntoView({ behavior: "smooth", block: "center" });
  el.classList.remove("is-flash");
  void el.offsetWidth;
  el.classList.add("is-flash");
  window.setTimeout(() => el.classList.remove("is-flash"), 1800);
}

function StepLinks({ steps }: { steps: number[] }) {
  if (!steps.length) return null;
  return (
    <span className="sd-steps">
      {steps.length === 1 ? "Step" : "Steps"}
      {steps.map((n) => (
        <a key={n} href={`#step-${n}`} onClick={(e) => jumpToStep(e, n)} aria-label={`Go to step ${n}`}>
          {n}
        </a>
      ))}
    </span>
  );
}

const ICON: Partial<Record<FlowRole, ReactElement>> = {
  you: (
    <svg viewBox="0 0 24 24">
      <circle cx="12" cy="8" r="4" />
      <path d="M4 21c0-4 3.6-7 8-7s8 3 8 7" />
    </svg>
  ),
  your_app: (
    <svg viewBox="0 0 24 24">
      <rect x="3" y="4" width="18" height="16" rx="3" />
      <path d="m9 10-2 2 2 2M15 10l2 2-2 2" />
    </svg>
  ),
  users: (
    <svg viewBox="0 0 24 24">
      <circle cx="9" cy="8" r="3.5" />
      <path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6" />
      <path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14.4c2.1.7 3.5 2.8 3.5 5.6" />
    </svg>
  ),
};

function Tile({ a }: { a: Actor }) {
  const icon = !a.domain ? ICON[a.role] : undefined;
  if (icon || !a.domain)
    return (
      <span className={`sd-tile sd-tile--${a.role}`} aria-hidden="true">
        {icon ?? a.label.charAt(0).toUpperCase()}
      </span>
    );
  return <Logo product={{ name: a.label, website: `https://${a.domain}`, developer_portal: "" }} size={`sd-tile sd-tile--${a.role}`} />;
}

// ------------------------------------------------------------ fitting

/**
 * Labels wrap and chips spill past the estimated layout, so measure what was drawn and size the canvas
 * to all of it (shifting the drawing when something pokes out above or to the left).
 */
function useFit(W: number, H: number, g: Guide) {
  const ref = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState({ dx: 0, dy: 0, w: W, h: H });
  useLayoutEffect(() => {
    const measure = () => {
      const layer = ref.current;
      if (!layer) return;
      const base = layer.getBoundingClientRect();
      let [x1, y1, x2, y2] = [0, 0, W, 0];
      layer.querySelectorAll<HTMLElement>(".sd-node, .sd-label, .sd-group").forEach((el) => {
        const r = el.getBoundingClientRect();
        x1 = Math.min(x1, r.left - base.left);
        y1 = Math.min(y1, r.top - base.top);
        x2 = Math.max(x2, r.right - base.left);
        y2 = Math.max(y2, r.bottom - base.top);
      });
      const m = 6;
      const next = { dx: Math.round(m - x1), dy: Math.round(m - y1), w: Math.ceil(x2 - x1 + 2 * m), h: Math.ceil(y2 - y1 + 2 * m) };
      setFit((f) => (f.dx === next.dx && f.dy === next.dy && f.w === next.w && f.h === next.h ? f : next));
    };
    measure();
    document.fonts?.ready.then(measure);
  }, [W, H, g]);
  return { ...fit, ref };
}

// ------------------------------------------------------------ diagram

/** The setup journey for this provider: where the developer goes, what moves between places, and which steps do it. */
export function SetupDiagram({ g }: { g: Guide }) {
  const f = g.setup_flow;
  const review = reviewTime(g);
  const nodes = place(f);
  const edges = route(nodes, f);
  const box = providerBox(nodes, g);
  const cols = Math.max(...nodes.map((n) => n.c)) + 1;
  const W = cols * CW + 2 * PAD_X;
  const H = Math.max(...nodes.map((n) => n.y + T + TEXT_MAX)) + 8;
  const fit = useFit(W, H, g);
  const selfNotes = new Map<string, Link[]>();
  for (const l of f.links) if (l.from === l.to) selfNotes.set(l.from, [...(selfNotes.get(l.from) ?? []), l]);

  return (
    <section className="sd" aria-labelledby="sd-title">
      <h2 id="sd-title" className="ap-manual">
        Overall flow
      </h2>
      <div className="sd__card">
        <p className="sd__head">
          <span className="sd__kind">{KIND_LABEL[f.kind]}</span>
          <span className="sd__headline">{f.headline || `How you set up ${g.product.name}`}</span>
        </p>

        <div className="sd__scroll">
          <div className="sd__canvas" style={{ width: fit.w, height: fit.h }}>
           <div className="sd__layer" ref={fit.ref} style={{ width: W, height: H, transform: `translate(${fit.dx}px, ${fit.dy}px)` }}>
            {box && (
              <div className="sd-group" style={{ left: box.x, top: box.y, width: box.w, height: box.h }}>
                <span>{box.label}</span>
              </div>
            )}

            <svg className="sd__wires" width={W} height={H} aria-hidden="true">
              <defs>
                <marker id="sd-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                  <path d="M0 0 10 5 0 10z" />
                </marker>
              </defs>
              {edges.map((e) => (
                <polyline
                  key={e.key}
                  points={e.pts.map((p) => p.join(",")).join(" ")}
                  markerEnd={e.fwd ? "url(#sd-arrow)" : undefined}
                  markerStart={e.back ? "url(#sd-arrow)" : undefined}
                />
              ))}
            </svg>

            {nodes.map((n) => (
              <div key={n.a.id} className={`sd-node sd-node--${n.a.role}`} style={{ left: n.x, top: n.y - T }}>
                <Tile a={n.a} />
                <span className="sd-node__label">{n.a.label}</span>
                {n.a.chips.length > 0 && (
                  <span className="sd-node__chips">
                    {n.a.chips.map((c) => (
                      <span key={c} className="sd-chip">
                        {c}
                      </span>
                    ))}
                  </span>
                )}
                {(selfNotes.get(n.a.id) ?? []).map((l, k) => (
                  <span key={k} className="sd-node__note">
                    {l.label}
                    <StepLinks steps={l.steps} />
                  </span>
                ))}
                {n.a.role === "review" && review && (
                  <span className="sd-node__time" title={review}>
                    <I.Clock /> {review}
                  </span>
                )}
                <StepLinks steps={n.a.steps} />
              </div>
            ))}

            {edges.map((e) => (
              <div key={e.key} className={`sd-label${e.horiz ? " sd-label--above" : ""}`} style={{ left: e.at[0], top: e.at[1] }}>
                {e.links.map((l, k) => (
                  <span key={k} className="sd-label__row">
                    <span className="sd-label__text">{l.label}</span>
                    {l.chip && <span className="sd-chip sd-chip--on">{l.chip}</span>}
                    <StepLinks steps={l.steps} />
                  </span>
                ))}
              </div>
            ))}
           </div>
          </div>
        </div>

        {/* The same flow as text, for screen readers and for print. */}
        <ol className="visually-hidden">
          {f.links.map((l, k) => {
            const from = f.actors.find((a) => a.id === l.from)?.label;
            const to = f.actors.find((a) => a.id === l.to)?.label;
            return (
              <li key={k}>
                {from} to {to}: {l.label}
                {l.chip ? ` (${l.chip})` : ""}
                {l.steps.length ? `, step ${l.steps.join(", ")}` : ""}
              </li>
            );
          })}
        </ol>
        {f.derived && <p className="sd__note">Built from this guide's steps</p>}
      </div>
    </section>
  );
}
