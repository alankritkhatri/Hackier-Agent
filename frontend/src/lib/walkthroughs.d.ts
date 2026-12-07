// walkthroughs.js is the original vanilla player, kept as-is. Importing it registers window.HackierWalk.
import type { Guide } from "./types";

declare global {
  interface HackierPlayer {
    go(i: number): void;
    destroy(): void;
  }
  interface Window {
    HackierWalk?: {
      mount(root: HTMLElement, guide: Guide, opts?: { onChapter?: (chapter: number, frac: number) => void; step?: number; compact?: boolean }): HackierPlayer | null;
    };
  }
}

export {};
