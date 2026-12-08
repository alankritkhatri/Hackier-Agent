import { useEffect, useState } from "react";
import * as api from "../lib/api";
import type { GuideListItem } from "../lib/types";
import { Logo } from "./common";
import * as I from "./Icons";

interface Props {
  onHome: () => void;
  /** Open a saved guide by id. */
  onOpenSaved: (id: string) => void;
}

const LEVELS = ["Trivial", "Easy", "Moderate", "Hard", "Very hard"];

// /guides: every guide anyone has created (latest per provider).
export function GuidesView({ onHome, onOpenSaved }: Props) {
  const [saved, setSaved] = useState<GuideListItem[]>(
    () => api.cachedGuides(api.SAVED_LIMIT) ?? [],
  );

  // Fetched on every visit, so a guide created a moment ago is listed.
  useEffect(() => {
    let alive = true;
    api.listGuides(api.SAVED_LIMIT).then((items) => alive && setSaved(items));
    return () => {
      alive = false;
    };
  }, []);

  return (
    <section className="view view--guides" aria-labelledby="guides-title">
      <button className="back-link" type="button" onClick={onHome}>
        <I.Back />
        Home
      </button>
      <header className="guides__head">
        <h1 id="guides-title" className="guides__title">
          Guides
        </h1>
        <p className="guides__sub">Open a saved guide.</p>
      </header>

      {saved.length > 0 && (
        <section className="guides__tier" aria-labelledby="saved-title">
          <h2 className="guides__group" id="saved-title">
            Saved guides
            <span className="guides__tier-sub">
              {saved.length} · created by anyone, open to all
            </span>
          </h2>
          <div className="guides__grid" role="list">
            {saved.map((g) => (
              <div role="listitem" key={g.id}>
                <button
                  type="button"
                  className="guide-card"
                  onClick={() => onOpenSaved(g.id)}
                  title={`Researched ${new Date(g.created_at).toLocaleDateString()}`}
                >
                  <Logo product={g.product} size="logo--sm" />
                  <span className="guide-card__id">
                    <span className="guide-card__name">{g.product.name}</span>
                    <span className="guide-card__meta">
                      {LEVELS[g.difficulty] ?? ""} · {g.steps} steps ·{" "}
                      {new Date(g.created_at).toLocaleDateString()}
                    </span>
                  </span>
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

    </section>
  );
}
