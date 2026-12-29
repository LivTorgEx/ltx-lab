/**
 * Visible average price: the plain average of the source over the bars
 * visible on the chart; no bars give `undefined`.
 */
export function visibleAveragePrice(
  values: readonly number[]
): number | undefined {
  if (values.length === 0) {
    return undefined;
  }
  let sum = 0;
  for (const value of values) {
    sum += value;
  }
  return sum / values.length;
}
