import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import { MOCK_NOTION } from "../data/mockNotion";
import * as api from "../lib/api";
import { PROVIDERS } from "../data/providers";
import type { GuideListItem, Product } from "../lib/types";
import { faviconUrl, hostOf, rootOf } from "../lib/url";
import { Logo } from "./common";
import { FloatingLogos } from "./FloatingLogos";
import * as I from "./Icons";
import { ScopeInfo } from "./ScopeNote";

export const ALL_PROVIDERS: Product[] = [
  MOCK_NOTION.product as Product,
  ...PROVIDERS,
];

type Live = { name: string; domain: string };
type Suggestion = { p: Product } | { live: Live } | { q: string };

function matchProviders(q: string): Product[] {
  const k = q
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/^www\./, "")
    .replace(/\/.*$/, "");
  if (!k) return [];
  const score = (p: Product) => {
    const n = p.name.toLowerCase();
    if (n.startsWith(k)) return 0;
    if (n.split(/\s+/).some((w) => w.startsWith(k))) return 1;
    if (
      hostOf(p.website).startsWith(k) ||
      hostOf(p.developer_portal).startsWith(k)
    )
      return 2;
    if (k.length > 2 && (n.includes(k) || hostOf(p.website).includes(k)))
      return 3;
    return 9;
  };
  return ALL_PROVIDERS.map((p) => [score(p), p] as const)
    .filter(([s]) => s < 9)
    .sort((a, b) => a[0] - b[0])
    .slice(0, 5)
    .map(([, p]) => p);
}

// Example chips. Mercury is not a known provider: its website is only here for the logo, and clicking
// it still looks it up on the web.
const EXAMPLES: Product[] = ["Notion", "Slack", "Gmail", "Mercury"].map(
  (name) =>
    ALL_PROVIDERS.find((p) => p.name === name) ?? {
      name,
      website: `https://${name.toLowerCase()}.com`,
      developer_portal: "",
      description: "",
    },
);

function ChipLogo({ product }: { product: Product }) {
  const [failed, setFailed] = useState(false);
  const host = hostOf(product.website);
  if (!host || failed) return null;
  return (
    <img
      className="chip__logo"
      src={faviconUrl(host, 64)}
      alt=""
      width="16"
      height="16"
      onError={() => setFailed(true)}
    />
  );
}

const LEVELS = ["Trivial", "Easy", "Moderate", "Hard", "Very hard"];

interface Props {
  hidden: boolean;
  placeholder: string;
  focusKey: number; // bump to focus and clear the input
  recent: GuideListItem[];
  onSearch: (query: string) => void;
  onPick: (product: Product) => void;
  onOpenSaved: (id: string) => void;
  /** Open the /guides page. */
  onGuides: () => void;
}

export function SearchView({
  hidden,
  placeholder,
  focusKey,
  recent,
  onSearch,
  onPick,
  onOpenSaved,
  onGuides,
}: Props) {
  const [value, setValue] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const [live, setLive] = useState<{ q: string; items: Live[] }>({
    q: "",
    items: [],
  });

  // Real-time search: ask the backend (Exa web search) for matching products, 300 ms after the last keystroke.
  const query = value.trim();
  useEffect(() => {
    if (query.length < 2) return;
    const ctrl = new AbortController();
    const t = setTimeout(
      () =>
        api
          .suggest(query, ctrl.signal)
          .then(
            (items) => !ctrl.signal.aborted && setLive({ q: query, items }),
          ),
      300,
    );
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [query]);
  const searching = query.length >= 2 && live.q !== query;

  const items = useMemo<Suggestion[]>(() => {
    if (!query) return [];
    const matches = matchProviders(query);
    // Live results the built-in list already covers (same name or domain) are left out.
    const knownRoots = new Set(ALL_PROVIDERS.map((p) => rootOf(p.website)));
    const knownNames = new Set(matches.map((p) => p.name.toLowerCase()));
    const extra = (live.q === query ? live.items : [])
      .filter(
        (x) =>
          !knownNames.has(x.name.toLowerCase()) &&
          !knownRoots.has(rootOf(`https://${x.domain}`)),
      )
      .slice(0, Math.max(0, 8 - matches.length));
    // "Look up" always stays last, so a wrong or missing suggestion never blocks a real web search.
    return [
      ...matches.map((p) => ({ p })),
      ...extra.map((x) => ({ live: x })),
      { q: query },
    ];
  }, [query, live]);
  const expanded = open && items.length > 0;

  useEffect(() => {
    if (hidden) return;
    if (focusKey) setValue("");
    input.current?.focus({ preventScroll: true });
  }, [hidden, focusKey]);

  // "/" focuses the search bar.
  useEffect(() => {
    if (hidden) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (
        e.key === "/" &&
        !/input|textarea/i.test(
          (document.activeElement as HTMLElement)?.tagName,
        )
      ) {
        e.preventDefault();
        input.current?.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [hidden]);

  useEffect(() => {
    list.current
      ?.querySelector(`#sug-${active}`)
      ?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const pick = (it: Suggestion) => {
    setOpen(false);
    if ("p" in it) {
      setValue(it.p.name);
      onPick(it.p);
    } else if ("live" in it) {
      // The domain pins the lookup to the right company, which fills in its developer portal.
      setValue(it.live.name);
      onSearch(it.live.domain);
    } else onSearch(it.q);
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (expanded && items[active]) return pick(items[active]);
    if (value.trim()) onSearch(value);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!expanded) return setOpen(true);
      const n = items.length;
      setActive((a) => (a + (e.key === "ArrowDown" ? 1 : -1) + n) % n);
    } else if (e.key === "Escape" && expanded) {
      e.preventDefault();
      setOpen(false);
    }
  };

  const example = (name: string) => {
    setValue(name);
    const known = ALL_PROVIDERS.find((p) => p.name === name);
    if (known) onPick(known);
    else onSearch(name);
  };

  return (
    <section
      className="view view--search"
      aria-labelledby="search-title"
      hidden={hidden}
    >
      <FloatingLogos />
      <div className="hero">
        <h1 id="search-title" className="hero__title">
          Let's get your
          <br />{" "}
          <span className="hero__accent">OAuth app set up and approved</span>
          <br /> with any provider
        </h1>

        <div className="search-wrap">
          <SearchLines />
          <form
            className="search"
            role="search"
            autoComplete="off"
            onSubmit={onSubmit}
          >
            <label className="visually-hidden" htmlFor="search-input">
              Product name or URL
            </label>
            <input
              ref={input}
              id="search-input"
              className="search__input"
              type="text"
              name="q"
              placeholder={placeholder}
              maxLength={200}
              required
              role="combobox"
              aria-autocomplete="list"
              aria-expanded={expanded}
              aria-controls="suggest"
              aria-describedby="search-hint"
              aria-activedescendant={expanded ? `sug-${active}` : undefined}
              value={value}
              onChange={(e) => {
                setValue(e.target.value);
                setOpen(true);
                setActive(0);
              }}
              onFocus={() => setOpen(true)}
              onBlur={() => setOpen(false)}
              onKeyDown={onKeyDown}
            />
            <button className="search__go" type="submit" aria-label="Research">
              <I.Arrow />
            </button>
            <ul
              ref={list}
              className="suggest"
              id="suggest"
              role="listbox"
              aria-label="Suggestions"
              hidden={!expanded}
              onMouseDown={(e) => e.preventDefault()}
            >
              {items.map((it, i) =>
                "p" in it ? (
                  <li
                    key={it.p.name}
                    role="option"
                    id={`sug-${i}`}
                    className="suggest__opt"
                    aria-selected={i === active}
                    onClick={() => pick(it)}
                  >
                    <Logo product={it.p} size="logo--sm" />
                    <span className="suggest__name">{it.p.name}</span>
                    <span className="suggest__desc">{it.p.description}</span>
                    <span className="suggest__host">
                      {hostOf(it.p.website)}
                    </span>
                  </li>
                ) : "live" in it ? (
                  <li
                    key={it.live.domain}
                    role="option"
                    id={`sug-${i}`}
                    className="suggest__opt"
                    aria-selected={i === active}
                    onClick={() => pick(it)}
                  >
                    <Logo
                      product={{
                        name: it.live.name,
                        website: `https://${it.live.domain}`,
                        developer_portal: "",
                      }}
                      size="logo--sm"
                    />
                    <span className="suggest__name">{it.live.name}</span>
                    <span className="suggest__desc" />
                    <span className="suggest__host">{it.live.domain}</span>
                  </li>
                ) : (
                  <li
                    key="web"
                    role="option"
                    id={`sug-${i}`}
                    className="suggest__opt suggest__opt--web"
                    aria-selected={i === active}
                    onClick={() => pick(it)}
                  >
                    <span className="logo logo--sm" aria-hidden="true">
                      <I.Search />
                    </span>
                    <span className="suggest__name">Look up “{it.q}”</span>
                    <span className="suggest__desc">
                      {searching
                        ? "Searching…"
                        : "Find it on the web, then confirm"}
                    </span>
                  </li>
                ),
              )}
            </ul>
          </form>
        </div>

        <p id="search-hint" className="hero__sub">
          Hackier reads the provider's docs, scopes and review rules, then hands
          you a step-by-step guide. It covers the provider side, not your OAuth
          code. <ScopeInfo />
        </p>
        <div className="chips" role="group" aria-label="Examples">
          <span className="chips__label">Try</span>
          {EXAMPLES.map((p) => (
            <button
              key={p.name}
              className="chip"
              type="button"
              onClick={() => example(p.name)}
            >
              <ChipLogo product={p} />
              {p.name}
            </button>
          ))}
          <button
            className="chip chip--guides"
            type="button"
            onClick={onGuides}
          >
            More guides
            <I.Arrow />
          </button>
        </div>

        {recent.length > 0 && (
          <section className="recent" aria-labelledby="recent-title">
            <h2
              className="sec__label"
              id="recent-title"
            >
              Recently researched
            </h2>
            <div className="recent__list" role="list">
              {recent.map((r) => (
                <div role="listitem" key={r.id}>
                  <button
                    className="recent__card"
                    type="button"
                    onClick={() => onOpenSaved(r.id)}
                    title={`${r.product.name}: ${r.steps} steps, ${r.sources} sources, researched ${new Date(r.created_at).toLocaleDateString()}`}
                  >
                    <Logo product={r.product} size="logo--sm" />
                    <span className="recent__id">
                      <span className="recent__name">{r.product.name}</span>
                      <span className="recent__meta">
                        {LEVELS[r.difficulty]} · {r.steps} steps
                      </span>
                    </span>
                  </button>
                </div>
              ))}
            </div>
          </section>
        )}
      </div>
    </section>
  );
}

// Decorative lines that converge on the search bar, with a few squares travelling along them.
function SearchLines() {
  const svg = useMemo(() => {
    const W = 1600,
      H = 560,
      cx = W / 2,
      cy = H / 2;
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const ys = [-30, 40, 110, 170, 220, 262, 300, 345, 400, 465, 590];
    const bez = (a: number, b: number, c: number, d: number, t: number) =>
      (1 - t) ** 3 * a +
      3 * (1 - t) ** 2 * t * b +
      3 * (1 - t) * t * t * c +
      t ** 3 * d;
    let paths = "",
      dots = "",
      i = 0;
    for (const side of [-1, 1]) {
      for (const y0 of ys) {
        const x0 = side < 0 ? 0 : W;
        const x1 = cx + side * 260;
        const y1 = cy + (y0 - cy) * 0.06;
        const c1x = x0 + (x1 - x0) * 0.45,
          c2x = x0 + (x1 - x0) * 0.7;
        paths += `<path id="ln${i}" d="M${x0} ${y0} C${c1x} ${y0} ${c2x} ${y1} ${x1} ${y1}"/>`;
        for (const t of [
          0.18 + ((i * 37) % 20) / 100,
          0.5 + ((i * 53) % 25) / 100,
        ]) {
          const x = bez(x0, c1x, c2x, x1, t),
            y = bez(y0, y0, y1, y1, t);
          dots += `<rect class="ln-dot" x="${(x - 2).toFixed(1)}" y="${(y - 2).toFixed(1)}" width="4" height="4"/>`;
        }
        if (!reduce && i % 3 === 0) {
          dots += `<rect class="ln-dot ln-dot--hot" x="-2.5" y="-2.5" width="5" height="5"><animateMotion dur="${5 + (i % 4)}s" begin="-${(i * 1.3) % 6}s" repeatCount="indefinite"><mpath href="#ln${i}"/></animateMotion></rect>`;
        }
        i++;
      }
    }
    return `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" focusable="false"><g class="ln-paths">${paths}</g>${dots}</svg>`;
  }, []);
  // Static, generated markup with no user input.
  return (
    <div
      className="search-lines"
      aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}
