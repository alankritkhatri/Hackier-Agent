import { createContext, useCallback, useContext, useState, type ReactNode } from "react";
import type { Confidence, Product } from "../lib/types";
import { faviconUrl, hostOf, safeUrl, shortUrl } from "../lib/url";
import * as I from "./Icons";

// ------------------------------------------------------------ logo (favicon with a letter fallback)

export function Logo({ product, size = "" }: { product: Pick<Product, "name" | "website" | "developer_portal">; size?: string }) {
  const host = hostOf(product.website) || hostOf(product.developer_portal);
  const letter = (product.name || "?").trim().charAt(0).toUpperCase();
  const [failed, setFailed] = useState(false);
  return (
    <span className={`logo ${size}`} aria-hidden="true">
      {host && !failed ? <img src={faviconUrl(host)} alt="" loading="lazy" onError={() => setFailed(true)} /> : letter}
    </span>
  );
}

export function TileIcon({ host }: { host: string }) {
  const [failed, setFailed] = useState(false);
  return (
    <span className="tile__icon">{failed ? host.charAt(0).toUpperCase() : <img src={faviconUrl(host, 64)} alt="" loading="lazy" onError={() => setFailed(true)} />}</span>
  );
}

// ------------------------------------------------------------ links

export function ExtLink({ href, children, className = "" }: { href: string; children?: ReactNode; className?: string }) {
  const url = safeUrl(href);
  if (!url) return <>{children || href || "contact provider"}</>;
  return (
    <a className={className} href={url} target="_blank" rel="noopener noreferrer">
      {children || shortUrl(url)}
    </a>
  );
}

export function IconLink({ href, children }: { href: string; children: ReactNode }) {
  const url = safeUrl(href);
  if (!url) return <>{children}</>;
  return (
    <a className="ext" href={url} target="_blank" rel="noopener noreferrer">
      {children}
      <I.Ext />
    </a>
  );
}

// ------------------------------------------------------------ badges

const CONF_LABEL: Record<Confidence, string> = { verified: "Verified", sourced: "Sourced", uncertain: "Uncertain" };
const CONF_HELP: Record<Confidence, string> = {
  verified: "Read on an official provider page",
  sourced: "From a reputable source; not confirmed on an official page",
  uncertain: "Could not be confirmed. Check with the provider",
};

export function ConfBadge({ c }: { c: Confidence }) {
  return (
    <span className={`badge badge--${c}`} title={CONF_HELP[c]}>
      <span className="dot" aria-hidden="true" />
      {CONF_LABEL[c]}
      <span className="visually-hidden"> confidence: {CONF_HELP[c]}</span>
    </span>
  );
}

// ------------------------------------------------------------ toasts and clipboard

type ToastFn = (msg: string) => void;
const ToastCtx = createContext<ToastFn>(() => {});
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<{ id: number; msg: string; out: boolean }[]>([]);
  const toast = useCallback<ToastFn>((msg) => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, msg, out: false }]);
    setTimeout(() => setToasts((t) => t.map((x) => (x.id === id ? { ...x, out: true } : x))), 2200);
  }, []);
  return (
    <ToastCtx.Provider value={toast}>
      {children}
      <div className="toast-region" role="status" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast${t.out ? " out" : ""}`} onAnimationEnd={() => t.out && setToasts((all) => all.filter((x) => x.id !== t.id))}>
            <I.Check />
            <span>{t.msg}</span>
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

export async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = Object.assign(document.createElement("textarea"), { value: text });
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.append(ta);
    ta.select();
    document.execCommand("copy");
    ta.remove();
  }
}

export function useCopy() {
  const toast = useToast();
  return useCallback(
    async (text: string, msg = "Copied") => {
      await copyText(text);
      toast(msg);
    },
    [toast],
  );
}
