// How far along research is and roughly how long is left, from the progress events alone.
//
// A run goes through fixed phases. Each has a typical length, measured on live runs (Dec 2026, ~230s
// in all). The current phase's share is taken from what its events say ("7 of 19", "Drafting · 4 steps")
// or, where they say nothing, from how long it has run. Rate-limit waits add their stated seconds.
import type { ProgressEvent } from "./types";

interface Phase {
  key: string;
  secs: number;
}

const PHASES: Phase[] = [
  { key: "check", secs: 10 }, // is OAuth offered?
  { key: "search", secs: 3 }, // the Exa searches (with page text) and the docs-site listing
  { key: "read", secs: 3 }, // Firecrawl reads the few pages Exa had little text for (Dec 2026: ~3s in all)
  { key: "think", secs: 80 }, // Kimi reasons before writing
  { key: "draft", secs: 70 }, // Kimi writes the guide
  { key: "verify", secs: 5 }, // quotes, scopes and endpoints checked
];
const TOTAL = PHASES.reduce((n, p) => n + p.secs, 0);
const TYPICAL_STEPS = 9;

export interface Estimate {
  /** 0..1 */
  fraction: number;
  /** Seconds left, roughly; null once there is nothing left to estimate. */
  remaining: number | null;
}

/** `seen` holds when each event id (and "write:draft") was first seen, in ms. */
export function estimate(events: ProgressEvent[], seen: Map<string, number>, now: number): Estimate {
  const by = new Map(events.map((e) => [e.id, e]));
  if (by.get("cache")) return { fraction: 1, remaining: null };
  const since = (id: string) => (seen.has(id) ? (now - seen.get(id)!) / 1000 : 0);
  // Time-based share of a phase, held below 1 so the bar never claims a phase is over before it is.
  const timed = (id: string, secs: number) => Math.min(0.95, since(id) / secs);

  let phase = 0;
  let within = 0;
  const write = by.get("write");
  const verify = by.get("verify");
  const read = by.get("read");
  const searches = events.filter((e) => /^q-(?!support)/.test(e.id));

  if (verify) {
    phase = 5;
    within = verify.status === "done" ? 1 : 0.5;
  } else if (write?.status === "done") {
    phase = 5;
  } else if (write && seen.has("write:draft")) {
    phase = 4;
    const steps = Number(/(\d+) steps?/.exec(write.detail || "")?.[1] || 0);
    // Steps are about two thirds of what is written; the rest (marketplace, glossary…) follows them.
    within = Math.min(0.95, Math.max((steps / TYPICAL_STEPS) * 0.65, timed("write:draft", 70)));
  } else if (write || by.get("collect")) {
    phase = 3;
    within = timed(write ? "write" : "collect", 80);
  } else if (read) {
    phase = 2;
    const m = /^(\d+) of (\d+)/.exec(read.detail || "");
    within = read.status === "done" ? 1 : m ? Number(m[1]) / Number(m[2]) : 0;
  } else if (searches.length) {
    phase = 1;
    within = searches.filter((e) => e.status !== "running").length / Math.max(searches.length, 7);
  } else if (by.get("oauth-check")) {
    within = by.get("oauth-check")!.status === "done" ? 1 : timed("oauth-check", 10);
  }

  const before = PHASES.slice(0, phase).reduce((n, p) => n + p.secs, 0);
  const done = before + within * PHASES[phase].secs;
  let remaining = TOTAL - done;

  // A rate-limit pause says how long it is: add what is left of it.
  for (const e of events) {
    if (!/^ratelimit/.test(e.id) || e.status !== "running") continue;
    const wait = Number(/Waiting (\d+)s/.exec(e.label)?.[1] || 0);
    remaining += Math.max(0, wait - since(e.id));
  }

  if (phase === 5 && within === 1) return { fraction: 1, remaining: null };
  return { fraction: Math.min(0.99, done / (done + remaining)), remaining: Math.max(0, remaining) };
}

/** "About 2 min left", "About 40s left", "Almost done". */
export function remainingText(secs: number | null): string {
  if (secs === null) return "Done";
  if (secs < 10) return "Almost done";
  if (secs < 90) return `About ${Math.ceil(secs / 10) * 10}s left`;
  return `About ${Math.round(secs / 60)} min left`;
}
