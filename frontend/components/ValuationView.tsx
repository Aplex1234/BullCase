"use client";

import { useState } from "react";

import { money, percent } from "@/lib/format";
import type { Analysis } from "@/lib/types";
import { MultipleValuationView } from "./MultipleValuationView";
import { DataRow, SectionHeading } from "./PagePrimitives";
import { ValueRuler } from "./ValueRuler";

export function ValuationView({ analysis }: { analysis: Analysis }) {
  return (
    <div className="page-stack">
      <FairValue analysis={analysis} />
      <MultipleValuationView analysis={analysis} />
    </div>
  );
}

function FairValue({ analysis }: { analysis: Analysis }) {
  const [discount, setDiscount] = useState(15);
  const { headline, valuation } = analysis;
  const price = analysis.quote.price;
  const base = headline.base_value ?? headline.fair_value;

  if (base == null) {
    return (
      <section aria-labelledby="range-title">
        <SectionHeading id="range-title" title="No fair value for this one" />
        <p className="prose">{valuation.methodology}</p>
      </section>
    );
  }

  const { assumptions, methods, reverse_dcf: reverseDcf } = valuation;
  const entryPrice = base * (1 - discount / 100);
  const gap = price > 0 ? entryPrice / price - 1 : null;
  const inputId = `entry-discount-${analysis.company.ticker}`;
  return (
    <>
      <section aria-labelledby="range-title">
        <SectionHeading id="range-title" title="What a share could be worth" detail="Model estimates, not targets" />
        <ValueRuler price={price} bear={headline.bear_value} base={base} bull={headline.bull_value} />
      </section>
      <div className="three-column">
        <section aria-labelledby="methods-title">
          <SectionHeading id="methods-title" title="Four methods" />
          <DataRow label="Discounted cash flow" value={money(methods.dcf)} />
          <DataRow label="Peer multiples" value={money(methods.comparable_companies)} />
          <DataRow label="Growth adjusted" value={money(methods.growth_adjusted)} />
          <DataRow label="Normalized multiple" value={money(methods.normalized_multiple)} />
        </section>
        <section aria-labelledby="inputs-title">
          <SectionHeading id="inputs-title" title="Assumptions" />
          <DataRow label="Revenue growth" value={percent(assumptions.revenue_growth)} />
          <DataRow label="Growth priced in today" value={percent(reverseDcf.implied_revenue_growth)} />
          <DataRow label="Free cash flow margin" value={percent(assumptions.fcf_margin)} />
          <DataRow label="Discount rate" value={percent(assumptions.wacc)} />
        </section>
        <section aria-labelledby="entry-title" className="entry">
          <SectionHeading id="entry-title" title="Your entry price" />
          <p className="entry-result">
            {money(entryPrice)}
            {gap != null && <small>{percent(Math.abs(gap))} {gap > 0 ? "above" : "below"} today&rsquo;s price</small>}
          </p>
          <label htmlFor={inputId}><b>{discount}%</b> below the base case</label>
          <input id={inputId} type="range" min="0" max="50" step="1" value={discount} onChange={(event) => setDiscount(Number(event.target.value))} />
        </section>
      </div>
    </>
  );
}
