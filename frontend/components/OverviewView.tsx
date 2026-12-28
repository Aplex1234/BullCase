"use client";

import { Suspense, lazy } from "react";
import ArrowRight from "@carbon/icons-react/es/ArrowRight.js";

import { isAnalysisSectionLoaded } from "@/lib/analysis-sections";
import { changeTone, compactMoney, formatFreshnessTime, money, multiple, percent, signedPercent, titleCase } from "@/lib/format";
import type { Analysis, AnalysisSection } from "@/lib/types";
import { CompanyLogo } from "./CompanyLogo";
import { DataRow, DeferredPanel, SectionHeading } from "./PagePrimitives";
import { ValueRuler } from "./ValueRuler";

const FinancialChart = lazy(() => import("./FinancialChart").then((module) => ({ default: module.FinancialChart })));
const StockPriceChart = lazy(() => import("./StockPriceChart").then((module) => ({ default: module.StockPriceChart })));

export function OverviewView({ analysis, onSelectPage, onSelectCompany }: {
  analysis: Analysis;
  onSelectPage: (page: AnalysisSection) => void;
  onSelectCompany: (ticker: string) => void;
}) {
  const { headline, metrics, latest, company, score } = analysis;
  const fiscalYear = analysis.financials.at(-1)?.fiscal_year;
  const peg = analysis.valuation.growth_projection.peg_ratio;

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
            <DataRow label="PEG ratio" value={peg == null ? "N/A" : peg.toFixed(2)} />
            <DataRow label="Price / free cash flow" value={multiple(metrics.price_to_fcf)} />
            <DataRow label="Price / book" value={multiple(metrics.price_to_book)} />
            <DataRow label="Operating margin" value={percent(metrics.operating_margin)} />
            <DataRow label="Return on invested capital" value={percent(metrics.roic)} />
            <DataRow label={(metrics.net_debt ?? 0) < 0 ? "Net cash" : "Net debt"} value={compactMoney(metrics.net_debt == null ? null : Math.abs(metrics.net_debt))} />
          </div>
        </section>
      </div>

      <section aria-labelledby="growth-title">
        <SectionHeading id="growth-title" title="How the business is growing" action={{ label: "All financials", onClick: () => onSelectPage("financials") }} />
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

      <div className="two-column">
        <section aria-labelledby="score-title">
          <SectionHeading id="score-title" title={`BullCase score: ${headline.score} of 100`} detail={headline.rating} />
          <ul className="score-bars">
            {Object.entries(score.categories).map(([category, value]) => (
              <li key={category}>
                <span>{titleCase(category).replace(/ (\w)/g, (letter) => letter.toLowerCase())}<small>{percent(score.weights[category], 0)} of score</small></span>
                <i aria-hidden="true"><b style={{ width: `${Math.max(0, Math.min(100, value))}%` }} /></i>
                <strong>{Math.round(value)}</strong>
              </li>
            ))}
          </ul>
        </section>
        <section aria-labelledby="about-title">
          <SectionHeading id="about-title" title={`What ${company.ticker} does`} detail={company.sector ?? undefined} />
          <p className="prose">{company.description || "No company description is available."}</p>
          {company.description && <p className="source-line"><a href={company.description_source_url} target="_blank" rel="noreferrer">{company.description_source}</a></p>}
          <PeerPreview analysis={analysis} onSelectCompany={onSelectCompany} onSelectPage={onSelectPage} />
        </section>
      </div>

      <NewsPreview analysis={analysis} onSelectPage={onSelectPage} />
    </div>
  );
}

function Verdict({ analysis, onSelectPage }: { analysis: Analysis; onSelectPage: (page: AnalysisSection) => void }) {
  const { headline, quote, valuation } = analysis;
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
      <h2>The model values {analysis.company.ticker} at <mark>{money(base)}</mark>, {comparison}.</h2>
      <ValueRuler price={quote.price} bear={headline.bear_value} base={base} bull={headline.bull_value} />
      <div className="verdict-foot">
        <p>{valuation.reverse_dcf.interpretation}</p>
        <button type="button" className="text-button" onClick={() => onSelectPage("buyTarget")}>See how it’s worked out<ArrowRight size={16} aria-hidden="true" /></button>
      </div>
    </section>
  );
}

function GrowthFigure({ label, value, growth }: { label: string; value: number | undefined; growth: number | null }) {
  return (
    <div>
      <span>{label}</span>
      <strong>{compactMoney(value)}</strong>
      <small className={`change ${changeTone(growth)}`}>{growth == null ? "No prior-year comparison" : `${signedPercent(growth, 1)} vs prior year`}</small>
    </div>
  );
}

function PeerPreview({ analysis, onSelectCompany, onSelectPage }: {
  analysis: Analysis;
  onSelectCompany: (ticker: string) => void;
  onSelectPage: (page: AnalysisSection) => void;
}) {
  if (!isAnalysisSectionLoaded(analysis, "comps") || !analysis.comps.length) return null;
  return (
    <div className="peer-preview">
      <h3>Closest peers</h3>
      <div>
        {analysis.comps.slice(0, 4).map((peer) => (
          <button type="button" key={peer.ticker} className="starter" onClick={() => onSelectCompany(peer.ticker)} aria-label={`Open ${peer.name}`}>
            <CompanyLogo ticker={peer.ticker} name={peer.name} size="xs" alt="" />{peer.ticker}
          </button>
        ))}
        <button type="button" className="text-button" onClick={() => onSelectPage("comps")}>Compare<ArrowRight size={16} aria-hidden="true" /></button>
      </div>
    </div>
  );
}

function NewsPreview({ analysis, onSelectPage }: { analysis: Analysis; onSelectPage: (page: AnalysisSection) => void }) {
  if (!isAnalysisSectionLoaded(analysis, "news")) return null;
  const stories = analysis.news.items.filter((item) => item.scope === "company").slice(0, 3);
  if (!stories.length) return null;
  return (
    <section aria-labelledby="news-preview-title">
      <SectionHeading id="news-preview-title" title="In the news" action={{ label: "All news", onClick: () => onSelectPage("news") }} />
      <ul className="news-preview">
        {stories.map((story) => (
          <li key={story.id}>
            <a href={story.url} target="_blank" rel="noreferrer">{story.title}</a>
            <small>{story.source}, {formatFreshnessTime(story.published_at, true)}</small>
          </li>
        ))}
      </ul>
    </section>
  );
}
