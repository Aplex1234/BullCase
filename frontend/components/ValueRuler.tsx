import type { CSSProperties } from "react";
import { money } from "@/lib/format";
import { spreadLabels } from "../lib/ruler";

type Mark = { key: "bear" | "base" | "bull"; label: string; value: number };

export function ValueRuler({ price, bear, base, bull }: {
  price: number;
  bear: number | null;
  base: number | null;
  bull: number | null;
}) {
  const marks = [
    { key: "bear", label: "Bear case", value: bear },
    { key: "base", label: "Base case", value: base },
    { key: "bull", label: "Bull case", value: bull },
  ].filter((mark): mark is Mark => mark.value != null && Number.isFinite(mark.value))
    .sort((left, right) => left.value - right.value);
  if (!marks.length || !Number.isFinite(price)) return null;

  const low = Math.min(price, marks[0].value);
  const high = Math.max(price, marks[marks.length - 1].value);
  const padding = (high - low || high || 1) * 0.08;
  const position = (value: number) => ((value - low + padding) / (high - low + padding * 2)) * 100;
  const positions = marks.map((mark) => position(mark.value));
  // Labels take a larger share of a phone's width, so they need a wider gap there.
  const wideLabels = spreadLabels(positions, 9);
  const narrowLabels = spreadLabels(positions, 27);
  const start = position(marks[0].value);
  const end = position(marks[marks.length - 1].value);
  const baseMark = marks.find((mark) => mark.key === "base");
  const middle = baseMark ? position(baseMark.value) : (start + end) / 2;
  const pricePosition = position(price);
  const summary = `Today's price ${money(price)}. ${marks.map((mark) => `${mark.label} ${money(mark.value)}`).join(". ")}.`;

  return (
    <div className="ruler" role="img" aria-label={summary}>
      <div className="ruler-price" style={{ left: `${pricePosition}%` }} data-edge={pricePosition < 14 ? "start" : pricePosition > 86 ? "end" : undefined}>
        <span>Today</span><strong>{money(price)}</strong>
      </div>
      <div className="ruler-track">
        <i className="ruler-range low" style={{ left: `${start}%`, width: `${middle - start}%` }} />
        <i className="ruler-range high" style={{ left: `${middle}%`, width: `${end - middle}%` }} />
        {marks.map((mark) => <i key={mark.key} className={`ruler-tick ${mark.key}`} style={{ left: `${position(mark.value)}%` }} />)}
        <i className="ruler-now" style={{ left: `${pricePosition}%` }} />
      </div>
      <div className="ruler-labels">
        {marks.map((mark, index) => (
          <div key={mark.key} className={mark.key} style={{ "--label": `${wideLabels[index]}%`, "--label-narrow": `${narrowLabels[index]}%` } as CSSProperties}>
            <span>{mark.label}</span><strong>{money(mark.value)}</strong>
          </div>
        ))}
      </div>
    </div>
  );
}
