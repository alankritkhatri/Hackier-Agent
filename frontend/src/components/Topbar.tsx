import { useState } from "react";

export function Topbar({
  onHome,
  onGuides,
}: {
  onHome: () => void;
  onGuides: () => void;
}) {
  const [theme, setTheme] = useState(
    () => document.documentElement.dataset.theme || "dark",
  );
  const toggle = () => {
    const next = theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    localStorage.setItem("hackier-theme", next);
    setTheme(next);
  };

  return (
    <header className="topbar">
      <div className="topbar__inner">
        <a
          className="brand"
          href="/"
          aria-label="Hackier home"
          onClick={(e) => {
            e.preventDefault();
            onHome();
          }}
        >
          {/* One image: the logo's H plus "ACKIER" built the same way (assets/make_wordmark.py). Screen readers get "Hackier" from the link's label. */}
          <span className="brand__wordmark" aria-hidden="true" />
        </a>
        <div className="topbar__right">
          <a
            className="topbar__link"
            href="/guides"
            onClick={(e) => {
              e.preventDefault();
              onGuides();
            }}
          >
            Guides
          </a>
          <button
            className="icon-btn"
            type="button"
            aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} theme`}
            onClick={toggle}
          >
            <svg
              className="i-sun"
              viewBox="0 0 24 24"
              width="18"
              height="18"
              aria-hidden="true"
            >
              <circle
                cx="12"
                cy="12"
                r="4"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
              />
              <path
                d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
              />
            </svg>
            <svg
              className="i-moon"
              viewBox="0 0 24 24"
              width="18"
              height="18"
              aria-hidden="true"
            >
              <path
                d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinejoin="round"
              />
            </svg>
          </button>
        </div>
      </div>
    </header>
  );
}
