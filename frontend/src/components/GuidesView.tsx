import { useState } from "react";
import { GUIDES, TIERS, type PrebuiltGuide } from "../data/guides";
import type { Product } from "../lib/types";
import { Logo } from "./common";
import * as I from "./Icons";

interface Props {
  onPick: (product: Product) => void;
  onHome: () => void;
}

// /guides: pick one pre-built guide, then continue into the normal confirm → research flow.
export function GuidesView({ onPick, onHome }: Props) {
  const [selected, setSelected] = useState<PrebuiltGuide | null>(null);

  return (
    <section className="view view--guides" aria-labelledby="guides-title">
      <button className="back-link" type="button" onClick={onHome}>
        <I.Back />
        Home
      </button>
      <header className="guides__head">
        <h1 id="guides-title" className="guides__title">
          Pre-built guides
        </h1>
        <p className="guides__sub">Pick one provider to start.</p>
      </header>

      <div role="radiogroup" aria-labelledby="guides-title">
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
