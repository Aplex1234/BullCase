"use client";

import { useMemo } from "react";
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { FinancialPeriod } from "@/lib/types";
import { CHART_TOOLTIP } from "../lib/chart-theme";
import { buildFinancialChartData, formatScaledMoney, getFinancialScale } from "@/lib/chart";

export function FinancialChart({ periods }: { periods: FinancialPeriod[] }) {
  const scale = useMemo(() => getFinancialScale(periods), [periods]);
  const data = useMemo(() => buildFinancialChartData(periods, scale.factor), [periods, scale.factor]);

  // Banks, for example, report neither series, and an empty legend entry reads as a broken chart.
  const has = (key: "freeCashFlow" | "operatingIncome") => data.some((point) => point[key] != null);

  return (
    <div role="img" aria-label={`Revenue, free cash flow and operating income history (${scale.label})`}>
      <ResponsiveContainer width="100%" height={300}>
        <ComposedChart data={data} margin={{ top: 16, right: 8, bottom: 0, left: 0 }}>
          <CartesianGrid stroke="var(--grid)" vertical={false} />
          <XAxis dataKey="year" tickLine={false} axisLine={{ stroke: "var(--line-strong)" }} />
          <YAxis tickFormatter={(val) => formatScaledMoney(val, scale.unit).replace(/^\$0\.0.*$/, "$$0").replace(".0", "")} tickLine={false} axisLine={false} width={68} />
          <Tooltip
            contentStyle={CHART_TOOLTIP}
            cursor={{ fill: "var(--hover)" }}
            formatter={(value) => formatScaledMoney(value as number | string, scale.unit)}
          />
          <Legend iconType="square" />
          <Bar dataKey="revenue" name="Revenue" fill="var(--bar)" radius={[3, 3, 0, 0]} maxBarSize={44} isAnimationActive={false} />
          {has("freeCashFlow") && <Line type="monotone" dataKey="freeCashFlow" name="Free cash flow" stroke="var(--chart-2)" strokeWidth={2} dot={{ r: 3 }} connectNulls={false} isAnimationActive={false} />}
          {has("operatingIncome") && <Line type="monotone" dataKey="operatingIncome" name="Operating income" stroke="var(--chart-1)" strokeWidth={2} dot={{ r: 3 }} connectNulls={false} isAnimationActive={false} />}
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}
