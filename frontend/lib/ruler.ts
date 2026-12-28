/** Spread label positions so close values stay readable. Ticks keep the true position. */
export function spreadLabels(positions: number[], gap: number): number[] {
  const placed = positions.map((value) => Math.min(100 - gap / 2, Math.max(gap / 2, value)));
  for (let index = 1; index < placed.length; index += 1) {
    placed[index] = Math.max(placed[index], placed[index - 1] + gap);
  }
  const limit = 100 - gap / 2;
  for (let index = placed.length - 1; index >= 0; index -= 1) {
    placed[index] = Math.min(placed[index], limit - (placed.length - 1 - index) * gap);
  }
  return placed;
}
