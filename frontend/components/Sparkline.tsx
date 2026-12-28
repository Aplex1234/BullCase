/** Decorative trend line. The numbers beside it carry the information. */
export function Sparkline({ points, tone }: { points: number[]; tone: "up" | "down" | "flat" }) {
  if (points.length < 2) return null;
  const low = Math.min(...points);
  const range = Math.max(...points) - low || 1;
  const path = points
    .map((value, index) => `${((index / (points.length - 1)) * 100).toFixed(2)},${(28 - ((value - low) / range) * 26).toFixed(2)}`)
    .join(" ");
  return (
    <svg className={`sparkline ${tone}`} viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden="true">
      <polyline points={path} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}
