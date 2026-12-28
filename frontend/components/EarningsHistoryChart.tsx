"use client";

import { useMemo, useState } from "react";
import { Bar, CartesianGrid, Cell, ComposedChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

import { financialPeriodLabel } from "@/lib/financials";
import { money } from "@/lib/format";
import type { FinancialPeriod } from "@/lib/types";
import { CHART_TOOLTIP } from "../lib/chart-theme";
import { SectionHeading, Segmented } from "./PagePrimitives";

export function EarningsHistoryChart({ annual, quarterly }: { annual: FinancialPeriod[]; quarterly: FinancialPeriod[] }) {
  const [frequency, setFrequency] = useState<"annual" | "quarterly">("annual");
  const periods = frequency === "annual" ? annual : quarterly;
  const data = useMemo(() => periods
    .filter((period) => period.values.diluted_eps != null)
    .map((period) => ({ label: financialPeriodLabel(period), eps: period.values.diluted_eps! })), [periods]);

  return (
    <section aria-labelledby="eps-title">
      <SectionHeading id="eps-title" title="Earnings per share">
        <Segmented label="Reporting frequency" value={frequency} onChange={setFrequency} options={[
          { key: "annual", label: "Annual" },
          { key: "quarterly", label: "Quarterly", disabled: !quarterly.some((period) => period.values.diluted_eps != null) },
        ]} />
      </SectionHeading>
      {data.length ? (
        <div role="img" aria-label={`Diluted earnings per share: ${data.map((point) => `${point.label} ${money(point.eps)}`).join(", ")}`}>
          <ResponsiveContainer width="100%" height={300}>
            <ComposedChart data={data} margin={{ top: 12, right: 0, bottom: 0, left: 0 }}>
              <CartesianGrid stroke="var(--grid)" vertical={false} />
              <XAxis dataKey="label" tickLine={false} axisLine={{ stroke: "var(--line-strong)" }} minTickGap={16} />
              <YAxis tickFormatter={(value) => money(Number(value), 2)} tickLine={false} axisLine={false} width={64} />
              <ReferenceLine y={0} stroke="var(--line-strong)" />
              <Tooltip cursor={{ fill: "var(--hover)" }} contentStyle={CHART_TOOLTIP} formatter={(value) => [money(Number(value)), "Diluted EPS"]} />
              <Bar dataKey="eps" radius={[3, 3, 0, 0]} maxBarSize={44} isAnimationActive={false}>
                {data.map((point) => <Cell key={point.label} fill={point.eps < 0 ? "var(--down)" : "var(--chart-1)"} />)}
              </Bar>
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      ) : <p className="quiet-message">This company doesn&rsquo;t report earnings per share in a standard format.</p>}
    </section>
  );
}
