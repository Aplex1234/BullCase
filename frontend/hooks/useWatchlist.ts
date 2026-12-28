"use client";

import { useCallback, useEffect, useState } from "react";

import { parseWatchlist, toggleWatched, WATCHLIST_KEY, type WatchedCompany } from "../lib/watchlist";

/** Watched companies, kept in this browser. */
export function useWatchlist() {
  const [companies, setCompanies] = useState<WatchedCompany[]>([]);

  useEffect(() => {
    const load = () => {
      try {
        setCompanies(parseWatchlist(window.localStorage.getItem(WATCHLIST_KEY)));
      } catch {
        // Blocked storage leaves an in-memory list for this visit.
      }
    };
    load();
    const sync = (event: StorageEvent) => { if (event.key === WATCHLIST_KEY) load(); };
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, []);

  const toggle = useCallback((company: WatchedCompany) => {
    setCompanies((current) => {
      const next = toggleWatched(current, company);
      try {
        window.localStorage.setItem(WATCHLIST_KEY, JSON.stringify(next));
      } catch {
        // See above.
      }
      return next;
    });
  }, []);

  return { companies, toggle };
}

export type WatchlistController = ReturnType<typeof useWatchlist>;
