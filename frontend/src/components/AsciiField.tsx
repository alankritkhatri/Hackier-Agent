import { useEffect, useRef } from "react";

// An animated field of ASCII characters shown while research runs: drifting waves of density,
// a scan line sweeping across, and a sparse flicker. `level` (0–1) thickens the field as more
// pages are read; `state` freezes it when research ends ("done") or tints it red ("error").
// Drawn on a canvas so dozens of rows of text stay smooth. Respects prefers-reduced-motion.

const RAMP = " .·:-=+*#%";
const CELL_W = 7;
const CELL_H = 11;

type State = "busy" | "done" | "error";

// The brand wordmark (public/wordmark.svg, built by assets/make_wordmark.py), loaded once and reused by every field.
let wordmark: HTMLImageElement | null = null;
function loadWordmark(onReady: () => void) {
  if (!wordmark) {
    wordmark = new Image();
    wordmark.src = "/wordmark.svg";
  }
  if (wordmark.complete && wordmark.naturalWidth) onReady();
  else wordmark.addEventListener("load", onReady, { once: true });
}

// Rasterises the wordmark at the field's pixel size and samples each cell's centre: 1 = inside a letter.
function buildMask(cols: number, rows: number): Uint8Array {
  const w = cols * CELL_W;
  const h = rows * CELL_H;
  const out = new Uint8Array(cols * rows);
  if (!wordmark?.complete || !wordmark.naturalWidth || !w || !h) return out;
  const off = document.createElement("canvas");
  off.width = w;
  off.height = h;
  const g = off.getContext("2d", { willReadFrequently: true });
  if (!g) return out;
  const ratio = wordmark.naturalWidth / wordmark.naturalHeight; // from the file, so a rebuilt wordmark never stretches
  let mh = h * 0.72;
  let mw = mh * ratio;
  if (mw > w * 0.86) {
    mw = w * 0.86;
    mh = mw / ratio;
  }
  g.drawImage(wordmark, (w - mw) / 2, (h - mh) / 2, mw, mh);
  const px = g.getImageData(0, 0, w, h).data;
  for (let y = 0; y < rows; y++) {
    const py = Math.min(h - 1, Math.floor(y * CELL_H + CELL_H / 2));
    for (let x = 0; x < cols; x++) {
      const pxx = Math.min(w - 1, Math.floor(x * CELL_W + CELL_W / 2));
      if (px[(py * w + pxx) * 4 + 3] > 110) out[y * cols + x] = 1;
    }
  }
  return out;
}

// `interactive`: a spotlight follows the pointer, lighting the field and the word under it.
export function AsciiField({
  level = 0,
  state = "busy",
  height = 168,
  interactive = false,
  className = "",
}: {
  level?: number;
  state?: State;
  height?: number;
  interactive?: boolean;
  className?: string;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const props = useRef({ level, state });
  props.current = { level, state };

  useEffect(() => {
    const cv = canvas.current;
    const ctx = cv?.getContext("2d");
    if (!cv || !ctx) return;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let cols = 0;
    let rows = 0;
    let raf = 0;
    let shown = 0; // eased level, so density grows smoothly
    let seed: Float32Array = new Float32Array(0);
    let mask: Uint8Array = new Uint8Array(0);
    let visible = true;
    const pointer = { x: -1e4, y: -1e4, on: false };
    let hover = 0; // eased 0..1, so the spotlight fades in and out

    const css = getComputedStyle(cv);
    const color = (v: string, fallback: string) => css.getPropertyValue(v).trim() || fallback;

    const resize = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = cv.clientWidth;
      cols = Math.ceil(w / CELL_W);
      rows = Math.ceil(height / CELL_H);
      cv.width = Math.round(w * dpr);
      cv.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.font = `10px ${color("--mono", "monospace")}`;
      ctx.textBaseline = "top";
      seed = new Float32Array(cols * rows).map(() => Math.random());
      mask = buildMask(cols, rows);
    };

    const draw = (t: number) => {
      const { level: target, state: st } = props.current;
      shown += (Math.min(1, Math.max(0, target)) - shown) * 0.04;
      const time = st === "busy" ? t / 1000 : 0;
      const base = color("--text-3", "#888");
      const hot = st === "error" ? color("--red", "#f87171") : color("--accent-text", "#a898ff");
      const strong = st === "error" ? color("--red", "#f87171") : color("--text", "#eee");
      ctx.clearRect(0, 0, cv.clientWidth, height);
      hover += ((pointer.on ? 1 : 0) - hover) * 0.12;
      const R = 110; // spotlight radius, px
      const scan = ((time * 0.22) % 1.3) - 0.15; // 0..1 across the width, with a pause off-screen
      for (let y = 0; y < rows; y++) {
        const fy = y / rows;
        // Fade top and bottom edges so the band blends into the card.
        const edge = Math.min(1, fy * 4, (1 - fy) * 3);
        for (let x = 0; x < cols; x++) {
          const fx = x / cols;
          const s = seed[y * cols + x];
          let v =
            0.5 +
            0.28 * Math.sin(fx * 9 + time * 0.9 + Math.sin(fy * 5 + time * 0.5) * 1.6) +
            0.22 * Math.sin(fy * 11 - time * 1.3 + fx * 4) +
            0.12 * Math.sin((fx + fy) * 23 + time * 2.1 + s * 6);
          v = v * (0.35 + 0.65 * shown) + (s - 0.5) * 0.25;
          const near = Math.max(0, 1 - Math.abs(fx - scan) * 14);
          v += near * 0.55;
          if (st === "busy" && Math.random() < 0.004) v += 0.6; // sparse flicker
          v *= edge;
          let lit = 0;
          if (hover > 0.01) {
            const dx = x * CELL_W - pointer.x;
            const dy = y * CELL_H - pointer.y;
            lit = hover * Math.max(0, 1 - Math.sqrt(dx * dx + dy * dy) / R);
            v += lit * 0.7;
          }
          const inWord = mask[y * cols + x] === 1;
          // The word: dense glyphs that shimmer; the field around it is dimmed so it reads.
          if (inWord) v = 0.78 + 0.2 * Math.sin(time * 2.4 + s * 9 + fx * 6);
          else v *= 0.75 + lit * 0.4;
          const i = Math.max(0, Math.min(RAMP.length - 1, Math.floor(v * RAMP.length)));
          if (i === 0) continue;
          ctx.globalAlpha = inWord ? 0.85 + 0.15 * (i / (RAMP.length - 1)) : 0.25 + 0.75 * (i / (RAMP.length - 1));
          const flare = near > 0.35 || lit > 0.3;
          ctx.fillStyle = inWord ? (flare ? strong : hot) : flare ? hot : i > RAMP.length - 3 ? strong : base;
          ctx.fillText(RAMP[i], x * CELL_W, y * CELL_H);
        }
      }
      ctx.globalAlpha = 1;
      if (visible && (!reduced || hover > 0.01 || pointer.on) && st === "busy") raf = requestAnimationFrame(draw);
    };

    resize();
    loadWordmark(() => {
      mask = buildMask(cols, rows);
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(draw);
    });
    shown = Math.min(1, props.current.level);
    raf = requestAnimationFrame(draw);
    const ro = new ResizeObserver(() => {
      resize();
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(draw);
    });
    ro.observe(cv);
    // Off screen: stop drawing (the footer field sits below the fold most of the time).
    const io = new IntersectionObserver(([e]) => {
      const was = visible;
      visible = e.isIntersecting;
      if (visible && !was) {
        cancelAnimationFrame(raf);
        raf = requestAnimationFrame(draw);
      }
    });
    io.observe(cv);
    const move = (e: PointerEvent) => {
      const r = cv.getBoundingClientRect();
      pointer.x = e.clientX - r.left;
      pointer.y = e.clientY - r.top;
      if (!pointer.on) {
        pointer.on = true;
        cancelAnimationFrame(raf);
        raf = requestAnimationFrame(draw);
      }
    };
    const leave = () => (pointer.on = false);
    if (interactive) {
      cv.addEventListener("pointermove", move);
      cv.addEventListener("pointerleave", leave);
    }
    // When research ends, draw one settled frame.
    const kick = setInterval(() => {
      if (props.current.state !== "busy" || reduced) {
        cancelAnimationFrame(raf);
        raf = requestAnimationFrame(draw);
      }
    }, 600);
    return () => {
      cancelAnimationFrame(raf);
      clearInterval(kick);
      ro.disconnect();
      io.disconnect();
      cv.removeEventListener("pointermove", move);
      cv.removeEventListener("pointerleave", leave);
    };
  }, [height, interactive]);

  return <canvas ref={canvas} className={`ascii-field ${className}`} style={{ height }} aria-hidden="true" />;
}
