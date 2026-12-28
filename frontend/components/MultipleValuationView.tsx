"use client";

import { useEffect, useMemo, useState } from "react";
import { Button } from "./BullCasePrimitives";
import Renew from "@carbon/icons-react/es/Renew.js";

import { changeTone, money, percent } from "@/lib/format";
import {
  buildDefaultMultipleSettings,
  calculateCagr,
  projectMultipleValuation,
  type MultipleValuationResult,
  type MultipleValuationSettings,
  type ScenarioKey,
  type ValuationBasis,
} from "../lib/multiple-valuation";
import { SectionHeading, Segmented } from "./PagePrimitives";
import type { Analysis, FinancialPeriod } from "@/lib/types";

const SCENARIOS: Array<{ key: ScenarioKey; label: string }> = [
  { key: "bear", label: "Bear" },
  { key: "base", label: "Base" },
  { key: "bull", label: "Bull" },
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

export function MultipleValuationView({ analysis }: { analysis: Analysis }) {
  const annual = analysis.financials;
  const quarterly = analysis.quarterly_financials;
  const current = useMemo(() => latestTrailingValues(annual, quarterly), [annual, quarterly]);
  const netIncomeCagr = useMemo(() => seriesCagr(annual, "net_income"), [annual]);
  const shareCagr = useMemo(() => seriesCagr(annual, "shares"), [annual]);
  const defaults = useMemo(() => buildDefaultMultipleSettings({
    basisCagr: netIncomeCagr,
    shareCagr,
    currentPe: finite(analysis.metrics.pe),
  }), [analysis.metrics.pe, netIncomeCagr, shareCagr]);
  const [settings, setSettings] = useState<MultipleValuationSettings | null>(defaults);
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
  }

  if (!settings || !results || !defaults) {
    return (
      <section>
        <SectionHeading title="Try your own numbers" />
        <p className="quiet-message">This needs a history of earnings growth, share counts and a positive P/E, which this company doesn&rsquo;t have.</p>
      </section>
    );
  }

  const base = results.base;

  return (
    <section className="model" aria-labelledby="model-title">
      <SectionHeading
        id="model-title"
        title="Try your own numbers"
        detail={base.annualizedReturn == null ? "The base case has no return estimate" : `Base case returns ${percent(base.annualizedReturn)} a year`}
      />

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
                <label>Growth a year<PercentInput value={settings.scenarios[key].growthRate} min={-50} max={100} onChange={(value) => updateScenario(key, "growthRate", value)} /></label>
                <label>P/E at the end<span className="unit-input"><NumberInput value={settings.scenarios[key].exitPe} min={1} max={100} onChange={(value) => updateScenario(key, "exitPe", value)} /><b>x</b></span></label>
              </div>
              <p className="scenario-price"><strong>{money(result.projectedSharePrice)}</strong><small>{result.unavailableReason ?? `share price in ${settings.forecastYears} years`}</small></p>
              <dl>
                <div><dt>Return a year</dt><dd className={`change ${changeTone(result.annualizedReturn)}`}>{percent(result.annualizedReturn)}</dd></div>
                <div><dt>Total return</dt><dd>{percent(result.totalUpside, 0)}</dd></div>
                <div><dt>EPS</dt><dd>{money(result.projectedEps)}</dd></div>
              </dl>
            </fieldset>
          );
        })}
      </div>
    </section>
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
