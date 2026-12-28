export type ValuationBasis = "net_income" | "eps";
export type ScenarioKey = "bear" | "base" | "bull";

export type MultipleScenarioInput = {
  growthRate: number;
  exitPe: number;
};

export type MultipleValuationInput = {
  basis: ValuationBasis;
  forecastYears: number;
  currentNetIncome: number | null;
  currentEps: number | null;
  currentShares: number | null;
  currentPrice: number | null;
  currentMarketCap: number | null;
  annualShareChange: number;
  scenario: MultipleScenarioInput;
};

export type MultipleValuationResult = {
  projectedNetIncome: number | null;
  projectedEps: number | null;
  projectedShares: number | null;
  projectedMarketCap: number | null;
  projectedSharePrice: number | null;
  totalUpside: number | null;
  annualizedReturn: number | null;
  pegRatio: number | null;
  valuationLabel: "Undervalued" | "Fairly valued" | "Overvalued" | "Unavailable";
  unavailableReason: string | null;
};

export type MultipleValuationSettings = {
  basis: ValuationBasis;
  forecastYears: number;
  annualShareChange: number;
  scenarios: Record<ScenarioKey, MultipleScenarioInput>;
};

const finiteOrNull = (value: number | null | undefined) =>
  value != null && Number.isFinite(value) ? value : null;

export function compoundValue(value: number | null, annualRate: number, years: number) {
  if (value == null || !Number.isFinite(value) || !Number.isFinite(annualRate) || years < 0) return null;
  const multiplier = (1 + annualRate) ** years;
  return Number.isFinite(multiplier) ? value * multiplier : null;
}

export function impliedValuationLabel(annualizedReturn: number | null): MultipleValuationResult["valuationLabel"] {
  if (annualizedReturn == null || !Number.isFinite(annualizedReturn)) return "Unavailable";
  if (annualizedReturn >= 0.10) return "Undervalued";
  if (annualizedReturn >= 0.04) return "Fairly valued";
  return "Overvalued";
}

export function projectMultipleValuation(input: MultipleValuationInput): MultipleValuationResult {
  const years = Math.max(1, Math.round(input.forecastYears));
  const shares = compoundValue(finiteOrNull(input.currentShares), input.annualShareChange, years);
  const projectedBasis = compoundValue(
    input.basis === "net_income" ? finiteOrNull(input.currentNetIncome) : finiteOrNull(input.currentEps),
    input.scenario.growthRate,
    years,
  );

  let projectedNetIncome: number | null = null;
  let projectedEps: number | null = null;
  let projectedMarketCap: number | null = null;
  let projectedSharePrice: number | null = null;
  const hasPositiveEarnings = projectedBasis != null && projectedBasis > 0;
  const hasUsableMultiple = Number.isFinite(input.scenario.exitPe) && input.scenario.exitPe > 0;

  if (input.basis === "net_income" && hasPositiveEarnings && hasUsableMultiple) {
    projectedNetIncome = projectedBasis;
    projectedMarketCap = projectedBasis == null ? null : projectedBasis * input.scenario.exitPe;
    projectedEps = projectedNetIncome != null && shares != null && shares > 0
      ? projectedNetIncome / shares
      : null;
    projectedSharePrice = projectedMarketCap != null && shares != null && shares > 0
      ? projectedMarketCap / shares
      : null;
  } else if (input.basis === "eps" && hasPositiveEarnings && hasUsableMultiple) {
    projectedEps = projectedBasis;
    projectedSharePrice = projectedBasis == null ? null : projectedBasis * input.scenario.exitPe;
    projectedNetIncome = projectedEps != null && shares != null ? projectedEps * shares : null;
    projectedMarketCap = projectedSharePrice != null && shares != null
      ? projectedSharePrice * shares
      : null;
  }

  const marketCap = finiteOrNull(input.currentMarketCap);
  const price = finiteOrNull(input.currentPrice);
  // A shareholder's return follows the share price, which includes buybacks and
  // dilution. Market cap is only a fallback when the share count is unknown.
  const totalUpside = projectedSharePrice != null && price != null && price > 0
    ? projectedSharePrice / price - 1
    : projectedMarketCap != null && marketCap != null && marketCap > 0
      ? projectedMarketCap / marketCap - 1
      : null;
  const annualizedReturn = totalUpside != null && totalUpside > -1
    ? (1 + totalUpside) ** (1 / years) - 1
    : null;
  const pegRatio = hasPositiveEarnings && hasUsableMultiple && input.scenario.growthRate > 0
    ? input.scenario.exitPe / (input.scenario.growthRate * 100)
    : null;

  return {
    projectedNetIncome,
    projectedEps,
    projectedShares: shares,
    projectedMarketCap,
    projectedSharePrice,
    totalUpside,
    annualizedReturn,
    pegRatio,
    valuationLabel: impliedValuationLabel(annualizedReturn),
    unavailableReason: !hasPositiveEarnings
      ? "A positive earnings base is required before a P/E valuation is meaningful."
      : !hasUsableMultiple
        ? "A positive exit P/E is required."
        : null,
  };
}

export function calculateCagr(start: number | null, end: number | null, periods: number) {
  if (start == null || end == null || start <= 0 || end <= 0 || periods <= 0) return null;
  const value = (end / start) ** (1 / periods) - 1;
  return Number.isFinite(value) ? value : null;
}

export function periodGrowth(current: number | null, previous: number | null) {
  if (current == null || previous == null || current < 0 || previous <= 0) return null;
  const value = current / previous - 1;
  return Number.isFinite(value) ? value : null;
}

export function buildDefaultMultipleSettings({
  basisCagr,
  shareCagr,
  currentPe,
}: {
  basisCagr: number | null;
  shareCagr: number | null;
  currentPe: number | null;
}): MultipleValuationSettings | null {
  if (basisCagr == null || shareCagr == null || currentPe == null || currentPe <= 0) return null;
  const baseGrowth = Math.min(0.35, Math.max(-0.10, basisCagr));
  const basePe = Math.min(60, Math.max(8, currentPe));
  return {
    basis: "net_income",
    forecastYears: 5,
    annualShareChange: Math.min(0.10, Math.max(-0.15, shareCagr)),
    scenarios: {
      bear: { growthRate: Math.max(-0.20, baseGrowth - 0.05), exitPe: Math.max(5, basePe - 5) },
      base: { growthRate: baseGrowth, exitPe: basePe },
      bull: { growthRate: Math.min(0.60, baseGrowth + 0.05), exitPe: Math.min(80, basePe + 5) },
    },
  };
}
