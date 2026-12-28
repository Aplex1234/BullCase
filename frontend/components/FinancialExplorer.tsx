"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { compactMoney, percent, signedPercent } from "@/lib/format";
import {
  availableFinancialSeries,
  buildFinancialExplorerData,
  buildFinancialGrowthData,
  FINANCIAL_GROUPS,
  financialGrowthValue,
  financialMetricValue,
  financialPeriodLabel,
  formatScaledMoney,
  getFinancialScale,
  type FinancialGrowthMode,
  type FinancialGroupKey,
  type FinancialMetricKey,
  type FinancialScaleUnit,
} from "@/lib/financials";
import type { FinancialPeriod } from "@/lib/types";
import { CHART_TOOLTIP } from "../lib/chart-theme";
import { Segmented, TableScroll } from "./PagePrimitives";

function formatChartValue(value: number | string, unit: "money" | "percent", scaleUnit: FinancialScaleUnit = "B") {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return "N/A";
  return unit === "percent" ? `${numeric.toFixed(1)}%` : formatScaledMoney(numeric, scaleUnit);
}

function formatRawValue(value: number | null, unit: "money" | "percent") {
  if (value == null) return "N/A";
  return unit === "percent" ? percent(value) : compactMoney(value);
}

function formatGrowthChartValue(value: number | string, unit: "money" | "percent") {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return "N/A";
  return unit === "percent" ? `${numeric.toFixed(1)} pts` : `${numeric.toFixed(1)}%`;
}

function changeBadge(current: number | null, previous: number | null, unit: "money" | "percent", label: "YoY" | "QoQ") {
  const value = financialGrowthValue(current, previous, unit);
  if (value == null) return { label, value: "N/M", tone: "flat" } as const;
  const formatted = unit === "percent"
    ? signedPercent(value / 100, 1).replace("%", " pts")
    : signedPercent(value / 100, 1);
  return {
    label,
    value: formatted,
    tone: value > 0 ? "up" : value < 0 ? "down" : "flat",
  } as const;
}

export function FinancialExplorer({
  annualPeriods,
  quarterlyPeriods,
}: {
  annualPeriods: FinancialPeriod[];
  quarterlyPeriods: FinancialPeriod[];
}) {
  const [groupKey, setGroupKey] = useState<FinancialGroupKey>("income");
  const [frequency, setFrequency] = useState<"annual" | "quarterly">("annual");
  const [chartMode, setChartMode] = useState<"values" | FinancialGrowthMode>("values");
  const [hiddenSeries, setHiddenSeries] = useState<FinancialMetricKey[]>([]);
  const periods = frequency === "quarterly" ? quarterlyPeriods : annualPeriods;
  const group = FINANCIAL_GROUPS.find((item) => item.key === groupKey) ?? FINANCIAL_GROUPS[0];
  const availableSeries = useMemo(() => availableFinancialSeries(periods, group), [periods, group]);
  const scale = useMemo(() => getFinancialScale(periods, group), [periods, group]);
  const data = useMemo(
    () => chartMode === "values"
      ? buildFinancialExplorerData(periods, group, scale.factor)
      : buildFinancialGrowthData(periods, group, chartMode),
    [periods, group, chartMode, scale.factor],
  );
  const visibleSeries = availableSeries.filter((series) => !hiddenSeries.includes(series.key));
  const chartIsGrowth = chartMode !== "values";
  const chartModeLabel = chartMode === "yoy" ? "year-over-year growth" : chartMode === "qoq" ? "quarter-over-quarter growth" : `reported values (${scale.label})`;

  useEffect(() => setHiddenSeries([]), [groupKey, frequency]);
  useEffect(() => {
    if (frequency === "annual") setChartMode("values");
  }, [frequency]);

  function toggleSeries(key: FinancialMetricKey) {
    const isHidden = hiddenSeries.includes(key);
    if (!isHidden && visibleSeries.length === 1) return;
    setHiddenSeries((current) =>
      current.includes(key) ? current.filter((item) => item !== key) : [...current, key],
    );
  }

  return (
    <div className="financial-explorer">
      <div className="control-row">
        <Segmented label="Statement" value={groupKey} onChange={setGroupKey} options={FINANCIAL_GROUPS.map((item) => ({ key: item.key, label: item.label }))} />
        <Segmented label="Reporting frequency" value={frequency} onChange={setFrequency} options={[
          { key: "annual", label: "Annual" },
          { key: "quarterly", label: "Quarterly", disabled: !quarterlyPeriods.length },
        ]} />
        {frequency === "quarterly" && (
          <Segmented label="Chart view" value={chartMode} onChange={setChartMode} options={[
            { key: "values", label: "Values" },
            { key: "yoy", label: "Change on year" },
            { key: "qoq", label: "Change on quarter" },
          ]} />
        )}
      </div>

      {availableSeries.length ? (
        <>
          <div className="series-controls" aria-label={`${group.label} chart series`}>
            {availableSeries.map((series) => {
              const active = !hiddenSeries.includes(series.key);
              return (
                <button
                  key={series.key}
                  type="button"
                  aria-pressed={active}
                  className={active ? "active" : ""}
                  onClick={() => toggleSeries(series.key)}
                >
                  <i style={{ background: !chartIsGrowth && series.chart === "bar" ? "var(--bar)" : series.color }} aria-hidden="true" />
                  {series.label}
                </button>
              );
            })}
          </div>

          <div
            className="explorer-chart"
            role="img"
            aria-label={`${group.label} ${chartModeLabel} from ${periods[0] ? financialPeriodLabel(periods[0]) : "the first available period"} through ${periods.at(-1) ? financialPeriodLabel(periods.at(-1)!) : "the latest period"}`}
          >
            <ResponsiveContainer width="100%" height={360}>
              <ComposedChart data={data} margin={{ top: 16, right: 8, bottom: 4, left: 0 }}>
                <CartesianGrid stroke="var(--grid)" vertical={false} />
                <XAxis
                  dataKey="label"
                  tickLine={false}
                  axisLine={{ stroke: "var(--line-strong)" }}
                  tickMargin={10}
                />
                <YAxis
                  tickFormatter={(value) => chartIsGrowth ? formatGrowthChartValue(value, group.unit) : formatChartValue(value, group.unit, scale.unit).replace(".0", "")}
                  tickLine={false}
                  axisLine={false}
                  tickMargin={8}
                  width={76}
                />
                <ReferenceLine y={0} stroke="var(--line-strong)" />
                <Tooltip
                  cursor={{ fill: "var(--hover)" }}
                  contentStyle={CHART_TOOLTIP}
                  formatter={(value) => chartIsGrowth ? formatGrowthChartValue(value as number | string, group.unit) : formatChartValue(value as number | string, group.unit, scale.unit)}
                />
                {visibleSeries.map((series) =>
                  !chartIsGrowth && series.chart === "bar" ? (
                    <Bar
                      key={series.key}
                      dataKey={series.key}
                      name={series.label}
                      fill="var(--bar)"
                      radius={[3, 3, 0, 0]}
                      maxBarSize={44}
                      isAnimationActive={false}
                    />
                  ) : (
                    <Line
                      key={series.key}
                      type="monotone"
                      dataKey={series.key}
                      name={chartIsGrowth ? `${series.label} ${chartMode === "yoy" ? "YoY" : "QoQ"}` : series.label}
                      stroke={series.color}
                      strokeWidth={2}
                      dot={{ r: 3, fill: "var(--surface)", strokeWidth: 2 }}
                      activeDot={{ r: 5 }}
                      connectNulls={false}
                      isAnimationActive={false}
                    />
                  ),
                )}
              </ComposedChart>
            </ResponsiveContainer>
          </div>

          <TableScroll label={`${group.label} table`}>
            <table className="data-table">
              <thead>
                <tr>
                  <th>{frequency === "quarterly" ? "Fiscal quarter" : "Fiscal year"}</th>
                  {availableSeries.map((series) => <th key={series.key}>{series.label}</th>)}
                </tr>
              </thead>
              <tbody>
                {periods.map((period, index) => ({ period, index })).reverse().map(({ period, index }) => (
                  <tr key={`${period.fiscal_year}-${period.period_type}`}>
                    <th>{financialPeriodLabel(period)}</th>
                    {availableSeries.map((series) => {
                      const value = financialMetricValue(period, series.key);
                      const yoyPeriod = periods[index - (frequency === "quarterly" ? 4 : 1)];
                      const priorQuarter = periods[index - 1];
                      const yoy = yoyPeriod ? changeBadge(value, financialMetricValue(yoyPeriod, series.key), group.unit, "YoY") : null;
                      const qoq = frequency === "quarterly" ? changeBadge(value, priorQuarter ? financialMetricValue(priorQuarter, series.key) : null, group.unit, "QoQ") : null;
                      return (
                        <td key={series.key}>
                          <span>{formatRawValue(value, group.unit)}</span>
                          {(yoy || qoq) && (
                            <span className="cell-changes">
                              {[yoy, qoq].filter((change) => change != null).map((change) => change && (
                                <small key={change.label} className={`change ${change.tone}`}>{change.value} {change.label}</small>
                              ))}
                            </span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </TableScroll>
        </>
      ) : (
        <div className="empty-state">
          <h3>No {group.shortLabel.toLowerCase()} figures</h3>
          <p>This company didn&rsquo;t report these in a standard format.</p>
        </div>
      )}
    </div>
  );
}
