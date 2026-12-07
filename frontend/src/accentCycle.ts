// Cycles the site's accent (secondary) color through a palette every 10s.
// Sets theme-specific CSS vars that styles.css reads for --accent / --accent-text.

type Swatch = {
  dark: string; // accent on dark theme
  darkText: string; // accent text on dark theme
  darkOn: string; // text on an accent fill, dark theme
  light: string;
  lightText: string;
};

const PALETTE: Swatch[] = [
  { dark: "#7c66ff", darkText: "#a898ff", darkOn: "#fff", light: "#5b43e8", lightText: "#4a32d6" }, // violet
  { dark: "#3b82f6", darkText: "#7cb4ff", darkOn: "#fff", light: "#2563eb", lightText: "#1d4ed8" }, // blue
  { dark: "#06b6d4", darkText: "#5fdcf0", darkOn: "#042f36", light: "#0891b2", lightText: "#0e7490" }, // cyan
  { dark: "#14b8a6", darkText: "#5eead4", darkOn: "#042f2c", light: "#0d9488", lightText: "#0f766e" }, // teal
  { dark: "#22c55e", darkText: "#6ee7a0", darkOn: "#052e16", light: "#16a34a", lightText: "#15803d" }, // green
  { dark: "#84cc16", darkText: "#bef264", darkOn: "#1a2e05", light: "#65a30d", lightText: "#4d7c0f" }, // lime
  { dark: "#f59e0b", darkText: "#fcd34d", darkOn: "#2d1a02", light: "#d97706", lightText: "#b45309" }, // amber
  { dark: "#f97316", darkText: "#fdba74", darkOn: "#fff", light: "#ea580c", lightText: "#c2410c" }, // orange
  { dark: "#f43f5e", darkText: "#fda4af", darkOn: "#fff", light: "#e11d48", lightText: "#be123c" }, // rose
  { dark: "#ec4899", darkText: "#f9a8d4", darkOn: "#fff", light: "#db2777", lightText: "#be185d" }, // pink
];

// Fixed blue accent. Set CYCLE = true to rotate through PALETTE instead.
const FIXED: Swatch = PALETTE[1]; // blue
const CYCLE = false;

const INTERVAL_MS = 10_000;

function apply(s: Swatch) {
  const st = document.documentElement.style;
  st.setProperty("--cycle-accent-dark", s.dark);
  st.setProperty("--cycle-text-dark", s.darkText);
  st.setProperty("--cycle-on-dark", s.darkOn);
  st.setProperty("--cycle-accent-light", s.light);
  st.setProperty("--cycle-text-light", s.lightText);
}

export function startAccentCycle() {
  if (!CYCLE) {
    apply(FIXED);
    return;
  }
  let i = 0;
  apply(PALETTE[i]);
  window.setInterval(() => {
    if (document.hidden) return;
    i = (i + 1) % PALETTE.length;
    apply(PALETTE[i]);
  }, INTERVAL_MS);
}
