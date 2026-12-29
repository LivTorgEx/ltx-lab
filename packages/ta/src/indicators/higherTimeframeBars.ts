import type { Candle } from "../candle";
import {
  multiTimePeriodStart,
  type MultiTimePeriod,
} from "./multiTimePeriodCharts";

/** A chart bar; a bar without volume counts as 0. */
export type HigherTimeframeSourceBar = Pick<
  Candle,
  "timestamp" | "open" | "high" | "low" | "close"
> & { volume?: number };

/**
 * The bars of a higher timeframe built from chart bars, as a higher-timeframe
 * request reads them: per period the first open, the highest high, the
 * lowest low, the last close and the summed volume. `timestamp` is the
 * period start; the newest period is the one still developing.
 */
export function higherTimeframeBars(
  bars: readonly HigherTimeframeSourceBar[],
  period: MultiTimePeriod
): Candle[] {
  const result: Candle[] = [];
  for (const bar of bars) {
    const start = multiTimePeriodStart(bar.timestamp, period);
    const current = result[result.length - 1];
    const volume = bar.volume ?? 0;
    if (current === undefined || current.timestamp !== start) {
      result.push({
        timestamp: start,
        open: bar.open,
        high: bar.high,
        low: bar.low,
        close: bar.close,
        volume,
      });
    } else {
      current.high = Math.max(current.high, bar.high);
      current.low = Math.min(current.low, bar.low);
      current.close = bar.close;
      current.volume += volume;
    }
  }
  return result;
}
