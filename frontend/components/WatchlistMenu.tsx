"use client";

import Close from "@carbon/icons-react/es/Close.js";
import Star from "@carbon/icons-react/es/Star.js";
import StarFilled from "@carbon/icons-react/es/StarFilled.js";
import { useEffect, useRef } from "react";

import type { WatchlistController } from "../hooks/useWatchlist";
import { CompanyLogo } from "./CompanyLogo";

export function WatchlistMenu({ watchlist, onSelectCompany }: {
  watchlist: WatchlistController;
  onSelectCompany: (ticker: string) => void;
}) {
  const menu = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    const dismiss = (event: Event) => {
      const element = menu.current;
      if (!element?.open) return;
      if (event instanceof KeyboardEvent) {
        if (event.key !== "Escape") return;
        element.open = false;
        element.querySelector("summary")?.focus();
      } else if (!event.composedPath().includes(element)) element.open = false;
    };
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("keydown", dismiss);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("keydown", dismiss);
    };
  }, []);

  return (
    <details className="watch-menu" ref={menu}>
      <summary>
        <StarFilled size={18} aria-hidden="true" />
        <span>Watchlist</span>
        {watchlist.companies.length > 0 && <b>{watchlist.companies.length}</b>}
      </summary>
      <div className="watch-panel">
        {watchlist.companies.length ? (
          <ul>
            {watchlist.companies.map((company) => (
              <li key={company.ticker}>
                <button type="button" className="watch-open" onClick={() => {
                  if (menu.current) menu.current.open = false;
                  onSelectCompany(company.ticker);
                }}>
                  <CompanyLogo ticker={company.ticker} name={company.name} size="sm" alt="" />
                  <span><strong>{company.name}</strong><small>{company.ticker}</small></span>
                </button>
                <button type="button" className="icon-button" aria-label={`Stop watching ${company.name}`} onClick={() => watchlist.toggle(company)}>
                  <Close size={16} aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        ) : <p>Nothing here yet. Open a company and choose Watch to keep it handy. Your list stays in this browser.</p>}
      </div>
    </details>
  );
}

export function WatchButton({ ticker, name, watchlist }: { ticker: string; name: string; watchlist: WatchlistController }) {
  const watched = watchlist.companies.some((item) => item.ticker === ticker);
  return (
    <button type="button" className="quiet-button" aria-pressed={watched} onClick={() => watchlist.toggle({ ticker, name })}>
      {watched ? <StarFilled size={16} aria-hidden="true" /> : <Star size={16} aria-hidden="true" />}
      {watched ? "Watching" : "Watch"}
    </button>
  );
}
