import type { Chart } from "klinecharts";

/**
 * A chart is only a key here. A klinecharts `Chart` is one, and so is every chart the time
 * scale actions take.
 */
type ViewSetChart = Pick<Chart, "setOffsetRightDistance">;

/** The listeners of each chart's views set by the app (`reportViewSet`). */
const LISTENERS = new WeakMap<ViewSetChart, Set<() => void>>();

/**
 * Calls `listener` each time the app sets the view of `chart` itself (`reportViewSet`).
 * Returns the unsubscribe.
 */
export function subscribeViewSet(
  chart: ViewSetChart,
  listener: () => void
): () => void {
  const listeners = LISTENERS.get(chart) ?? new Set<() => void>();
  LISTENERS.set(chart, listeners);
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * The app set the view of `chart` itself through a new right offset
 * (`setOffsetRightDistance`). Klinecharts reports that move only as a visible range change, not
 * as `onScroll` or `onZoom`, so the listeners hear it from here.
 */
export function reportViewSet(chart: ViewSetChart): void {
  LISTENERS.get(chart)?.forEach((listener) => listener());
}
