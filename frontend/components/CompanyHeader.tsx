"use client";

import Renew from "@carbon/icons-react/es/Renew.js";
import { useRef } from "react";

import type { RefreshStatus } from "@/hooks/useCompanyAnalysis";
import { changeTone, formatFreshnessTime, money, signedPercent } from "@/lib/format";
import type { Analysis } from "@/lib/types";
import type { WatchlistController } from "../hooks/useWatchlist";
import { CompanyLogo } from "./CompanyLogo";
import { WatchButton } from "./WatchlistMenu";

export function CompanyHeader({
  analysis,
  refreshing,
  refreshStatus,
  watchlist,
  onRefresh,
  onGmeEasterEgg,
}: {
  analysis: Analysis;
  refreshing: boolean;
  refreshStatus: RefreshStatus | null;
  watchlist: WatchlistController;
  onRefresh: () => void;
  onGmeEasterEgg: () => void;
}) {
  const { company, quote } = analysis;
  const gmeClicks = useRef<number[]>([]);
  const logo = <CompanyLogo ticker={company.ticker} name={company.name} size="lg" priority alt="" />;

  function handleGmeLogoClick() {
    const now = performance.now();
    gmeClicks.current = [...gmeClicks.current.filter((time) => now - time < 2800), now];
    if (gmeClicks.current.length < 3) return;
    gmeClicks.current = [];
    onGmeEasterEgg();
  }

  return (
    <header className="company-header">
      <div className="wrap company-header-inner">
        {company.ticker === "GME"
          ? <button type="button" className="logo-button" aria-label="GameStop logo" onClick={handleGmeLogoClick}>{logo}</button>
          : logo}
        <div className="company-name">
          <h1>{company.name}</h1>
          <p>
            <b>{company.ticker}</b> {[company.exchange, company.industry ?? company.sector].filter(Boolean).join(", ") || "SEC reporting company"}
          </p>
        </div>
        <div className="company-actions">
          <span className="refresh-status" role="status">{refreshStatus?.message}</span>
          <WatchButton ticker={company.ticker} name={company.name} watchlist={watchlist} />
          <button type="button" className="icon-button" disabled={refreshing} onClick={onRefresh} aria-label={refreshing ? "Refreshing" : "Refresh"} title="Refresh">
            <Renew size={18} aria-hidden="true" className={refreshing ? "spin" : undefined} />
          </button>
        </div>
        <div className="company-quote">
          <strong>{money(quote.price)}</strong>
          {quote.change != null && quote.change_percent != null && (
            <span className={`change ${changeTone(quote.change)}`}>
              {quote.change > 0 ? "+" : quote.change < 0 ? "\u2212" : ""}{money(Math.abs(quote.change))} ({signedPercent(quote.change_percent)}) today
            </span>
          )}
          <small>Delayed, {formatFreshnessTime(quote.as_of)}</small>
        </div>
      </div>
    </header>
  );
}
