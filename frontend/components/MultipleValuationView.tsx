"use client";

import { useEffect, useMemo, useState } from "react";
import { Button } from "./BullCasePrimitives";
import Renew from "@carbon/icons-react/es/Renew.js";
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { axisMoney, changeTone, compactMoney, compactShares, money, percent, signedPercent } from "@/lib/format";
import { financialPeriodLabel } from "@/lib/financials";
import {
  buildDefaultMultipleSettings,
  calculateCagr,
  periodGrowth,
  projectMultipleValuation,
  type MultipleValuationResult,
  type MultipleValuationSettings,
  type ScenarioKey,
  type ValuationBasis,
} from "../lib/multiple-valuation";
import { CHART_TOOLTIP } from "../lib/chart-theme";
import { PageIntro, SectionHeading, Segmented, TableScroll } from "./PagePrimitives";
import type { Analysis, FinancialPeriod } from "@/lib/types";

type HistoryMetric = "net_income" | "eps" | "shares" | "revenue" | "margins";
type Frequency = "annual" | "quarterly";

const SCENARIOS: Array<{ key: ScenarioKey; label: string }> = [
  { key: "bear", label: "Bear" },
  { key: "base", label: "Base" },
  { key: "bull", label: "Bull" },
];

const HISTORY_METRICS: Array<{ key: HistoryMetric; label: string }> = [
  { key: "net_income", label: "Net income" },
  { key: "eps", label: "EPS" },
  { key: "shares", label: "Share count" },
  { key: "revenue", label: "Revenue" },
  { key: "margins", label: "Margins" },
];

const STORAGE_PREFIX = "bullcase:multiple-valuation:v1";

function finite(value: number | null | undefined) {
  return value != null && Number.isFinite(value) ? value : null;
}

function periodValue(period: FinancialPeriod, key: "net_income" | "revenue" | "shares" | "eps") {
  if (key === "shares") return finite(period.values.diluted_shares ?? period.values.shares_outstanding);
  if (key === "eps") {
    const reported = finite(period.values.diluted_eps);
    if (reported != null) return reported;
    const income = finite(period.values.net_income);
    const shares = finite(period.values.diluted_shares ?? period.values.shares_outstanding);
    return income != null && shares != null && shares > 0 ? income / shares : null;
  }
  return finite(period.values[key]);
}

function marginValue(period: FinancialPeriod, kind: "gross" | "operating" | "net") {
  const revenue = finite(period.values.revenue);
  const numerator = kind === "gross"
    ? finite(period.values.gross_profit)
    : kind === "operating"
      ? finite(period.values.operating_income)
      : finite(period.values.net_income);
  return revenue != null && revenue !== 0 && numerator != null ? numerator / revenue : null;
}

function seriesCagr(periods: FinancialPeriod[], key: "net_income" | "revenue" | "shares" | "eps") {
  const available = periods
    .map((period) => ({ year: period.fiscal_year, value: periodValue(period, key) }))
    .filter((item): item is { year: number; value: number } => item.value != null && item.value > 0);
  const first = available[0];
  const last = available.at(-1);
  if (!first || !last || first === last) return null;
  return calculateCagr(first.value, last.value, Math.max(1, last.year - first.year));
}

function latestTrailingValues(annual: FinancialPeriod[], quarterly: FinancialPeriod[]) {
  const latestAnnual = annual.at(-1);
  const latestFour = quarterly.slice(-4);
  const hasFourQuarterIncome = latestFour.length === 4 && latestFour.every((period) => periodValue(period, "net_income") != null);
  const latestQuarter = quarterly.at(-1);
  const netIncome = hasFourQuarterIncome
    ? latestFour.reduce((sum, period) => sum + (periodValue(period, "net_income") ?? 0), 0)
    : latestAnnual ? periodValue(latestAnnual, "net_income") : null;
  const shares = latestQuarter
    ? periodValue(latestQuarter, "shares") ?? (latestAnnual ? periodValue(latestAnnual, "shares") : null)
    : latestAnnual ? periodValue(latestAnnual, "shares") : null;
  const eps = netIncome != null && shares != null && shares > 0 ? netIncome / shares : latestAnnual ? periodValue(latestAnnual, "eps") : null;
  return {
    netIncome,
    shares,
    eps,
    label: hasFourQuarterIncome ? "Trailing four quarters" : latestAnnual ? `FY ${latestAnnual.fiscal_year}` : "Latest available",
  };
}

function validSettings(value: unknown): value is MultipleValuationSettings {
  if (!value || typeof value !== "object") return false;
  const settings = value as Partial<MultipleValuationSettings>;
  if (settings.basis !== "net_income" && settings.basis !== "eps") return false;
  if (!Number.isFinite(settings.forecastYears) || !Number.isFinite(settings.annualShareChange)) return false;
  return SCENARIOS.every(({ key }) => {
    const scenario = settings.scenarios?.[key];
    return Boolean(scenario && Number.isFinite(scenario.growthRate) && Number.isFinite(scenario.exitPe));
  });
}

function metricFormat(value: number | null, metric: HistoryMetric) {
  if (value == null) return "N/A";
  if (metric === "eps") return money(value);
  if (metric === "shares") return compactShares(value);
  if (metric === "margins") return percent(value);
  return compactMoney(value);
}

function chartFormat(value: number | string, metric: HistoryMetric) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return "N/A";
  if (metric === "eps") return money(numeric);
  if (metric === "shares") return compactShares(numeric);
  if (metric === "margins") return `${numeric.toFixed(1)}%`;
  return compactMoney(numeric);
}

function valuationTone(label: MultipleValuationResult["valuationLabel"]) {
  if (label === "Undervalued") return "up";
  if (label === "Overvalued") return "down";
  return "flat";
}

function growthText(value: number | null) {
  if (value == null) return "N/M";
  return signedPercent(value, 1);
}

function GrowthCell({ primary, secondary }: { primary: number | null; secondary?: number | null }) {
  const tone = primary == null ? "flat" : primary >= 0 ? "up" : "down";
  return (
    <small className={`change ${tone}`}>
      {growthText(primary)}
      {secondary !== undefined && <>, {growthText(secondary)} QoQ</>}
    </small>
  );
}

export function MultipleValuationView({ analysis }: { analysis: Analysis }) {
  const annual = analysis.financials;
  const quarterly = analysis.quarterly_financials;
  const current = useMemo(() => latestTrailingValues(annual, quarterly), [annual, quarterly]);
  const netIncomeCagr = useMemo(() => seriesCagr(annual, "net_income"), [annual]);
  const epsCagr = useMemo(() => seriesCagr(annual, "eps"), [annual]);
  const shareCagr = useMemo(() => seriesCagr(annual, "shares"), [annual]);
  const revenueCagr = useMemo(() => seriesCagr(annual, "revenue"), [annual]);
  const defaults = useMemo(() => buildDefaultMultipleSettings({
    basisCagr: netIncomeCagr,
    shareCagr,
    currentPe: finite(analysis.metrics.pe),
  }), [analysis.metrics.pe, netIncomeCagr, shareCagr]);
  const [settings, setSettings] = useState<MultipleValuationSettings | null>(defaults);
  const [frequency, setFrequency] = useState<Frequency>("annual");
  const [historyMetric, setHistoryMetric] = useState<HistoryMetric>("net_income");
  const [storageReady, setStorageReady] = useState(false);

  const storageKey = `${STORAGE_PREFIX}:${analysis.company.ticker}`;

  useEffect(() => {
    setStorageReady(false);
    if (!defaults) {
      setSettings(null);
      window.localStorage.removeItem(storageKey);
      setStorageReady(true);
      return;
    }
    try {
      const saved = JSON.parse(window.localStorage.getItem(storageKey) ?? "null");
      setSettings(validSettings(saved) ? saved : defaults);
    } catch {
      setSettings(defaults);
      window.localStorage.removeItem(storageKey);
    }
    setStorageReady(true);
  }, [defaults, storageKey]);

  useEffect(() => {
    if (!storageReady || !settings) return;
    window.localStorage.setItem(storageKey, JSON.stringify(settings));
  }, [settings, storageKey, storageReady]);

  const results = useMemo(() => settings ? Object.fromEntries(SCENARIOS.map(({ key }) => [
    key,
    projectMultipleValuation({
      basis: settings.basis,
      forecastYears: settings.forecastYears,
      currentNetIncome: current.netIncome,
      currentEps: current.eps,
      currentShares: current.shares,
      currentPrice: analysis.quote.price,
      currentMarketCap: finite(analysis.metrics.market_cap),
      annualShareChange: settings.annualShareChange,
      scenario: settings.scenarios[key],
    }),
  ])) as Record<ScenarioKey, MultipleValuationResult> : null, [analysis.metrics.market_cap, analysis.quote.price, current, settings]);

  const historyPeriods = frequency === "quarterly" ? quarterly : annual;
  const historyData = useMemo(() => historyPeriods.map((period) => {
    const label = financialPeriodLabel(period);
    const grossMargin = marginValue(period, "gross");
    const operatingMargin = marginValue(period, "operating");
    const netMargin = marginValue(period, "net");
    return historyMetric === "margins"
      ? {
          label,
          gross: grossMargin == null ? null : grossMargin * 100,
          operating: operatingMargin == null ? null : operatingMargin * 100,
          net: netMargin == null ? null : netMargin * 100,
        }
      : { label, value: periodValue(period, historyMetric) };
  }), [historyMetric, historyPeriods]);

  const projectionData = useMemo(() => {
    if (!settings) return [];
    const start = settings.basis === "net_income" ? current.netIncome : current.eps;
    return Array.from({ length: settings.forecastYears + 1 }, (_, year) => ({
      year: year === 0 ? "Today" : `Y${year}`,
      bear: start == null ? null : start * (1 + settings.scenarios.bear.growthRate) ** year,
      base: start == null ? null : start * (1 + settings.scenarios.base.growthRate) ** year,
      bull: start == null ? null : start * (1 + settings.scenarios.bull.growthRate) ** year,
    }));
  }, [current.eps, current.netIncome, settings]);

  function updateScenario(key: ScenarioKey, field: "growthRate" | "exitPe", value: number) {
    setSettings((currentSettings) => currentSettings ? ({
      ...currentSettings,
      scenarios: {
        ...currentSettings.scenarios,
        [key]: { ...currentSettings.scenarios[key], [field]: value },
      },
    }) : null);
  }

  function switchBasis(basis: ValuationBasis) {
    setSettings((currentSettings) => currentSettings ? ({ ...currentSettings, basis }) : null);
    setHistoryMetric(basis === "net_income" ? "net_income" : "eps");
  }

  if (!settings || !results || !defaults) {
    return (
      <div className="empty-state">
        <h2>Not enough to build this model</h2>
        <p>It needs a history of earnings growth, share counts, and a positive P/E. BullCase won&rsquo;t fill those in with guesses.</p>
      </div>
    );
  }

  const earningsLabel = settings.basis === "net_income" ? "Net income" : "EPS";
  const earningsFormat = (value: number | null) => settings.basis === "net_income" ? compactMoney(value) : money(value);
  const basisCagr = settings.basis === "net_income" ? netIncomeCagr : epsCagr;
  const base = results.base;

  return (
    <div className="page-stack valuation-page">
      <PageIntro title="Valuation">
        Set how fast earnings grow and what multiple the market pays at the end. This is a simpler model than Price range, and it starts by assuming past growth and today&rsquo;s multiple both hold. Your numbers are saved in this browser.
      </PageIntro>

      <section className="model" aria-labelledby="model-title">
        <div className="section-heading">
          <h2 id="model-title">
            {base.annualizedReturn == null
              ? "The base case has no return estimate"
              : <>Base case: <mark>{percent(base.annualizedReturn)} a year</mark></>}
          </h2>
          <p className={`change ${valuationTone(base.valuationLabel)}`}>{base.valuationLabel}</p>
        </div>

        <div className="control-row">
          <Segmented label="Valuation basis" value={settings.basis} onChange={switchBasis} options={[{ key: "net_income", label: "Net income" }, { key: "eps", label: "EPS" }]} />
          <label className="inline-field">Years
            <input type="number" min={1} max={10} step={1} value={settings.forecastYears} onChange={(event) => setSettings({ ...settings, forecastYears: Math.min(10, Math.max(1, Math.round(Number(event.target.value)) || 1)) })} />
          </label>
          <label className="inline-field" title="Negative means the company buys back shares">Share count change a year
            <PercentInput value={settings.annualShareChange} min={-20} max={20} onChange={(value) => setSettings({ ...settings, annualShareChange: value })} />
          </label>
          <Button quiet renderIcon={Renew} onClick={() => setSettings(defaults)}>Reset</Button>
        </div>

        <div className="scenario-grid">
          {SCENARIOS.map(({ key, label }) => {
            const result = results[key];
            return (
              <fieldset key={key} className={`scenario ${key}`}>
                <legend>{label} case</legend>
                <div className="scenario-inputs">
                  <label>{earningsLabel} growth a year<PercentInput value={settings.scenarios[key].growthRate} min={-50} max={100} onChange={(value) => updateScenario(key, "growthRate", value)} /></label>
                  <label>P/E at the end<span className="unit-input"><NumberInput value={settings.scenarios[key].exitPe} min={1} max={100} onChange={(value) => updateScenario(key, "exitPe", value)} /><b>x</b></span></label>
                </div>
                <p className="scenario-price"><strong>{money(result.projectedSharePrice)}</strong><small>{result.unavailableReason ?? `share price in ${settings.forecastYears} years`}</small></p>
                <dl>
                  <div><dt>Return a year</dt><dd className={`change ${changeTone(result.annualizedReturn)}`}>{percent(result.annualizedReturn)}</dd></div>
                  <div><dt>Total return</dt><dd>{percent(result.totalUpside, 0)}</dd></div>
                  <div><dt>Net income</dt><dd>{compactMoney(result.projectedNetIncome)}</dd></div>
                  <div><dt>EPS</dt><dd>{money(result.projectedEps)}</dd></div>
                  <div><dt>Market cap</dt><dd>{compactMoney(result.projectedMarketCap)}</dd></div>
                  <div><dt>PEG</dt><dd>{result.pegRatio == null ? "N/A" : result.pegRatio.toFixed(2)}</dd></div>
                </dl>
              </fieldset>
            );
          })}
        </div>
        <p className="fine-print">Under 4% a year counts as overvalued, 4% to 10% as fairly valued, 10% and up as undervalued. Projected value = earnings &times; (1 + growth)<sup>years</sup> &times; ending P/E.</p>
      </section>

      <section aria-labelledby="path-title">
        <SectionHeading id="path-title" title={`${earningsLabel} over ${settings.forecastYears} years`} detail={`From ${earningsFormat(settings.basis === "net_income" ? current.netIncome : current.eps)} (${current.label.toLowerCase().replace("fy", "FY")}). Past growth: ${percent(basisCagr)} a year`} />
        <div role="img" aria-label={`${settings.forecastYears}-year ${earningsLabel} projection for the bear, base and bull cases`}>
          <ResponsiveContainer width="100%" height={300}>
            <LineChart data={projectionData} margin={{ top: 12, right: 8, bottom: 0, left: 0 }}>
              <CartesianGrid stroke="var(--grid)" vertical={false} />
              <XAxis dataKey="year" tickLine={false} axisLine={{ stroke: "var(--line-strong)" }} />
              <YAxis tickFormatter={(value) => settings.basis === "eps" ? `$${Number(value).toFixed(0)}` : axisMoney(Number(value))} tickLine={false} axisLine={false} width={72} />
              <Tooltip contentStyle={CHART_TOOLTIP} formatter={(value) => earningsFormat(Number(value))} />
              <Line dataKey="bull" name="Bull" stroke="var(--up)" strokeWidth={2} dot={false} isAnimationActive={false} />
              <Line dataKey="base" name="Base" stroke="var(--ink)" strokeWidth={2} dot={false} isAnimationActive={false} />
              <Line dataKey="bear" name="Bear" stroke="var(--down)" strokeWidth={2} dot={false} isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
        <div className="chart-legend">
          <span><i style={{ background: "var(--up)" }} />Bull</span><span><i style={{ background: "var(--ink)" }} />Base</span><span><i style={{ background: "var(--down)" }} />Bear</span>
        </div>
      </section>

      <section aria-labelledby="history-title">
        <SectionHeading id="history-title" title="What actually happened" />
        <div className="control-row">
          <Segmented label="Historical metric" value={historyMetric} onChange={setHistoryMetric} options={HISTORY_METRICS} />
          <Segmented label="Reporting frequency" value={frequency} onChange={setFrequency} options={[{ key: "annual", label: "Annual" }, { key: "quarterly", label: "Quarterly", disabled: !quarterly.length }]} />
        </div>
        <div role="img" aria-label={`${frequency} ${HISTORY_METRICS.find((item) => item.key === historyMetric)?.label} history`}>
          <ResponsiveContainer width="100%" height={300}>
            <LineChart data={historyData} margin={{ top: 12, right: 8, bottom: 0, left: 0 }}>
              <CartesianGrid stroke="var(--grid)" vertical={false} />
              <XAxis dataKey="label" tickLine={false} axisLine={{ stroke: "var(--line-strong)" }} minTickGap={22} />
              <YAxis tickFormatter={(value) => chartFormat(value, historyMetric).replace(" shares", "").replace(/\.0(?=[KMBT]$)/, "")} tickLine={false} axisLine={false} width={72} />
              <ReferenceLine y={0} stroke="var(--line-strong)" />
              <Tooltip contentStyle={CHART_TOOLTIP} formatter={(value) => chartFormat(value as number | string, historyMetric)} />
              {historyMetric === "margins" ? (
                <>
                  <Line dataKey="gross" name="Gross margin" stroke="var(--chart-2)" strokeWidth={2} dot={false} isAnimationActive={false} />
                  <Line dataKey="operating" name="Operating margin" stroke="var(--chart-3)" strokeWidth={2} dot={false} isAnimationActive={false} />
                  <Line dataKey="net" name="Net margin" stroke="var(--chart-4)" strokeWidth={2} dot={false} isAnimationActive={false} />
                </>
              ) : <Line dataKey="value" name={HISTORY_METRICS.find((item) => item.key === historyMetric)?.label} stroke="var(--chart-1)" strokeWidth={2} dot={{ r: 3 }} isAnimationActive={false} />}
            </LineChart>
          </ResponsiveContainer>
        </div>
        {historyMetric === "margins" && (
          <div className="chart-legend">
            <span><i style={{ background: "var(--chart-2)" }} />Gross</span><span><i style={{ background: "var(--chart-3)" }} />Operating</span><span><i style={{ background: "var(--chart-4)" }} />Net</span>
          </div>
        )}
        <TableScroll label="Earnings history table">
          <table className="data-table">
            <thead><tr><th scope="col">Period</th><th scope="col">Revenue</th><th scope="col">Net income</th><th scope="col">Net margin</th><th scope="col">EPS</th><th scope="col">Diluted shares</th></tr></thead>
            <tbody>{[...historyPeriods].reverse().map((period, reverseIndex) => {
              const index = historyPeriods.length - 1 - reverseIndex;
              const comparisonIndex = frequency === "quarterly" ? index - 4 : index - 1;
              const previous = comparisonIndex >= 0 ? historyPeriods[comparisonIndex] : null;
              const sequential = frequency === "quarterly" && index > 0 ? historyPeriods[index - 1] : null;
              const growth = (key: "net_income" | "revenue" | "shares" | "eps", prior: FinancialPeriod | null) => periodGrowth(periodValue(period, key), prior ? periodValue(prior, key) : null);
              const cell = (key: "net_income" | "revenue" | "shares" | "eps") => <GrowthCell primary={growth(key, previous)} secondary={sequential ? growth(key, sequential) : undefined} />;
              return (
                <tr key={`${period.fiscal_year}-${period.period_type}`}>
                  <th scope="row">{financialPeriodLabel(period)}</th>
                  <td>{compactMoney(periodValue(period, "revenue"))}{cell("revenue")}</td>
                  <td>{compactMoney(periodValue(period, "net_income"))}{cell("net_income")}</td>
                  <td>{percent(marginValue(period, "net"))}</td>
                  <td>{metricFormat(periodValue(period, "eps"), "eps")}{cell("eps")}</td>
                  <td>{compactShares(periodValue(period, "shares")).replace(" shares", "")}{cell("shares")}</td>
                </tr>
              );
            })}</tbody>
            <tfoot><tr>
              <th scope="row">Growth a year</th>
              <td>{percent(revenueCagr)}</td><td>{percent(netIncomeCagr)}</td><td /><td>{percent(epsCagr)}</td><td>{percent(shareCagr)}</td>
            </tr></tfoot>
          </table>
        </TableScroll>
        <p className="fine-print">Quarterly changes compare with the same quarter a year earlier, then the quarter before (QoQ). N/M means a percentage wouldn&rsquo;t mean anything, usually because one side is a loss.</p>
      </section>
    </div>
  );
}

/** Keeps what the person is typing until it parses, so "-" and "1." don't jump. */
function NumberInput({ value, min, max, onChange }: { value: number; min: number; max: number; onChange: (value: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <input
      type="number"
      min={min}
      max={max}
      step={0.5}
      value={draft ?? value.toFixed(1)}
      onChange={(event) => {
        setDraft(event.target.value);
        const next = Number(event.target.value);
        if (event.target.value.trim() && Number.isFinite(next)) onChange(Math.min(max, Math.max(min, next)));
      }}
      onBlur={() => setDraft(null)}
    />
  );
}

function PercentInput({ value, min, max, onChange }: { value: number; min: number; max: number; onChange: (value: number) => void }) {
  return <span className="unit-input"><NumberInput value={value * 100} min={min} max={max} onChange={(next) => onChange(next / 100)} /><b>%</b></span>;
}
