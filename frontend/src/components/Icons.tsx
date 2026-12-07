import type { ReactElement } from "react";

const s = { fill: "none", stroke: "currentColor" } as const;

export const Check = () => (
  <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" {...s} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" /></svg>
);
export const X = () => (
  <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" {...s} strokeWidth="2.4" strokeLinecap="round" /></svg>
);
export const Chevron = () => (
  <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path d="M9 6l6 6-6 6" {...s} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg>
);
export const Ext = () => (
  <svg viewBox="0 0 24 24" width="13" height="13" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" {...s} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
);
export const Link = () => (
  <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" {...s} strokeWidth="2" strokeLinecap="round" /></svg>
);
export const Download = () => (
  <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M12 4v11m0 0l-4-4m4 4l4-4M5 19h14" {...s} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
);
export const Print = () => (
  <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M7 9V4h10v5M7 17H5a1 1 0 0 1-1-1v-6a1 1 0 0 1 1-1h14a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1h-2M7 14h10v6H7z" {...s} strokeWidth="2" strokeLinejoin="round" /></svg>
);
export const Copy = () => (
  <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2" {...s} strokeWidth="2" /><path d="M5 15V5a1 1 0 0 1 1-1h9" {...s} strokeWidth="2" /></svg>
);
export const Agent = () => (
  <svg viewBox="0 0 24 24" width="13" height="13" aria-hidden="true"><rect x="5" y="8" width="14" height="11" rx="3" {...s} strokeWidth="2" /><path d="M12 4v4M9.5 13h.01M14.5 13h.01" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" /></svg>
);
export const Human = () => (
  <svg viewBox="0 0 24 24" width="13" height="13" aria-hidden="true"><circle cx="12" cy="8" r="3.5" {...s} strokeWidth="2" /><path d="M5 20a7 7 0 0 1 14 0" {...s} strokeWidth="2" strokeLinecap="round" /></svg>
);
export const Both = () => (
  <svg viewBox="0 0 24 24" width="13" height="13" aria-hidden="true"><circle cx="9" cy="9" r="3" {...s} strokeWidth="2" /><path d="M3 19a6 6 0 0 1 12 0" {...s} strokeWidth="2" strokeLinecap="round" /><rect x="14" y="7" width="7" height="6" rx="2" {...s} strokeWidth="2" /></svg>
);
export const Clock = () => (
  <svg viewBox="0 0 24 24" width="13" height="13" aria-hidden="true"><circle cx="12" cy="12" r="8" {...s} strokeWidth="2" /><path d="M12 8v4l3 2" {...s} strokeWidth="2" strokeLinecap="round" /></svg>
);
export const Info = () => (
  <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><circle cx="12" cy="12" r="9" {...s} strokeWidth="2" /><path d="M12 11v5M12 8h.01" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" /></svg>
);
export const Alert = () => (
  <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M12 3l9.5 17h-19z" {...s} strokeWidth="2" strokeLinejoin="round" /><path d="M12 10v4M12 17h.01" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" /></svg>
);
export const Globe = () => (
  <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><circle cx="12" cy="12" r="8.5" {...s} strokeWidth="1.8" /><path d="M3.5 12h17M12 3.5c2.5 2.6 3.5 5.4 3.5 8.5s-1 5.9-3.5 8.5c-2.5-2.6-3.5-5.4-3.5-8.5s1-5.9 3.5-8.5z" {...s} strokeWidth="1.8" /></svg>
);
export const Code = () => (
  <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M8 7l-5 5 5 5M16 7l5 5-5 5" {...s} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
);
export const Search = () => (
  <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><circle cx="11" cy="11" r="6.5" {...s} strokeWidth="2" /><path d="m20 20-4-4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
);
export const Doc = ({ size = 16 }: { size?: number }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true"><path d="M7 3h7l5 5v13H7zM14 3v5h5" {...s} strokeWidth="1.8" strokeLinejoin="round" /></svg>
);
export const Back = () => (
  <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M15 18l-6-6 6-6" {...s} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
);
export const Arrow = () => (
  <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" {...s} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
);
export const Refresh = () => (
  <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7" {...s} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
);

export const WHO_ICON: Record<string, () => ReactElement> = { agent: Agent, human: Human, both: Both };
