import { useEffect, useState, type ReactNode } from "react";
import type { CodeSnippet, SnippetLanguage } from "../lib/types";
import { useCopy } from "./common";
import * as I from "./Icons";

const LABEL: Record<SnippetLanguage, string> = {
  python: "Python",
  typescript: "TypeScript",
  go: "Go",
  java: "Java",
  csharp: "C#",
  php: "PHP",
  ruby: "Ruby",
  curl: "cURL",
};

const words = (s: string) => new Set(s.split(" "));
const KEYWORDS: Record<SnippetLanguage, Set<string>> = {
  python: words("from import as def return if elif else for in while with try except raise async await class lambda None True False not and or is pass"),
  typescript: words("import from export const let var function return if else for of in while try catch throw async await new class type interface null undefined true false typeof"),
  go: words("package import func return if else for range var const type struct map chan go defer nil true false err"),
  java: words("import package public private protected static final class void return if else for while try catch throw throws new var null true false"),
  csharp: words("using namespace public private static class void return if else foreach for while try catch throw new var await async null true false"),
  php: words("use function return if else foreach as while try catch throw new echo null true false fn"),
  ruby: words("require def end return if elsif else unless do while begin rescue raise class module nil true false puts"),
  curl: words("curl"),
};

/** Which line comments each language has: "#" (Python, Ruby, shell, PHP) and/or "//" (C-like, PHP). */
const COMMENTS: Record<SnippetLanguage, { hash: boolean; slash: boolean }> = {
  python: { hash: true, slash: false },
  typescript: { hash: false, slash: true },
  go: { hash: false, slash: true },
  java: { hash: false, slash: true },
  csharp: { hash: false, slash: true },
  php: { hash: true, slash: true },
  ruby: { hash: true, slash: false },
  curl: { hash: true, slash: false },
};

/** Comments, strings, numbers and words, in that order of precedence. */
const TOKEN =
  /(#[^\n]*|\/\/[^\n]*)|("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`)|(\b\d+(?:\.\d+)?\b)|(\$?[A-Za-z_][\w$]*)/g;

/** Light syntax colouring as React nodes: never HTML, so model-written code can't inject markup. */
function highlight(code: string, lang: SnippetLanguage): ReactNode[] {
  const out: ReactNode[] = [];
  const kw = KEYWORDS[lang];
  const cm = COMMENTS[lang];
  let last = 0;
  for (const m of code.matchAll(TOKEN)) {
    const [text, comment, string, number, word] = m;
    const i = m.index ?? 0;
    const isComment =
      comment !== undefined && (comment.startsWith("#") ? cm.hash : cm.slash);
    const cls = isComment
      ? "c"
      : string !== undefined
        ? "s"
        : number !== undefined
          ? "n"
          : word !== undefined && kw.has(word)
            ? "k"
            : "";
    if (!cls) continue;
    if (i > last) out.push(code.slice(last, i));
    out.push(
      <span key={i} className={`code__${cls}`}>
        {text}
      </span>,
    );
    last = i + text.length;
  }
  if (last < code.length) out.push(code.slice(last));
  return out;
}

// The language picked last, shared by every code block on the page and kept between visits.
const PREF_KEY = "hackier:code-lang";
const PREF_EVENT = "hackier:code-lang";
const readPref = () => {
  try {
    return localStorage.getItem(PREF_KEY) as SnippetLanguage | null;
  } catch {
    return null;
  }
};
function setPref(lang: SnippetLanguage) {
  try {
    localStorage.setItem(PREF_KEY, lang);
  } catch {
    /* storage blocked: the choice just isn't kept */
  }
  window.dispatchEvent(new CustomEvent(PREF_EVENT, { detail: lang }));
}

/** A code step's snippets: one tab per language, with a copy button. */
export function CodeTabs({ snippets }: { snippets: CodeSnippet[] }) {
  const copy = useCopy();
  const [pref, setLocal] = useState<SnippetLanguage | null>(readPref);
  useEffect(() => {
    const on = (e: Event) => setLocal((e as CustomEvent<SnippetLanguage>).detail);
    window.addEventListener(PREF_EVENT, on);
    return () => window.removeEventListener(PREF_EVENT, on);
  }, []);
  // The preferred language if this step has it; curl is a fallback, never a reason to switch.
  const cur = snippets.find((s) => s.language === pref) ?? snippets[0];
  return (
    <div className="code">
      <div className="code__tabs" role="tablist" aria-label="Language">
        <div className="code__tablist">
          {snippets.map((s) => (
            <button
              key={s.language}
              type="button"
              role="tab"
              aria-selected={s.language === cur.language}
              className="code__tab"
              onClick={() => setPref(s.language)}
            >
              {LABEL[s.language]}
            </button>
          ))}
        </div>
        <button
          type="button"
          className="code__copy"
          title="Copy code"
          aria-label="Copy code"
          onClick={() => copy(cur.code, "Code copied")}
        >
          <I.Copy />
        </button>
      </div>
      <pre className="code__pre" tabIndex={0}>
        <code>{highlight(cur.code, cur.language)}</code>
      </pre>
      {cur.urls_found === false && (
        <p className="code__warn">
          <I.Alert />
          <span>Calls a URL the docs don't show: check it before you run this.</span>
        </p>
      )}
    </div>
  );
}
