"use client";

import Moon from "@carbon/icons-react/es/Moon.js";
import Sun from "@carbon/icons-react/es/Sun.js";
import Link from "next/link";
import { useRef, type MouseEvent } from "react";

import type { SecuritySearchController } from "@/hooks/useSecuritySearch";
import type { TerminalTheme } from "@/hooks/useTerminalTheme";
import type { WatchlistController } from "../hooks/useWatchlist";
import { CompanySearch } from "./CompanySearch";
import type { EasterEggMode } from "./TerminalEasterEgg";
import { WatchlistMenu } from "./WatchlistMenu";

export function TerminalHeader({
  theme,
  search,
  watchlist,
  onHome,
  onToggleTheme,
  onSelectCompany,
  onEasterEgg,
}: {
  theme: TerminalTheme;
  search: SecuritySearchController | null;
  watchlist: WatchlistController;
  onHome: () => void;
  onToggleTheme: () => void;
  onSelectCompany: (ticker: string) => void;
  onEasterEgg: (mode: EasterEggMode) => void;
}) {
  const logoClicks = useRef<number[]>([]);

  function handleLogoClick(event: MouseEvent<HTMLAnchorElement>) {
    if (event.metaKey || event.ctrlKey || event.shiftKey) return;
    event.preventDefault();
    onHome();
    // Five quick clicks on the logo open the market party.
    const now = performance.now();
    logoClicks.current = event.detail === 0 ? [] : [...logoClicks.current.filter((time) => now - time < 1100), now];
    if (logoClicks.current.length >= 5) {
      logoClicks.current = [];
      onEasterEgg("market");
    }
  }

  return (
    <header className="topbar">
      <div className="wrap topbar-inner">
        <Link href="/" className="wordmark" aria-label="BullCase home" onClick={handleLogoClick}>Bull<span>Case</span></Link>
        {search ? <CompanySearch search={search} variant="bar" /> : <span className="topbar-gap" />}
        <div className="topbar-actions">
          <WatchlistMenu watchlist={watchlist} onSelectCompany={onSelectCompany} />
          <button
            type="button"
            className="icon-button"
            aria-label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
            title={theme === "dark" ? "Light theme" : "Dark theme"}
            onClick={onToggleTheme}
          >
            {theme === "dark" ? <Sun size={20} aria-hidden="true" /> : <Moon size={20} aria-hidden="true" />}
          </button>
        </div>
      </div>
    </header>
  );
}
