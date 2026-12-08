import { AsciiField } from "./components/AsciiField";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  DemoOnly,
  Candidates,
  Confirm,
  ErrorBlock,
  FlowShell,
  Identifying,
  NotFound,
  Researching,
  researchStats,
  WritingBar,
  STAGES,
  stageFor,
  type FrameState,
} from "./components/FlowView";
import { ResultView } from "./components/ResultView";
import { GuidesView } from "./components/GuidesView";
import { SearchView } from "./components/SearchView";
import { Topbar } from "./components/Topbar";
import { copyText, useToast } from "./components/common";
import * as I from "./components/Icons";
import * as api from "./lib/api";
import { decodeGuide, encodeGuide, normalize } from "./lib/guide";
import type {
  Guide,
  GuideListItem,
  Health,
  OAuthCheck,
  RawGuide,
  Product,
  ProgressEvent,
  SavedGuide,
} from "./lib/types";

type Flow =
  | { kind: "identifying"; status: string }
  | { kind: "identify-error"; message: string }
  | { kind: "demo-only" }
  | { kind: "not-found" }
  | { kind: "candidates"; title: string; footer: string }
  | { kind: "confirm"; product: Product; hasOthers: boolean }
  | {
      kind: "researching";
      product: Product;
      events: ProgressEvent[];
      error: string | null;
      done: boolean;
      notes: string;
      /** The check before research found no OAuth: research did not run. */
      noOAuth: OAuthCheck | null;
      /** The guide as the model writes it, shown until the finished guide opens. */
      draft: RawGuide | null;
    };

interface Result {
  guide: Guide;
  isSample: boolean;
  id: string | null;
  savedAt: string | null;
  cached: boolean;
}

const isAbort = (e: unknown) =>
  e instanceof DOMException && e.name === "AbortError";
const fmtTime = (s: number) =>
  `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

export default function App() {
  const toast = useToast();
  const [health, setHealth] = useState<Health | null>(null);
  const healthP = useRef<Promise<Health>>(null as unknown as Promise<Health>);
  if (!healthP.current) healthP.current = api.health();

  const [view, setView] = useState<"search" | "flow" | "result" | "guides">("search");
  const [flow, setFlow] = useState<Flow>({
    kind: "identifying",
    status: "Starting",
  });
  // As soon as the guide starts streaming in, it is shown in the guide page itself (see the main render).
  const draftGuide = useMemo(() => {
    if (flow.kind !== "researching" || !flow.draft || flow.error || flow.noOAuth) return null;
    const d = flow.draft;
    const started = (d.summary && typeof d.summary === "object" && Object.keys(d.summary).length > 0) || (Array.isArray(d.steps) && d.steps.length > 0);
    return started ? normalize(d, flow.product) : null;
  }, [flow]);
  const [query, setQuery] = useState("");
  const [candidates, setCandidates] = useState<Product[]>([]);
  const [result, setResult] = useState<Result | null>(null);
  const [recent, setRecent] = useState<GuideListItem[]>(() => api.cachedGuides() ?? []);
  const [placeholder, setPlaceholder] = useState(
    "Enter a product name or website, e.g. Slack or slack.com",
  );
  const [focusKey, setFocusKey] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const controller = useRef<AbortController | null>(null);

  const live = Boolean(health?.live);

  const refreshRecent = useCallback(() => {
    api.listGuides().then(setRecent);
    // Fetched ahead, so the /guides page has its list the moment it opens.
    void api.listGuides(api.SAVED_LIMIT);
  }, []);

  // ------------------------------------------------------------ navigation

  const cancelRun = () => {
    controller.current?.abort();
    controller.current = null;
  };
  const newController = () => {
    cancelRun();
    const c = new AbortController();
    controller.current = c;
    return c;
  };

  const goHome = useCallback(
    (push = true) => {
      cancelRun();
      setResult(null);
      if (push && location.pathname + location.hash !== "/")
        history.pushState(null, "", "/");
      setView("search");
      window.scrollTo(0, 0);
      refreshRecent();
    },
    [refreshRecent],
  );

  const openResult = useCallback(
    (
      saved: SavedGuide,
      opts: { isSample?: boolean; fallback?: Product; push?: boolean; keepScroll?: boolean } = {},
    ) => {
      const guide = normalize(saved.guide, opts.fallback);
      setResult({
        guide,
        isSample: Boolean(opts.isSample),
        id: saved.id,
        savedAt: saved.created_at,
        cached: saved.cached,
      });
      if (saved.id && opts.push !== false)
        history.pushState(null, "", `/g/${saved.id}`);
      setView("result");
      // Coming from the live draft, the page is already open: stay where the reader is.
      if (!opts.keepScroll) window.scrollTo(0, 0);
    },
    [],
  );

  const openGuides = useCallback((push = true) => {
    cancelRun();
    setResult(null);
    if (push && location.pathname !== "/guides")
      history.pushState(null, "", "/guides");
    setView("guides");
    window.scrollTo(0, 0);
  }, []);

  // Route from the URL: /g/<id> is a saved guide, #g=<token> is a guide carried in the link itself.
  const route = useCallback(async () => {
    const saved = location.pathname.match(/^\/g\/([0-9a-f-]{36})\/?$/i);
    const hash = location.hash.match(/^#g=([A-Za-z0-9_-]+)/);
    if (/^\/guides\/?$/.test(location.pathname) && !hash) {
      openGuides(false);
    } else if (saved) {
      try {
        openResult(await api.getGuide(saved[1]), { push: false });
        toast("Opened saved guide");
      } catch (e) {
        toast(e instanceof Error ? e.message : "Could not open that guide");
        goHome();
      }
    } else if (hash) {
      try {
        const data = await decodeGuide(hash[1]);
        openResult(
          {
            id: null,
            created_at: null,
            cached: false,
            model: "",
            guide: data.guide,
          },
          { isSample: Boolean(data.sample), push: false },
        );
        toast("Opened shared guide");
      } catch {
        toast("That share link is damaged");
        goHome();
      }
    } else goHome(false);
  }, [goHome, openGuides, openResult, toast]);

  useEffect(() => {
    healthP.current.then(setHealth);
    route();
    const onPop = () => route();
    window.addEventListener("popstate", onPop);
    window.addEventListener("hashchange", onPop);
    return () => {
      window.removeEventListener("popstate", onPop);
      window.removeEventListener("hashchange", onPop);
    };
  }, [route]);

  // Elapsed timer while research runs.
  const running =
    view === "flow" &&
    flow.kind === "researching" &&
    !flow.error &&
    !flow.done &&
    !flow.noOAuth;
  useEffect(() => {
    if (!running) return;
    const t0 = Date.now();
    setElapsed(0);
    const t = setInterval(
      () => setElapsed(Math.floor((Date.now() - t0) / 1000)),
      1000,
    );
    return () => clearInterval(t);
  }, [running, flow.kind === "researching" ? flow.product : null]); // eslint-disable-line react-hooks/exhaustive-deps

  // ------------------------------------------------------------ 2: confirm, or open the saved guide

  /** A product with a saved guide opens that guide; otherwise show the confirm page. */
  async function confirmOrOpen(product: Product, hasOthers: boolean, c?: AbortController) {
    const h = await healthP.current;
    // A broker, unified API, sign-in or workflow platform always shows the confirm screen, which says so.
    const provider = !product.party || product.party === "provider";
    if (h.live && provider) {
      const own = c ?? newController();
      setFlow({ kind: "identifying", status: `Looking for a saved ${product.name} guide…` });
      setView("flow");
      try {
        const saved = await api.findSaved(product, own.signal);
        if (own.signal.aborted) return;
        if (saved) {
          openResult(saved, { fallback: product });
          toast("Opened saved guide");
          return;
        }
      } catch (e) {
        if (isAbort(e)) return;
      } finally {
        if (!c && controller.current === own) controller.current = null;
      }
    }
    setFlow({ kind: "confirm", product, hasOthers });
    setView("flow");
  }

  // ------------------------------------------------------------ 1 → 2: identify

  async function startSearch(q: string) {
    q = q.trim();
    if (!q) return;
    setQuery(q);
    setElapsed(0);
    setFlow({ kind: "identifying", status: "Starting" });
    setView("flow");
    window.scrollTo(0, 0);
    const c = newController();
    const h = await healthP.current;
    try {
      const res = await api.identify(q, h.live, {
        signal: c.signal,
        onProgress: (p) =>
          setFlow({
            kind: "identifying",
            status: p.label + (p.status === "running" ? "…" : ""),
          }),
      });
      const cands = (res.candidates || [])
        .filter((x) => x && x.name)
        .slice(0, 3);
      setCandidates(cands);
      if (res.status === "demo_only") setFlow({ kind: "demo-only" });
      else if (!cands.length || res.status === "not_found")
        setFlow({ kind: "not-found" });
      else if (res.status === "ambiguous" && cands.length > 1)
        setFlow({
          kind: "candidates",
          title: `Which “${q}” do you mean?`,
          footer: "None of these?",
        });
      else await confirmOrOpen(cands[0], cands.length > 1, c);
    } catch (e) {
      if (isAbort(e)) return;
      setFlow({
        kind: "identify-error",
        message: e instanceof Error ? e.message : String(e),
      });
    } finally {
      if (controller.current === c) controller.current = null;
    }
  }

  async function pickProvider(p: Product) {
    const h = await healthP.current;
    // Demo mode can only research the bundled Notion sample: let the mock lookup explain that.
    if (!h.live && p.name !== "Notion") return startSearch(p.name);
    cancelRun();
    setQuery(p.name);
    setCandidates([p]);
    setElapsed(0);
    window.scrollTo(0, 0);
    await confirmOrOpen(p, false);
  }

  function refine() {
    setPlaceholder("Try the product's website, e.g. mercury.com");
    setFocusKey((k) => k + 1);
    setView("search");
  }

  // ------------------------------------------------------------ 3: research

  async function startResearch(
    product: Product,
    refresh = false,
    notes = "",
    skipCheck = false,
  ) {
    const c = newController();
    setFlow({
      kind: "researching",
      product,
      events: [],
      error: null,
      done: false,
      notes,
      noOAuth: null,
      draft: null,
    });
    setView("flow");
    window.scrollTo(0, 0);
    const h = await healthP.current;
    const onProgress = (p: ProgressEvent) =>
      setFlow((f) => {
        if (f.kind !== "researching") return f;
        const i = f.events.findIndex((x) => x.id === p.id);
        const events =
          i === -1
            ? [...f.events, p]
            : f.events.map((x, k) => (k === i ? p : x));
        return { ...f, events };
      });
    try {
      // First: can this product connect over OAuth at all? A refresh already has a guide, so it skips this.
      if (!refresh && !skipCheck) {
        const check = await api.checkOAuth(product, h.live, {
          signal: c.signal,
          onProgress,
        });
        if (check.status === "no") {
          setFlow((f) =>
            f.kind === "researching" ? { ...f, noOAuth: check } : f,
          );
          return;
        }
      }
      const saved = await api.research(product, h.live, {
        signal: c.signal,
        onProgress,
        onPartial: (draft) =>
          setFlow((f) => (f.kind === "researching" ? { ...f, draft } : f)),
        refresh,
        notes,
      });
      setFlow((f) => (f.kind === "researching" ? { ...f, done: true } : f));
      openResult(saved, { isSample: !h.live, fallback: product, keepScroll: true });
      if (saved.id) refreshRecent();
    } catch (e) {
      if (isAbort(e)) return;
      setFlow((f) =>
        f.kind === "researching"
          ? { ...f, error: e instanceof Error ? e.message : String(e) }
          : f,
      );
    } finally {
      if (controller.current === c) controller.current = null;
    }
  }

  async function share() {
    if (!result) return;
    let url: string;
    if (result.id) url = `${location.origin}/g/${result.id}`;
    else {
      const token = await encodeGuide({
        v: 1,
        sample: result.isSample,
        guide: result.guide,
      });
      url = `${location.origin}/#g=${token}`;
      history.replaceState(null, "", `/#g=${token}`);
    }
    await copyText(url);
    toast("Share link copied");
  }

  // ------------------------------------------------------------ flow screen

  function renderFlow() {
    if (flow.kind === "confirm") {
      const f = flow;
      return (
        <section className="view view--chat" aria-labelledby="flow-title">
          <button className="back-link" type="button" onClick={() => goHome()}>
            <I.Back />
            New search
          </button>
          <Confirm
            product={f.product}
            hasOthers={f.hasOthers}
            onConfirm={(notes) => startResearch(f.product, false, notes)}
            onOthers={() =>
              setFlow({
                kind: "candidates",
                title: `Which “${query}” do you mean?`,
                footer: "Still not right?",
              })
            }
            onAnother={() => goHome()}
          />
        </section>
      );
    }
    let title = STAGES[1];
    let stage = 1;
    let frameState: FrameState = "idle";
    let productName = query;
    let body: React.ReactNode = null;
    let pages = 0;
    let pagesSub = "official docs first";
    let allDone = false;

    switch (flow.kind) {
      case "identifying":
        frameState = "busy";
        body = <Identifying query={query} status={flow.status} />;
        break;
      case "identify-error":
        frameState = "error";
        body = (
          <ErrorBlock
            message={flow.message}
            label="Try again"
            onRetry={() => startSearch(query)}
          />
        );
        break;
      case "demo-only":
        title = "Demo mode";
        body = (
          <DemoOnly
            query={query}
            health={health}
            onSample={() => startResearch(api.SAMPLE_PRODUCT)}
            onHome={() => goHome()}
          />
        );
        break;
      case "not-found":
        title = "No match found";
        body = <NotFound query={query} onRefine={refine} />;
        break;
      case "candidates":
        title = flow.title;
        body = (
          <Candidates
            candidates={candidates}
            footer={flow.footer}
            onPick={(p) => confirmOrOpen(p, false)}
            onRefine={refine}
          />
        );
        break;
      case "researching": {
        productName = flow.product.name;
        stage = Math.max(2, ...flow.events.map((e) => stageFor(e.id)));
        title = flow.noOAuth
          ? "No OAuth found"
          : flow.error
            ? "Research stopped"
            : STAGES[stage];
        frameState = flow.error
          ? "error"
          : flow.done || flow.noOAuth
            ? "idle"
            : "busy";
        allDone = flow.done;
        const st = researchStats(flow.events);
        pages = st.pages;
        pagesSub = st.pagesSub;
        body = (
          <Researching
            product={flow.product}
            events={flow.events}
            error={flow.error}
            noOAuth={flow.noOAuth}
            draft={flow.draft}
            onRetry={() => startResearch(flow.product, false, flow.notes)}
            onAnyway={() => startResearch(flow.product, false, flow.notes, true)}
            onCancel={() => {
              cancelRun();
              setElapsed(0);
              setFlow({
                kind: "confirm",
                product: flow.product,
                hasOthers: candidates.length > 1,
              });
            }}
          />
        );
      }
    }

    return (
      <FlowShell
        key={flow.kind === "researching" ? "r" : "f"}
        title={title}
        stage={stage}
        frameState={frameState}
        productName={productName}
        live={live}
        pages={pages}
        pagesSub={pagesSub}
        elapsed={fmtTime(elapsed)}
        allDone={allDone}
        onHome={() => goHome()}
      >
        {body}
      </FlowShell>
    );
  }

  const openSaved = async (id: string) => {
    try {
      openResult(await api.getGuide(id));
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not open that guide");
    }
  };

  return (
    <>
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <Topbar onHome={() => goHome()} onGuides={() => openGuides()} />
      <main id="main" tabIndex={-1}>
        <SearchView
          hidden={view !== "search"}
          placeholder={placeholder}
          focusKey={focusKey}
          recent={recent}
          onSearch={startSearch}
          onPick={pickProvider}
          onGuides={() => openGuides()}
          onOpenSaved={openSaved}
        />
        {view === "guides" && (
          <GuidesView
            onHome={() => goHome()}
            onOpenSaved={openSaved}
          />
        )}
        {/* The guide page is used from the first draft on: the live draft and the finished guide render in the
            same place, so the switch keeps scroll position and checked steps. */}
        {view === "result" && result ? (
          <ResultView
            key="guide"
            guide={result.guide}
            guideId={result.id}
            live={live}
            isSample={result.isSample}
            savedAt={result.savedAt}
            cached={result.cached}
            onShare={share}
            onHome={() => goHome()}
            onRefresh={
              live && result.id
                ? () => startResearch(result.guide.product, true)
                : null
            }
          />
        ) : view === "flow" && draftGuide && flow.kind === "researching" ? (
          <ResultView
            key="guide"
            guide={draftGuide}
            isSample={false}
            savedAt={null}
            cached={false}
            onShare={share}
            onHome={() => goHome()}
            onRefresh={null}
            writingBar={
              <WritingBar
                events={flow.events}
                onCancel={() => {
                  cancelRun();
                  setElapsed(0);
                  setFlow({ kind: "confirm", product: flow.product, hasOthers: candidates.length > 1 });
                }}
              />
            }
          />
        ) : view === "flow" ? (
          renderFlow()
        ) : null}
      </main>
      <footer className="footer">
        <p>
          Hackier researches public sources and can be wrong. Always confirm
          requirements on the provider's own pages before you submit.
        </p>
        <AsciiField level={1} height={264} interactive className="ascii-field--footer" />
      </footer>
    </>
  );
}
