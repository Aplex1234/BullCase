"use client";

import { Suspense, lazy, useState } from "react";
import Launch from "@carbon/icons-react/es/Launch.js";
import Renew from "@carbon/icons-react/es/Renew.js";

import { analysisSectionPanelState } from "@/lib/analysis-sections";
import { changeTone, compactMoney, money, multiple, percent, signedPercent } from "@/lib/format";
import type { Analysis, AnalysisSection, ComparableCompany } from "@/lib/types";
import { COMPANY_PAGES } from "../lib/routes";
import { Button } from "./BullCasePrimitives";
import { CompanyLogo } from "./CompanyLogo";
import { EarningsHistoryChart } from "./EarningsHistoryChart";
import { OverviewView } from "./OverviewView";
import { DataRow, DeferredPanel, PageIntro, SectionHeading, TableScroll } from "./PagePrimitives";
import { ValueRuler } from "./ValueRuler";

const FinancialExplorer = lazy(() => import("./FinancialExplorer").then((module) => ({ default: module.FinancialExplorer })));
const MultipleValuationView = lazy(() => import("./MultipleValuationView").then((module) => ({ default: module.MultipleValuationView })));
const NewsView = lazy(() => import("./NewsView").then((module) => ({ default: module.NewsView })));
const AIResearchView = lazy(() => import("./AIResearchView").then((module) => ({ default: module.AIResearchView })));

type DeferredPage = Exclude<AnalysisSection, "overview">;

const RISK_WATCH_LABELS: Record<string, string> = {
  "business-performance": "Execution problems could weaken performance",
  "climate-physical-events": "Extreme events could interrupt operations",
  "competition-innovation": "Competitors could win customers or market share",
  "customers-products-concentration": "Reliance on major customers or products increases risk",
  "cybersecurity-data-privacy": "A security incident could interrupt operations",
  "financial-liquidity": "Debt or weaker cash flow could limit flexibility",
  "intellectual-property": "Patent or licensing disputes could raise costs",
  "international-geopolitical": "Conflict or trade limits could disrupt operations",
  "macroeconomic-demand": "A slowdown could reduce customer spending",
  "people-execution": "Losing key people could slow execution",
  "regulation-legal": "New rules or lawsuits could raise costs",
  "supply-chain-operations": "Supplier problems could delay products or services",
  "transactions-strategy": "Acquisitions may not deliver expected benefits",
};

function riskWatchLabel(risk: Analysis["risks"][number]) {
  return risk.theme ? RISK_WATCH_LABELS[risk.theme] ?? risk.title : risk.title;
}

export function ResearchPages({ page, analysis, onSelectCompany, onSelectPage, loadingSection, sectionError, onRetrySection }: {
  page: AnalysisSection;
  analysis: Analysis;
  onSelectCompany: (ticker: string) => void;
  onSelectPage: (page: AnalysisSection) => void;
  loadingSection: DeferredPage | null;
  sectionError: string | null;
  onRetrySection: (section: DeferredPage) => void;
}) {
  if (page === "overview") return <OverviewView analysis={analysis} onSelectPage={onSelectPage} onSelectCompany={onSelectCompany} />;
  const label = COMPANY_PAGES.find((item) => item.key === page)?.label.toLowerCase() ?? page;
  const panelState = analysisSectionPanelState(analysis, page, loadingSection, sectionError);
  if (panelState === "loading") return <DeferredPanel label={`Loading ${label}`} />;
  if (panelState === "error") {
    return (
      <div className="empty-state">
        <h2>Couldn&rsquo;t load {label}</h2>
        <p role="alert">{sectionError ?? "The data source didn\u2019t respond."}</p>
        <Button renderIcon={Renew} onClick={() => onRetrySection(page)}>Try again</Button>
      </div>
    );
  }
  if (page === "buyTarget") return <PriceRangeView analysis={analysis} />;
  if (page === "comps") return <CompsView analysis={analysis} onSelectCompany={onSelectCompany} />;
  if (page === "earnings") return <EarningsView analysis={analysis} />;
  if (page === "filings") return <FilingsView analysis={analysis} />;
  if (page === "risks") return <RisksView analysis={analysis} onRetry={() => onRetrySection("risks")} />;
  return (
    <Suspense fallback={<DeferredPanel label={`Loading ${label}`} />}>
      {page === "financials" && <FinancialsView analysis={analysis} />}
      {page === "valuation" && <MultipleValuationView analysis={analysis} />}
      {page === "news" && <NewsView analysis={analysis} onRetry={() => onRetrySection("news")} />}
      {page === "research" && <AIResearchView key={analysis.company.ticker} ticker={analysis.company.ticker} companyName={analysis.company.name} />}
    </Suspense>
  );
}

function FinancialsView({ analysis }: { analysis: Analysis }) {
  const first = analysis.financials[0]?.fiscal_year;
  const last = analysis.financials.at(-1)?.fiscal_year;
  return (
    <div className="page-stack">
      <PageIntro title="Financials">
        {first && last ? `Fiscal ${first} to ${last}, straight from SEC filings. ` : ""}Quarterly cash flow is shown per quarter, with Q4 worked out from the full year.
      </PageIntro>
      <FinancialExplorer annualPeriods={analysis.financials} quarterlyPeriods={analysis.quarterly_financials} />
    </div>
  );
}

function PriceRangeView({ analysis }: { analysis: Analysis }) {
  const [discount, setDiscount] = useState(15);
  const { headline, valuation } = analysis;
  const price = analysis.quote.price;
  const base = headline.base_value ?? headline.fair_value;
  const entryPrice = base == null ? null : base * (1 - discount / 100);
  const { assumptions, reverse_dcf: reverseDcf } = valuation;
  const comparison = (value: number | null) => {
    if (value == null || !Number.isFinite(value) || price <= 0) return "Not available";
    const difference = value / price - 1;
    if (Math.abs(difference) < 0.0005) return "Same as today\u2019s price";
    return `${percent(Math.abs(difference))} ${difference > 0 ? "above" : "below"} today\u2019s price`;
  };
  const inputId = `entry-discount-${analysis.company.ticker}`;

  if (base == null) {
    return (
      <div className="empty-state">
        <h2>No price range for this company</h2>
        <p>{valuation.methodology}</p>
      </div>
    );
  }

  return (
    <div className="page-stack">
      <PageIntro title="Price range">What the model thinks a share is worth if things go badly, as expected, or well. These are estimates, not targets.</PageIntro>
      <section aria-label="Bear, base and bull values">
        <ValueRuler price={price} bear={headline.bear_value} base={base} bull={headline.bull_value} />
      </section>
      <div className="two-column">
        <section aria-labelledby="methods-title">
          <SectionHeading id="methods-title" title="Four ways to value it" detail="Per share" />
          <div className="data-list">
            <DataRow label="Discounted cash flow" note="Future cash, in today’s money" value={money(valuation.methods.dcf)} />
            <DataRow label="Peer multiples" note="Priced like similar companies" value={money(valuation.methods.comparable_companies)} />
            <DataRow label="Growth adjusted" note="Earnings multiple scaled to growth" value={money(valuation.methods.growth_adjusted)} />
            <DataRow label="Normalized multiple" note="Average earnings over time" value={money(valuation.methods.normalized_multiple)} />
          </div>
          <p className="fine-print">{valuation.methodology}</p>
        </section>
        <section aria-labelledby="entry-title" className="entry">
          <SectionHeading id="entry-title" title="Your entry price" />
          <p className="entry-result"><mark>{money(entryPrice)}</mark><small>{comparison(entryPrice)}</small></p>
          <label htmlFor={inputId}>Buy at <b>{discount}%</b> below the base case</label>
          <input id={inputId} type="range" min="0" max="50" step="1" value={discount} onChange={(event) => setDiscount(Number(event.target.value))} />
          <p className="fine-print">A bigger discount leaves more room for the model to be wrong. This number is yours, not a recommendation.</p>
        </section>
      </div>
      <div className="two-column">
        <section aria-labelledby="expectations-title">
          <SectionHeading id="expectations-title" title="What the price assumes" />
          <div className="data-list">
            <DataRow label="Growth implied by today’s price" value={percent(reverseDcf.implied_revenue_growth)} />
            <DataRow label="Growth used in the model" value={percent(assumptions.revenue_growth)} />
          </div>
          <p className="fine-print">{reverseDcf.interpretation}</p>
        </section>
        <section aria-labelledby="inputs-title">
          <SectionHeading id="inputs-title" title="Model inputs" />
          <div className="data-list">
            <DataRow label="Forecast period" value={`${assumptions.forecast_years} years`} />
            <DataRow label="Free cash flow margin" value={percent(assumptions.fcf_margin)} />
            <DataRow label="Discount rate" value={percent(assumptions.wacc)} />
            <DataRow label="Growth after the forecast" value={percent(assumptions.terminal_growth)} />
          </div>
        </section>
      </div>
    </div>
  );
}

type PeerMetric = {
  label: string;
  value: (company: ComparableCompany) => number | null;
  format: (value: number | null) => string;
  toned?: boolean;
};

const PEER_METRICS: PeerMetric[] = [
  { label: "Market cap", value: (company) => company.market_cap, format: compactMoney },
  { label: "P/E", value: (company) => company.pe, format: multiple },
  { label: "Price / FCF", value: (company) => company.price_fcf, format: multiple },
  { label: "Price / book", value: (company) => company.price_to_book, format: multiple },
  { label: "Revenue growth", value: (company) => company.revenue_growth, format: (value) => signedPercent(value, 1), toned: true },
  { label: "Earnings growth", value: (company) => company.net_income_growth, format: (value) => signedPercent(value, 1), toned: true },
  { label: "Gross margin", value: (company) => company.gross_margin, format: percent },
  { label: "Operating margin", value: (company) => company.operating_margin, format: percent },
  { label: "ROIC", value: (company) => company.roic, format: percent },
];

function median(values: Array<number | null>) {
  const sorted = values.filter((value): value is number => value != null && Number.isFinite(value)).sort((a, b) => a - b);
  if (!sorted.length) return null;
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function CompsView({ analysis, onSelectCompany }: { analysis: Analysis; onSelectCompany: (ticker: string) => void }) {
  const { company, metrics, comps } = analysis;
  const target: ComparableCompany = {
    ticker: company.ticker,
    name: company.name,
    sector: company.sector,
    industry: company.industry,
    price: analysis.quote.price,
    market_cap: metrics.market_cap ?? null,
    revenue_growth: metrics.revenue_growth_yoy ?? null,
    net_income_growth: metrics.net_income_growth_yoy ?? null,
    gross_margin: metrics.gross_margin ?? null,
    operating_margin: metrics.operating_margin ?? null,
    fcf_margin: metrics.fcf_margin ?? null,
    roic: metrics.roic ?? null,
    pe: metrics.pe ?? null,
    price_to_book: metrics.price_to_book ?? null,
    price_fcf: metrics.price_to_fcf ?? null,
    fcf_yield: metrics.fcf_yield ?? null,
    fiscal_year: analysis.financials.at(-1)?.fiscal_year ?? 0,
    quote_as_of: analysis.quote.as_of,
    selection_reason: "",
    selection_score: 100,
    selection_factors: [],
    selection_source: "",
    selection_source_url: "",
  };

  if (!comps.length) {
    return (
      <div className="empty-state">
        <h2>No close peers found</h2>
        <p>{analysis.provenance.comparables || "BullCase leaves this empty rather than compare against companies that don\u2019t really compete."}</p>
      </div>
    );
  }

  const peerPe = median(comps.map((peer) => peer.pe && peer.pe > 0 ? peer.pe : null));
  const premium = peerPe && target.pe && target.pe > 0 ? target.pe / peerPe - 1 : null;
  return (
    <div className="page-stack">
      <PageIntro title="Peers">
        {premium == null
          ? `How ${company.name} compares with ${comps.length} similar companies.`
          : `${company.ticker} trades at ${multiple(target.pe)} earnings. The median peer trades at ${multiple(peerPe)}, so you pay ${percent(Math.abs(premium), 0)} ${premium >= 0 ? "more" : "less"} per dollar of profit.`}
      </PageIntro>
      <TableScroll label="Peer comparison table">
        <table className="data-table peer-table">
          <thead><tr><th scope="col">Company</th>{PEER_METRICS.map((metric) => <th scope="col" key={metric.label}>{metric.label}</th>)}</tr></thead>
          <tbody>
            {[target, ...comps].map((row) => {
              const isTarget = row.ticker === company.ticker;
              const identity = <><CompanyLogo ticker={row.ticker} name={row.name} size="sm" alt="" /><span><strong>{row.name}</strong><small>{row.ticker}</small></span></>;
              return (
                <tr key={row.ticker} className={isTarget ? "is-target" : undefined}>
                  <th scope="row">
                    {isTarget
                      ? <div className="table-company">{identity}</div>
                      : <button type="button" className="table-company" onClick={() => onSelectCompany(row.ticker)} aria-label={`Open ${row.name}`}>{identity}</button>}
                  </th>
                  {PEER_METRICS.map((metric) => {
                    const value = metric.value(row);
                    return <td key={metric.label} className={metric.toned ? `change ${changeTone(value)}` : undefined}>{metric.format(value)}</td>;
                  })}
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row">Peer median</th>
              {PEER_METRICS.map((metric) => <td key={metric.label}>{metric.format(median(comps.map((peer) => metric.value(peer))))}</td>)}
            </tr>
          </tfoot>
        </table>
      </TableScroll>
      <section aria-labelledby="why-title">
        <SectionHeading id="why-title" title="Why these companies" detail={`${analysis.peer_selection.candidates_considered} considered`} />
        <ul className="reason-list">
          {comps.map((peer) => (
            <li key={peer.ticker}>
              <h3>{peer.name}</h3>
              <p>{peer.selection_reason}</p>
              <small>
                <a href={peer.selection_source_url} target="_blank" rel="noreferrer">{peer.selection_source}</a>
                {peer.selection_evidence?.map((evidence) => (
                  <a key={`${evidence.accession}:${evidence.competitor}`} href={evidence.sourceUrl} target="_blank" rel="noreferrer">{evidence.reporter} filing, {filingDateLabel(evidence.filingDate)}</a>
                ))}
              </small>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function EarningsView({ analysis }: { analysis: Analysis }) {
  const { metrics, analyst_estimates: estimates } = analysis;
  const latest = analysis.financials.at(-1);
  const hasEstimates = estimates.quarterly.length > 0 || estimates.annual.length > 0;
  const quality = analysis.score.categories.earnings_quality;
  return (
    <div className="page-stack">
      <PageIntro title="Earnings">
        {metrics.earnings_positive_years != null && metrics.history_years
          ? `Profitable in ${metrics.earnings_positive_years} of the last ${metrics.history_years} years.`
          : undefined}
      </PageIntro>
      <div className="overview-grid">
        <EarningsHistoryChart annual={analysis.financials} quarterly={analysis.quarterly_financials} />
        <section aria-labelledby="earnings-change-title">
          <SectionHeading id="earnings-change-title" title="Versus the year before" detail={latest ? `Fiscal ${latest.fiscal_year}` : undefined} />
          <div className="data-list">
            <DataRow label="Revenue" value={signedPercent(metrics.revenue_growth_yoy, 1)} tone={changeTone(metrics.revenue_growth_yoy)} />
            <DataRow label="Earnings per share" value={signedPercent(metrics.eps_growth_yoy, 1)} tone={changeTone(metrics.eps_growth_yoy)} />
            <DataRow label="Free cash flow" value={signedPercent(metrics.fcf_growth_yoy, 1)} tone={changeTone(metrics.fcf_growth_yoy)} />
            <DataRow label="Profit that turned into cash" note="Free cash flow / net income" value={percent(metrics.fcf_conversion, 0)} />
            <DataRow label="Swing in operating margin" note="Lower is steadier" value={percent(metrics.operating_margin_volatility)} />
            <DataRow label="Earnings quality score" value={quality == null ? "N/A" : `${Math.round(quality)} of 100`} />
          </div>
        </section>
      </div>
      <section aria-labelledby="estimates-title">
        <SectionHeading id="estimates-title" title="What analysts expect" />
        {hasEstimates ? (
          <>
            <div className="two-column">
              <EstimateTable title="Next quarters" rows={estimates.quarterly} />
              <EstimateTable title="Next years" rows={estimates.annual} />
            </div>
            <p className="fine-print">{estimates.disclosure} <a href={estimates.source_url} target="_blank" rel="noreferrer">{estimates.provider}</a></p>
          </>
        ) : <p className="quiet-message">Analyst estimates aren&rsquo;t available right now. <a href={estimates.source_url} target="_blank" rel="noreferrer">Look them up on Nasdaq</a>.</p>}
      </section>
    </div>
  );
}

function EstimateTable({ title, rows }: { title: string; rows: Analysis["analyst_estimates"]["quarterly"] }) {
  if (!rows.length) return null;
  return (
    <TableScroll label={`${title} estimates`}>
      <table className="data-table">
        <caption>{title}</caption>
        <thead><tr><th scope="col">Period</th><th scope="col">EPS</th><th scope="col">Range</th><th scope="col">Analysts</th></tr></thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.period}>
              <th scope="row">{row.period}</th>
              <td>{money(row.consensus_eps)}</td>
              <td>{money(row.low_eps)} to {money(row.high_eps)}</td>
              <td>{row.analyst_count ?? "N/A"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </TableScroll>
  );
}

function filingDateLabel(value: string | null) {
  if (!value) return "Not available";
  const date = new Date(`${value}T12:00:00Z`);
  if (!Number.isFinite(date.getTime())) return value;
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }).format(date);
}

const FORM_NAMES: Record<string, string> = {
  "10-K": "Annual report",
  "10-Q": "Quarterly report",
  "8-K": "Company announcement",
  "20-F": "Annual report (foreign company)",
  "40-F": "Annual report (Canadian company)",
  "6-K": "Update (foreign company)",
};

function fiscalPeriodForFiling(analysis: Analysis, filing: Analysis["filings"][number]) {
  const period = [...analysis.financials, ...analysis.quarterly_financials]
    .find((candidate) => filing.report_date && candidate.period_end === filing.report_date);
  if (!period || filing.form === "8-K") return "";
  return period.fiscal_quarter ? `Q${period.fiscal_quarter} FY ${period.fiscal_year}` : `FY ${period.fiscal_year}`;
}

function FilingsView({ analysis }: { analysis: Analysis }) {
  const [announcements, setAnnouncements] = useState(true);
  const filings = analysis.filings.filter((filing) => announcements || (filing.form !== "8-K" && filing.form !== "6-K"));
  if (!analysis.filings.length) return <div className="empty-state"><h2>No recent filings</h2><p>The SEC didn&rsquo;t return any filings for this company.</p></div>;
  return (
    <div className="page-stack">
      <PageIntro title="SEC filings">The original documents behind every number here.</PageIntro>
      <label className="check"><input type="checkbox" checked={announcements} onChange={(event) => setAnnouncements(event.target.checked)} />Include company announcements</label>
      <TableScroll label="SEC filings table">
        <table className="data-table filings-table">
          <thead><tr><th scope="col">Document</th><th scope="col">Form</th><th scope="col">Fiscal period</th><th scope="col">Period ending</th><th scope="col">Filed</th></tr></thead>
          <tbody>{filings.map((filing) => (
            <tr key={filing.accession_number}>
              <th scope="row"><a href={filing.source_url} target="_blank" rel="noreferrer">{FORM_NAMES[filing.form] ?? filing.form}<Launch size={14} aria-hidden="true" /></a></th>
              <td>{filing.form}</td>
              <td>{fiscalPeriodForFiling(analysis, filing)}</td>
              <td>{filingDateLabel(filing.report_date)}</td>
              <td>{filingDateLabel(filing.filing_date)}</td>
            </tr>
          ))}</tbody>
        </table>
      </TableScroll>
    </div>
  );
}

function RisksView({ analysis, onRetry }: { analysis: Analysis; onRetry: () => void }) {
  const risks = analysis.risks.filter((risk) => risk.kind === "filing_theme" || risk.severity === "filed");
  const filing = risks[0];
  if (!filing) {
    const needsContact = analysis.provenance.warnings.some((warning) => warning.includes("SEC_USER_AGENT"));
    const annualReport = analysis.filings.find((item) => ["10-K", "20-F", "40-F"].includes(item.form));
    return (
      <div className="empty-state">
        <h2>{needsContact ? "One setting to turn this on" : "Risk factors didn\u2019t load"}</h2>
        {needsContact
          ? <p>The SEC only sends filing documents to apps that give a contact email. Run <code>npm run setup</code> in the BullCase folder, enter yours, then restart. It is stored on this computer and sent only to the SEC.</p>
          : <p>BullCase couldn&rsquo;t read the risk section of the latest annual report. It won&rsquo;t fill the gap with made-up risks.</p>}
        <div className="button-row">
          {!needsContact && <Button renderIcon={Renew} onClick={onRetry}>Try again</Button>}
          {annualReport && <a className="quiet-button" href={annualReport.source_url} target="_blank" rel="noreferrer">Read the annual report<Launch size={14} aria-hidden="true" /></a>}
        </div>
      </div>
    );
  }
  return (
    <div className="page-stack">
      <PageIntro title="Risks">
        What {analysis.company.name} told investors could go wrong, from its {filing.form ?? "annual"} filed {filingDateLabel(filing.filing_date ?? null)}. The company doesn&rsquo;t rank them.
      </PageIntro>
      {filing.source_url && <p className="source-line"><a href={filing.source_url} target="_blank" rel="noreferrer">Read {filing.item ?? "the risk factors"} on SEC.gov</a></p>}
      <ul className="risk-list">
        {risks.map((risk) => (
          <li key={risk.theme ?? risk.title}>
            <h3>{riskWatchLabel(risk)}</h3>
            <div>
              <p>{risk.detail}</p>
              {risk.evidence?.[0] && <details><summary>In the company&rsquo;s words</summary><blockquote>{risk.evidence[0]}</blockquote></details>}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
