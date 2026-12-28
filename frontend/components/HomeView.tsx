"use client";

import { useEffect, useState, type MouseEvent } from "react";

import type { SecuritySearchController } from "@/hooks/useSecuritySearch";
import { fetchMarketOverview } from "@/lib/api";
import { changeTone, money, signedPercent } from "@/lib/format";
import type { MarketIndex, MarketMover, MarketOverview } from "@/lib/types";
import type { WatchlistController } from "../hooks/useWatchlist";
import { companyPath } from "../lib/routes";
import { CompanyLogo } from "./CompanyLogo";
import { CompanySearch } from "./CompanySearch";
import { Sparkline } from "./Sparkline";

const STARTERS = [
  { ticker: "AAPL", name: "Apple" },
  { ticker: "MSFT", name: "Microsoft" },
  { ticker: "COST", name: "Costco" },
  { ticker: "KO", name: "Coca-Cola" },
  { ticker: "NFLX", name: "Netflix" },
  { ticker: "GOOGL", name: "Google" },
];

const MOVER_LISTS = [
  { key: "gainers", label: "Up most today" },
  { key: "losers", label: "Down most today" },
  { key: "actives", label: "Most traded" },
] as const;

export function HomeView({ search, watchlist, onSelectCompany }: {
  search: SecuritySearchController;
  watchlist: WatchlistController;
  onSelectCompany: (ticker: string) => void;
}) {
  const [market, setMarket] = useState<MarketOverview | null>(null);
  const [marketError, setMarketError] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    const load = () => fetchMarketOverview(controller.signal)
      .then((value) => { setMarket(value); setMarketError(false); })
      .catch(() => { if (!controller.signal.aborted) setMarketError(true); });
    void load();
    const timer = window.setInterval(() => { if (!document.hidden) void load(); }, 60_000);
    return () => { controller.abort(); window.clearInterval(timer); };
  }, []);

  const saved = watchlist.companies.length
    ? { label: "Your watchlist", companies: watchlist.companies.slice(0, 8) }
    : search.uniqueRecent.length
      ? { label: "Pick up where you left off", companies: search.uniqueRecent }
      : { label: "Popular companies", companies: STARTERS };

  return (
    <>
      <section className="hero">
        <div className="wrap">
          <h1 id="hero-title">What&rsquo;s the bull case?</h1>
          <CompanySearch search={search} variant="hero" />
          <div className="starter-row">
            <h2 className="visually-hidden">{saved.label}</h2>
            <ul>
              {saved.companies.map((company) => (
                <li key={company.ticker}>
                  <CompanyLink ticker={company.ticker} onSelect={onSelectCompany} className="starter">
                    <CompanyLogo ticker={company.ticker} name={company.name} size="xs" alt="" />
                    {shortName(company.name)}
                  </CompanyLink>
                </li>
              ))}
            </ul>
          </div>
        </div>
        <HeroChart index={market?.indices.find((item) => item.symbol === "^GSPC")} />
      </section>

      <section className="wrap market" aria-labelledby="market-title">
        <div className="section-heading">
          <h2 id="market-title">Today&rsquo;s market</h2>
        </div>
        {!market && marketError && <p className="quiet-message">Market data isn&rsquo;t loading right now. Company search still works.</p>}
        {!market && !marketError && <div className="market-loading" role="status" aria-label="Loading market data" />}
        {market && (
          <>
            <ul className="index-strip">
              {market.indices.filter((index) => index.symbol !== "^GSPC").map((index) => <IndexTile key={index.symbol} index={index} />)}
            </ul>
            <div className="mover-grid">
              {MOVER_LISTS.map((list) => market.movers[list.key].length > 0 && (
                <section key={list.key} aria-labelledby={`movers-${list.key}`}>
                  <h3 id={`movers-${list.key}`}>{list.label}</h3>
                  <ul>
                    {market.movers[list.key].slice(0, 5).map((mover) => <MoverRow key={mover.ticker} mover={mover} onSelect={onSelectCompany} />)}
                  </ul>
                </section>
              ))}
            </div>
          </>
        )}
      </section>
    </>
  );
}

/** Today's S&P 500, drawn across the foot of the hero. */
function HeroChart({ index }: { index: MarketIndex | undefined }) {
  if (!index || index.points.length < 2) return null;
  const low = Math.min(...index.points);
  const range = Math.max(...index.points) - low || 1;
  const line = index.points
    .map((value, position) => `${((position / (index.points.length - 1)) * 1000).toFixed(1)},${(82 - ((value - low) / range) * 72).toFixed(1)}`)
    .join(" ");
  return (
    <div className="hero-chart">
      <svg viewBox="0 0 1000 130" preserveAspectRatio="none" aria-hidden="true">
        <polygon points={`0,130 ${line} 1000,130`} />
        <polyline points={line} vectorEffect="non-scaling-stroke" />
      </svg>
      <p>{index.name} today<b>{index.price.toLocaleString("en-US", { maximumFractionDigits: 2 })}</b>{signedPercent(index.change_percent)}</p>
    </div>
  );
}

function IndexTile({ index }: { index: MarketIndex }) {
  const isYield = index.symbol === "^TNX";
  return (
    <li>
      <span className="index-name">{index.name}</span>
      <strong>{index.price.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}{isYield ? "%" : ""}</strong>
      <span className={`change ${changeTone(index.change)}`}>{signedPercent(index.change_percent)}</span>
      <Sparkline points={index.points} tone={changeTone(index.change)} />
    </li>
  );
}

function MoverRow({ mover, onSelect }: { mover: MarketMover; onSelect: (ticker: string) => void }) {
  return (
    <li>
      <CompanyLink ticker={mover.ticker} onSelect={onSelect} className="mover">
        <CompanyLogo ticker={mover.ticker} name={mover.name} size="sm" alt="" />
        <span className="mover-name"><strong>{mover.name}</strong><small>{mover.ticker}</small></span>
        <span className="mover-price"><strong>{money(mover.price)}</strong><small className={`change ${changeTone(mover.change_percent)}`}>{signedPercent(mover.change_percent)}</small></span>
      </CompanyLink>
    </li>
  );
}

function CompanyLink({ ticker, onSelect, className, children }: {
  ticker: string;
  onSelect: (ticker: string) => void;
  className: string;
  children: React.ReactNode;
}) {
  function open(event: MouseEvent) {
    if (event.metaKey || event.ctrlKey || event.shiftKey) return;
    event.preventDefault();
    onSelect(ticker);
  }
  return <a href={companyPath(ticker)} className={className} onClick={open}>{children}</a>;
}

function shortName(name: string) {
  return name.replace(/,?\s+(?:incorporated|inc\.?|corporation|corp\.?|company|co\.?|limited|ltd\.?|plc)\s*\/?.*$/i, "").trim() || name;
}
