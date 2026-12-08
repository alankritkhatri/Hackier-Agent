import { useEffect, useState } from "react";
import { GUIDES, TIERS, type PrebuiltGuide } from "../data/guides";
import * as api from "../lib/api";
import type { GuideListItem, Product } from "../lib/types";
import { Logo } from "./common";
import * as I from "./Icons";

interface Props {
  onPick: (product: Product) => void;
  onHome: () => void;
  /** Open a saved guide by id. */
  onOpenSaved: (id: string) => void;
}

const LEVELS = ["Trivial", "Easy", "Moderate", "Hard", "Very hard"];

// /guides: every guide anyone has created (latest per provider), then the pre-built list,
// which continues into the normal confirm → research flow.
export function GuidesView({ onPick, onHome, onOpenSaved }: Props) {
  const [selected, setSelected] = useState<PrebuiltGuide | null>(null);
  const [saved, setSaved] = useState<GuideListItem[]>([]);

  // Fetched on every visit, so a guide created a moment ago is listed.
  useEffect(() => {
    let alive = true;
    api.listGuides(50).then((items) => alive && setSaved(items));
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
        <p className="guides__sub">Open a saved guide, or pick a provider to research.</p>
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

      <h2 className="guides__group" id="prebuilt-title">
        Pre-built guides
      </h2>

      <div role="radiogroup" aria-labelledby="prebuilt-title">
        {TIERS.map((tier) => (
          <section
            key={tier.id}
            className="guides__tier"
            aria-labelledby={`tier-${tier.id}`}
          >
            <h2 className="sec__label" id={`tier-${tier.id}`}>
              <span className={`tier-dot tier-dot--${tier.id}`} aria-hidden="true" />
              {tier.title}
              <span className="guides__tier-sub">{tier.sub}</span>
            </h2>
            <div className="guides__grid">
              {GUIDES[tier.id].map((g) => {
                const on = selected?.label === g.label;
                return (
                  <button
                    key={g.label}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    className={`guide-card${on ? " is-on" : ""}`}
                    onClick={() => setSelected(g)}
                    onDoubleClick={() => onPick(g.product)}
                  >
                    <Logo product={g.product} size="logo--sm" />
                    <span className="guide-card__id">
                      <span className="guide-card__name">{g.label}</span>
                      {g.covers && (
                        <span className="guide-card__meta">{g.covers}</span>
                      )}
                      {g.note && (
                        <span className="guide-card__note">{g.note}</span>
                      )}
                    </span>
                    <span className="guide-card__check" aria-hidden="true" />
                  </button>
                );
              })}
            </div>
          </section>
        ))}
      </div>

      <div className="guides__bar" aria-live="polite">
        <span className="guides__picked">
          {selected ? (
            <>
              Selected: <strong>{selected.label}</strong>
            </>
          ) : (
            "No provider selected"
          )}
        </span>
        <button
          className="btn btn--primary"
          type="button"
          disabled={!selected}
          onClick={() => selected && onPick(selected.product)}
        >
          Continue
          <I.Arrow />
        </button>
      </div>
    </section>
  );
}
