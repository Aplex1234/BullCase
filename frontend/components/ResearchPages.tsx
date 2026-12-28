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
import { DeferredPanel, SectionHeading, TableScroll } from "./PagePrimitives";

const FinancialExplorer = lazy(() => import("./FinancialExplorer").then((module) => ({ default: module.FinancialExplorer })));
const ValuationView = lazy(() => import("./ValuationView").then((module) => ({ default: module.ValuationView })));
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
  if (page === "overview") return <OverviewView analysis={analysis} onSelectPage={onSelectPage} />;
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
  if (page === "comps") return <CompsView analysis={analysis} onSelectCompany={onSelectCompany} />;
  if (page === "filings") return <FilingsView analysis={analysis} />;
  if (page === "risks") return <RisksView analysis={analysis} onRetry={() => onRetrySection("risks")} />;
  return (
    <Suspense fallback={<DeferredPanel label={`Loading ${label}`} />}>
      {page === "financials" && <FinancialsView analysis={analysis} />}
      {page === "valuation" && <ValuationView analysis={analysis} />}
      {page === "news" && <NewsView analysis={analysis} onRetry={() => onRetrySection("news")} />}
      {page === "research" && <div className="page-stack"><AIResearchView key={analysis.company.ticker} ticker={analysis.company.ticker} companyName={analysis.company.name} /></div>}
    </Suspense>
  );
}

function FinancialsView({ analysis }: { analysis: Analysis }) {
  const { analyst_estimates: estimates } = analysis;
  const hasEstimates = estimates.quarterly.length > 0 || estimates.annual.length > 0;
  return (
    <div className="page-stack">
      <h2 className="visually-hidden">Financials</h2>
      <FinancialExplorer annualPeriods={analysis.financials} quarterlyPeriods={analysis.quarterly_financials} />
      <EarningsHistoryChart annual={analysis.financials} quarterly={analysis.quarterly_financials} />
      {hasEstimates && (
        <section aria-labelledby="estimates-title">
          <SectionHeading id="estimates-title" title="What analysts expect" />
          <div className="two-column">
            <EstimateTable title="Next quarters" rows={estimates.quarterly} />
            <EstimateTable title="Next years" rows={estimates.annual} />
          </div>
        </section>
      )}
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
  { label: "Revenue growth", value: (company) => company.revenue_growth, format: (value) => signedPercent(value, 1), toned: true },
  { label: "Operating margin", value: (company) => company.operating_margin, format: percent },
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
      <section aria-labelledby="peers-title">
      <SectionHeading id="peers-title" title={premium == null
        ? "Closest peers"
        : `${company.ticker} costs ${percent(Math.abs(premium), 0)} ${premium >= 0 ? "more" : "less"} per dollar of profit than its peers`} />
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
      <details className="reasons">
        <summary>Why these companies</summary>
        <ul>
          {comps.map((peer) => <li key={peer.ticker}><b>{peer.name}</b> {peer.selection_reason.replace(/^Selected because /, "")}</li>)}
        </ul>
      </details>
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

function FilingsView({ analysis }: { analysis: Analysis }) {
  const [announcements, setAnnouncements] = useState(false);
  const filings = analysis.filings.filter((filing) => announcements || (filing.form !== "8-K" && filing.form !== "6-K"));
  if (!analysis.filings.length) return <div className="empty-state"><h2>No recent filings</h2><p>The SEC didn&rsquo;t return any filings for this company.</p></div>;
  return (
    <div className="page-stack">
      <section aria-labelledby="filings-title">
      <SectionHeading id="filings-title" title="SEC filings">
        <label className="check"><input type="checkbox" checked={announcements} onChange={(event) => setAnnouncements(event.target.checked)} />Include company announcements</label>
      </SectionHeading>
      <TableScroll label="SEC filings table">
        <table className="data-table filings-table">
          <thead><tr><th scope="col">Document</th><th scope="col">Form</th><th scope="col">Period ending</th><th scope="col">Filed</th></tr></thead>
          <tbody>{filings.map((filing) => (
            <tr key={filing.accession_number}>
              <th scope="row"><a href={filing.source_url} target="_blank" rel="noreferrer">{FORM_NAMES[filing.form] ?? filing.form}<Launch size={14} aria-hidden="true" /></a></th>
              <td>{filing.form}</td>
              <td>{filingDateLabel(filing.report_date)}</td>
              <td>{filingDateLabel(filing.filing_date)}</td>
            </tr>
          ))}</tbody>
        </table>
      </TableScroll>
      </section>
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
      <section aria-labelledby="risks-title">
      <SectionHeading id="risks-title" title="What could go wrong" detail={<>From the {filing.source_url ? <a href={filing.source_url} target="_blank" rel="noreferrer">latest annual report</a> : "latest annual report"}</>} />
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
      </section>
    </div>
  );
}
