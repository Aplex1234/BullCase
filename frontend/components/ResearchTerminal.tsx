"use client";

import { lazy, Suspense, useCallback, useEffect, useState } from "react";

import { useSecuritySearch } from "@/hooks/useSecuritySearch";
import { useTerminalTheme } from "@/hooks/useTerminalTheme";
import type { Analysis, AnalysisSection } from "@/lib/types";
import { useWatchlist } from "../hooks/useWatchlist";
import { companyPath, parseRoute, type AppRoute } from "../lib/routes";
import { CompanyWorkspace } from "./CompanyWorkspace";
import { HomeView } from "./HomeView";
import type { EasterEggMode } from "./TerminalEasterEgg";
import { TerminalHeader } from "./TerminalHeader";

const TerminalEasterEgg = lazy(() => import("./TerminalEasterEgg").then((module) => ({ default: module.TerminalEasterEgg })));

export type TerminalPage = AnalysisSection;

export function ResearchTerminal({
  initialRoute = { ticker: null, page: "overview" },
  initialAnalysis = null,
}: {
  initialRoute?: AppRoute;
  initialAnalysis?: Analysis | null;
}) {
  const [route, setRoute] = useState<AppRoute>(initialRoute);
  const [easterEgg, setEasterEgg] = useState<{ mode: EasterEggMode; run: number } | null>(null);
  const { theme, toggleTheme } = useTerminalTheme();
  const watchlist = useWatchlist();

  const go = useCallback((next: AppRoute) => {
    const path = next.ticker ? companyPath(next.ticker, next.page) : "/";
    if (window.location.pathname !== path) window.history.pushState(null, "", path);
    setRoute(next);
    window.scrollTo({ top: 0 });
  }, []);
  const openCompany = useCallback((ticker: string) => go({ ticker, page: "overview" }), [go]);
  const goHome = useCallback(() => go({ ticker: null, page: "overview" }), [go]);
  const search = useSecuritySearch(route.ticker ?? "", openCompany);

  useEffect(() => {
    const onPopState = () => setRoute(parseRoute(window.location.pathname));
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  const dismissEasterEgg = useCallback(() => setEasterEgg(null), []);

  return (
    <div className="app">
      <a className="skip-link" href="#main-content">Skip to main content</a>
      <TerminalHeader
        theme={theme}
        search={route.ticker ? search : null}
        watchlist={watchlist}
        onHome={goHome}
        onToggleTheme={toggleTheme}
        onSelectCompany={openCompany}
        onEasterEgg={(mode) => setEasterEgg({ mode, run: Date.now() })}
      />
      {easterEgg && <Suspense fallback={null}><TerminalEasterEgg key={easterEgg.run} mode={easterEgg.mode} onDone={dismissEasterEgg} /></Suspense>}
      <main id="main-content">
        {route.ticker ? (
          <CompanyWorkspace
            key={route.ticker}
            ticker={route.ticker}
            page={route.page}
            initialAnalysis={initialAnalysis?.company.ticker === route.ticker ? initialAnalysis : null}
            watchlist={watchlist}
            rememberSecurity={search.rememberSecurity}
            onSelectPage={(page) => go({ ticker: route.ticker, page })}
            onSelectCompany={openCompany}
            onGmeEasterEgg={() => setEasterEgg({ mode: "gme", run: Date.now() })}
          />
        ) : (
          <HomeView search={search} watchlist={watchlist} onSelectCompany={openCompany} />
        )}
      </main>
      <footer className="site-foot">
        <p>Research software. Not investment advice.</p>
        <p>Figures come from SEC filings and delayed market data. <a href="/privacy">Privacy</a></p>
      </footer>
    </div>
  );
}
