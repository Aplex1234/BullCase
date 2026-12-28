"use client";

import { Suspense, lazy } from "react";

import { changeTone, compactMoney, money, multiple, percent, signedPercent, titleCase } from "@/lib/format";
import type { Analysis, AnalysisSection } from "@/lib/types";
import { DataRow, DeferredPanel, SectionHeading } from "./PagePrimitives";
import { ValueRuler } from "./ValueRuler";

const FinancialChart = lazy(() => import("./FinancialChart").then((module) => ({ default: module.FinancialChart })));
const StockPriceChart = lazy(() => import("./StockPriceChart").then((module) => ({ default: module.StockPriceChart })));

export function OverviewView({ analysis, onSelectPage }: {
  analysis: Analysis;
  onSelectPage: (page: AnalysisSection) => void;
}) {
  const { headline, metrics, latest, company, score } = analysis;
  const fiscalYear = analysis.financials.at(-1)?.fiscal_year;

  return (
    <div className="page-stack">
      <Verdict analysis={analysis} onSelectPage={onSelectPage} />

      <div className="overview-grid">
        <Suspense fallback={<DeferredPanel label="Loading price history" />}>
          <StockPriceChart ticker={company.ticker} />
        </Suspense>
        <section aria-labelledby="stats-title">
          <SectionHeading id="stats-title" title="Key numbers" detail={fiscalYear ? `Fiscal ${fiscalYear}` : undefined} />
          <div className="data-list">
            <DataRow label="Market cap" value={compactMoney(metrics.market_cap)} />
            <DataRow label="Price / earnings" value={multiple(metrics.pe)} />
            <DataRow label="Price / free cash flow" value={multiple(metrics.price_to_fcf)} />
            <DataRow label="Operating margin" value={percent(metrics.operating_margin)} />
            <DataRow label="Return on invested capital" value={percent(metrics.roic)} />
            <DataRow label={(metrics.net_debt ?? 0) < 0 ? "Net cash" : "Net debt"} value={compactMoney(metrics.net_debt == null ? null : Math.abs(metrics.net_debt))} />
          </div>
          {company.description && (
            <p className="about">{company.description} <a href={company.description_source_url} target="_blank" rel="noreferrer">{company.description_source}</a></p>
          )}
        </section>
      </div>

      <section aria-labelledby="growth-title">
        <SectionHeading id="growth-title" title="How the business is growing" detail="Against the year before" action={{ label: "All financials", onClick: () => onSelectPage("financials") }} />
        <div className="growth-grid">
          <div className="growth-figures">
            <GrowthFigure label="Revenue" value={latest.revenue} growth={metrics.revenue_growth_yoy} />
            <GrowthFigure label="Net income" value={latest.net_income} growth={metrics.net_income_growth_yoy} />
            <GrowthFigure label="Free cash flow" value={latest.free_cash_flow} growth={metrics.fcf_growth_yoy} />
          </div>
          <Suspense fallback={<DeferredPanel label="Loading financial chart" />}>
            <FinancialChart periods={analysis.financials} />
          </Suspense>
        </div>
      </section>

      {!analysis.valuation.peers_pending && <section aria-labelledby="score-title">
        <SectionHeading id="score-title" title={`BullCase score: ${headline.score} of 100`} detail={headline.rating} />
        <ul className="score-bars">
          {Object.entries(score.categories).map(([category, value]) => (
            <li key={category}>
              <span>{titleCase(category).replace(/ (\w)/g, (letter) => letter.toLowerCase())}</span>
              <i aria-hidden="true"><b style={{ width: `${Math.max(0, Math.min(100, value))}%` }} /></i>
              <strong>{Math.round(value)}</strong>
            </li>
          ))}
        </ul>
      </section>}
    </div>
  );
}

function Verdict({ analysis, onSelectPage }: { analysis: Analysis; onSelectPage: (page: AnalysisSection) => void }) {
  const { headline, quote, valuation } = analysis;
  if (valuation.peers_pending) return <DeferredPanel label="Working out a fair value" />;
  const base = headline.base_value;
  if (base == null) {
    return (
      <section className="verdict">
        <h2>No fair value for this one</h2>
        <p className="prose">{valuation.methodology}</p>
      </section>
    );
  }
  const gap = base / quote.price - 1;
  const comparison = Math.abs(gap) < 0.02 ? "about where it trades today" : `${percent(Math.abs(gap), 0)} ${gap > 0 ? "above" : "below"} today\u2019s price`;
  return (
    <section className="verdict">
      <SectionHeading title={<>The model values {analysis.company.ticker} at {money(base)}, <span className={Math.abs(gap) < 0.02 ? undefined : gap > 0 ? "up" : "down"}>{comparison}</span>.</>} action={{ label: "How it\u2019s worked out", onClick: () => onSelectPage("valuation") }} />
      <ValueRuler price={quote.price} bear={headline.bear_value} base={base} bull={headline.bull_value} />
    </section>
  );
}

function GrowthFigure({ label, value, growth }: { label: string; value: number | undefined; growth: number | null }) {
  return (
    <div>
      <span>{label}</span>
      <strong>{compactMoney(value)}</strong>
      <small className={`change ${changeTone(growth)}`}>{growth == null ? "No prior year" : `${signedPercent(growth, 1)}`}</small>
    </div>
  );
}
