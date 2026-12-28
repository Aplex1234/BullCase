"use client";

import { useEffect, useRef } from "react";
import Search from "@carbon/icons-react/es/Search.js";

import type { SecuritySearchController } from "@/hooks/useSecuritySearch";
import { CompanyLogo } from "./CompanyLogo";

export function CompanySearch({ search, variant }: { search: SecuritySearchController; variant: "hero" | "bar" }) {
  const input = useRef<HTMLInputElement>(null);

  // Ready to type on a computer, without popping up the keyboard on a phone.
  useEffect(() => {
    if (variant === "hero" && window.matchMedia("(pointer: fine)").matches) input.current?.focus({ preventScroll: true });
  }, [variant]);

  return (
    <div className={`search search-${variant}`}>
      <label className="visually-hidden" htmlFor="ticker-search">Ticker or company name</label>
      <form role="search" onSubmit={search.submit}>
        <div className="search-field">
          {variant === "bar" && <Search size={18} aria-hidden="true" />}
          <input
            type="text"
            id="ticker-search"
            ref={input}
            enterKeyHint="search"
            spellCheck={false}
            placeholder={variant === "hero" ? "a company…" : "Search another company"}
            value={search.input}
            role="combobox"
            aria-autocomplete="list"
            aria-controls="security-search-results"
            aria-expanded={search.open}
            aria-activedescendant={search.open && search.highlightedIndex >= 0
              ? `security-result-${search.highlightedIndex}`
              : undefined}
            autoComplete="off"
            onPointerDown={() => {
              search.setOpen(true);
              search.setHighlightedIndex(search.options.length ? 0 : -1);
            }}
            onBlur={() => window.setTimeout(search.close, 120)}
            onChange={(event) => search.changeInput(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "ArrowDown" && search.options.length) {
                event.preventDefault();
                search.setOpen(true);
                search.setHighlightedIndex((search.highlightedIndex + 1) % search.options.length);
              } else if (event.key === "ArrowUp" && search.options.length) {
                event.preventDefault();
                search.setOpen(true);
                search.setHighlightedIndex(search.highlightedIndex <= 0
                  ? search.options.length - 1
                  : search.highlightedIndex - 1);
              } else if (event.key === "Escape") {
                search.close();
              }
            }}
          />
          {variant === "hero" && <span className="search-mark" aria-hidden="true">?</span>}
          {search.open && (search.options.length > 0 || search.input.trim()) && (
            <div id="security-search-results" className="search-results" role="listbox" aria-label="Security search suggestions">
              {search.results.length > 0 && (
                <div className="search-group-label" role="presentation">Matching companies</div>
              )}
              {search.results.map((result, index) => (
                <button
                  id={`security-result-${index}`}
                  key={result.listing_id}
                  type="button"
                  role="option"
                  aria-selected={index === search.highlightedIndex}
                  className={index === search.highlightedIndex ? "is-highlighted" : ""}
                  onMouseDown={(event) => event.preventDefault()}
                  onMouseEnter={() => search.setHighlightedIndex(index)}
                  onClick={() => search.selectSecurity(result)}
                >
                  <CompanyLogo ticker={result.ticker} name={result.name} size="sm" alt="" />
                  <strong>{result.ticker}</strong>
                  <span>{result.name}</span>
                  <small>{result.exchange === "Unknown" ? "" : result.exchange}</small>
                </button>
              ))}
              {search.uniqueRecent.length > 0 && (
                <div className="search-group-label" role="presentation">Recently searched</div>
              )}
              {search.uniqueRecent.map((result, index) => {
                const optionIndex = search.results.length + index;
                return (
                  <button
                    id={`security-result-${optionIndex}`}
                    key={`recent-${result.ticker}`}
                    type="button"
                    role="option"
                    aria-selected={optionIndex === search.highlightedIndex}
                    className={optionIndex === search.highlightedIndex ? "is-highlighted" : ""}
                    onMouseDown={(event) => event.preventDefault()}
                    onMouseEnter={() => search.setHighlightedIndex(optionIndex)}
                    onClick={() => search.selectSecurity(result)}
                  >
                    <CompanyLogo ticker={result.ticker} name={result.name} size="sm" alt="" />
                    <strong>{result.ticker}</strong>
                    <span>{result.name}</span>
                    <small>{result.exchange === "Unknown" ? "" : result.exchange}</small>
                  </button>
                );
              })}
              {search.searchError && <p role="alert">{search.searchError}</p>}
              {!search.searching && !search.searchError && search.options.length === 0 && (
                <p>No SEC-reporting company matches that. Try the ticker.</p>
              )}
            </div>
          )}
          <span className={variant === "hero" ? "search-status" : "visually-hidden"} aria-live="polite">
            {search.submitting
              ? "Finding company…"
              : search.searching
                ? "Searching…"
              : search.searchError ?? (search.results.length ? `${search.results.length} matches` : "")}
          </span>
        </div>
        <button type="submit" className={variant === "hero" ? "button" : "visually-hidden"}>Analyze</button>
      </form>
    </div>
  );
}
