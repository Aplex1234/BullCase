"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Area,
  CartesianGrid,
  ComposedChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { fetchStockPriceHistory } from "@/lib/api";
import { changeTone, money, signedPercent } from "@/lib/format";
import type { StockPriceHistory } from "@/lib/types";
import { CHART_TOOLTIP } from "../lib/chart-theme";

type ChartRange = "1d" | "1w" | "1m" | "3m" | "6m" | "1y" | "5y" | "max";
type SourceRange = "1d" | "1y" | "5y" | "max";

const RANGE_DAYS: Partial<Record<ChartRange, number>> = { "1w": 7, "1m": 31, "3m": 93, "6m": 186, "1y": 366 };
const RANGE_LABELS: Array<{ key: ChartRange; label: string }> = [
  { key: "1d", label: "1D" },
  { key: "1w", label: "1W" },
  { key: "1m", label: "1M" },
  { key: "3m", label: "3M" },
  { key: "6m", label: "6M" },
  { key: "1y", label: "1Y" },
  { key: "5y", label: "5Y" },
  { key: "max", label: "Max" },
];
const readableDateFormatter = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});
const intradayDateFormatter = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
  timeZone: "America/New_York",
  timeZoneName: "short",
});
const intradayAxisFormatter = new Intl.DateTimeFormat("en-US", {
  hour: "numeric",
  minute: "2-digit",
  timeZone: "America/New_York",
});
const marketSessionFormatter = new Intl.DateTimeFormat("en-US", {
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
  timeZone: "America/New_York",
});
function readableDate(value: string): string {
  const timestamp = value.includes("T") ? value : `${value}T00:00:00Z`;
  return readableDateFormatter.format(new Date(timestamp));
}

function readableIntradayTime(value: string): string {
  return intradayDateFormatter.format(new Date(value));
}

function isRegularMarketSession(value: string): boolean {
  const parts = marketSessionFormatter.formatToParts(new Date(value));
  const hour = Number(parts.find((part) => part.type === "hour")?.value ?? 0);
  const minute = Number(parts.find((part) => part.type === "minute")?.value ?? 0);
  const minutesAfterMidnight = hour * 60 + minute;
  return minutesAfterMidnight >= 9 * 60 + 30 && minutesAfterMidnight <= 16 * 60;
}

export function StockPriceChart({ ticker }: { ticker: string }) {
  const [histories, setHistories] = useState<Record<string, StockPriceHistory>>({});
  const [range, setRange] = useState<ChartRange>("1y");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const sourceRange: SourceRange = range === "1d" || range === "5y" || range === "max" ? range : "1y";
  const historyKey = `${ticker}:${sourceRange}`;
  const history = histories[historyKey] ?? null;
  const error = errors[historyKey] ?? null;

  useEffect(() => {
    if (history) return;
    const controller = new AbortController();
    setErrors((current) => {
      if (!(historyKey in current)) return current;
      const next = { ...current };
      delete next[historyKey];
      return next;
    });
    fetchStockPriceHistory(ticker, sourceRange, controller.signal)
      .then((nextHistory) => {
        setHistories((current) => {
          const next = { ...current, [historyKey]: nextHistory };
          const keys = Object.keys(next);
          if (keys.length <= 12) return next;
          return Object.fromEntries(keys.slice(-12).map((key) => [key, next[key]]));
        });
      })
      .catch((reason) => {
        if (!controller.signal.aborted) {
          setErrors((current) => ({
            ...current,
            [historyKey]: reason instanceof Error ? reason.message : "Price history failed.",
          }));
        }
      });
    return () => controller.abort();
  }, [history, historyKey, sourceRange, ticker]);

  const points = useMemo(() => {
    if (!history?.points.length) return [];
    const days = RANGE_DAYS[range];
    if (days == null) return history.points;
    const latest = new Date(`${history.points.at(-1)!.date}T00:00:00Z`);
    const cutoff = new Date(latest);
    cutoff.setUTCDate(cutoff.getUTCDate() - days);
    const cutoffIso = cutoff.toISOString().slice(0, 10);
    return history.points.filter((point) => point.date >= cutoffIso);
  }, [history, range]);
  const chartPoints = useMemo(() => points.map((point, index) => {
    if (range !== "1d") return point;
    const regularSession = isRegularMarketSession(point.date);
    const previousRegularSession = index > 0
      ? isRegularMarketSession(points[index - 1].date)
      : regularSession;
    const sessionChanged = previousRegularSession !== regularSession;
    return {
      ...point,
      regularClose: regularSession || sessionChanged ? point.close : null,
      extendedClose: !regularSession || sessionChanged ? point.close : null,
    };
  }), [points, range]);

  const first = points[0];
  const latest = points.at(-1);
  const absoluteChange = first && latest ? latest.close - first.close : null;
  const percentageChange = first && latest && first.close ? absoluteChange! / first.close : null;
  const high = points.length ? Math.max(...points.map((point) => point.high)) : null;
  const low = points.length ? Math.min(...points.map((point) => point.low)) : null;
  const positive = (absoluteChange ?? 0) >= 0;
  const axisDate = (value: string) => {
    if (range === "1d") return intradayAxisFormatter.format(new Date(value));
    if (range === "5y" || range === "max") return new Date(`${value}T00:00:00Z`).getUTCFullYear().toString();
    return readableDate(value).replace(/, \d{4}/, "");
  };

  const tone = changeTone(absoluteChange);
  const lineColor = positive ? "var(--up)" : "var(--down)";

  return (
    <section className="price-chart" aria-labelledby="price-chart-title">
      <div className="section-heading">
        <h2 id="price-chart-title">Share price</h2>
        {history && <p><span className={`change ${tone}`}>{signedPercent(percentageChange, 1)}</span> over this period</p>}
        <div className="segmented" role="group" aria-label="Price chart range">
          {RANGE_LABELS.map((item) => (
            <button key={item.key} type="button" aria-pressed={range === item.key} onClick={() => setRange(item.key)}>{item.label}</button>
          ))}
        </div>
      </div>
      {error ? (
        <div className="chart-message"><strong>No price chart right now</strong><span>{error}</span></div>
      ) : !history ? (
        <div className="deferred-panel" role="status" aria-label="Loading prices" />
      ) : (
        <>
          <div role="img" aria-label={`${ticker} share price, ${money(first?.close)} to ${money(latest?.close)}, high ${money(high)}, low ${money(low)}${range === "1d" ? ", including extended hours" : ""}`}>
            <ResponsiveContainer width="100%" height={320}>
              <ComposedChart data={chartPoints} margin={{ top: 12, right: 0, bottom: 0, left: 0 }}>
                <CartesianGrid stroke="var(--grid)" vertical={false} />
                <XAxis dataKey="date" minTickGap={56} tickMargin={8} tickLine={false} axisLine={{ stroke: "var(--line-strong)" }} tickFormatter={(value) => axisDate(String(value))} />
                <YAxis orientation="right" domain={["auto", "auto"]} tickLine={false} axisLine={false} width={58} tickFormatter={(value) => money(Number(value), (high ?? 0) < 20 ? 2 : 0)} />
                <Tooltip
                  labelFormatter={(value) => range === "1d" ? readableIntradayTime(String(value)) : readableDate(String(value))}
                  formatter={(value, name) => [money(Number(value)), String(name)]}
                  contentStyle={CHART_TOOLTIP}
                />
                {range === "1d" ? (
                  <>
                    <Area type="linear" dataKey="regularClose" name="Regular session" stroke={lineColor} fill={lineColor} fillOpacity={0.08} strokeWidth={2} dot={false} activeDot={{ r: 4 }} isAnimationActive={false} />
                    <Area type="linear" dataKey="extendedClose" name="Extended hours" stroke="var(--ink-3)" fill="var(--ink-3)" fillOpacity={0.06} strokeWidth={2} dot={false} activeDot={{ r: 4 }} isAnimationActive={false} />
                  </>
                ) : (
                  <Area type="linear" dataKey="close" name="Close" stroke={lineColor} fill={lineColor} fillOpacity={0.08} strokeWidth={2} dot={false} activeDot={{ r: 4 }} isAnimationActive={false} />
                )}
              </ComposedChart>
            </ResponsiveContainer>
          </div>
          <div className="chart-foot">
            {range === "1d" ? (
              <div className="chart-legend" aria-label="Trading session colors">
                <span><i style={{ background: lineColor }} />Regular session</span>
                <span><i style={{ background: "var(--ink-3)" }} />Pre-market / after-hours</span>
              </div>
            ) : <span>High {money(high)}, low {money(low)}</span>}
            <a href={history.source_url} target="_blank" rel="noreferrer">Price source</a>
          </div>
        </>
      )}
    </section>
  );
}
