import type { Chart } from "klinecharts";

/**
 * Adds the forecast candles up to `time` to the chart data, with the view kept, so a view that
 * jumps there finds its candles (the chart data takes the forecast page by page).
 */
export type ForecastReach = (time: number) => void;

/** The reach of each chart's time-based data loader (`KLineDataLoader`). */
const CHART_FORECAST_REACH = new WeakMap<Chart, ForecastReach>();

/** Registers the reach of `chart`'s data loader; the returned function removes it again. */
export function registerForecastReach(
  chart: Chart,
  reach: ForecastReach
): () => void {
  CHART_FORECAST_REACH.set(chart, reach);
  return () => {
    if (CHART_FORECAST_REACH.get(chart) === reach) {
      CHART_FORECAST_REACH.delete(chart);
    }
  };
}

/**
 * Before a view jumps to `time` in the forecast (Continue drawing from the path's last point, Go
 * to): the chart data gets the forecast candles up to there. Nothing happens without forecast
 * candles in the data or without a time-based data loader.
 */
export function reachForecast(chart: Chart, time: number): void {
  CHART_FORECAST_REACH.get(chart)?.(time);
}
