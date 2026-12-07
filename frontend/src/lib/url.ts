import type { Product } from "./types";

export const safeUrl = (u: unknown): string | null => {
  try {
    const x = new URL(String(u));
    return x.protocol === "https:" || x.protocol === "http:" ? x.href : null;
  } catch {
    return null;
  }
};

export const hostOf = (u: string | undefined | null): string => {
  try {
    return new URL(u ?? "").hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
};

export const shortUrl = (u: string): string => {
  try {
    const x = new URL(u);
    return (x.hostname.replace(/^www\./, "") + x.pathname).replace(/\/$/, "");
  } catch {
    return String(u || "");
  }
};

/** Root domain ("api.slack.com" → "slack.com"), close enough to tell official hosts from others. */
export const rootOf = (u: string) => hostOf(u).split(".").slice(-2).join(".");

export const isOfficial = (host: string, p: Product | null) =>
  !!p && [rootOf(p.website), rootOf(p.developer_portal)].some((d) => d && (host === d || host.endsWith("." + d)));

export const faviconUrl = (host: string, size = 128) => `https://www.google.com/s2/favicons?domain=${encodeURIComponent(host)}&sz=${size}`;
