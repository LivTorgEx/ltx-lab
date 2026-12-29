/**
 * Higher-timeframe bars from 1m bars. A run with a forecast builds the bars
 * of every required timeframe after T0 this way: the bar still forming at T0
 * mixes the real 1m bars before B with the synthetic ones after it, later
 * bars are synthetic only.
 *
 * - Buckets are epoch-aligned (`floor(time / timeframe) · timeframe`), as
 *   `api_market_data` buckets its bars.
 * - A bar takes the first open, the highest high, the lowest low, the last
 *   close and the summed volume of its members; the taker split is summed
 *   when every member has one.
 * - Only buckets that lie completely inside the window are built: a bucket
 *   opening before `start`, or still open at `end`, is not emitted. A
 *   bucket without members is not emitted either.
 */
import type { Candle } from "@ltx-lab/ta";

/** Milliseconds: `start` inclusive, `end` exclusive. */
export type CandleWindow = {
  readonly start: number;
  readonly end: number;
};

/** Open time (ms) of the epoch-aligned `timeframe` (seconds) bar holding `time`. */
export function candleBucket(time: number, timeframe: number): number {
  const duration = timeframe * 1000;
  return Math.floor(time / duration) * duration;
}

/** A sum of the taker split, `undefined` once a member has none. */
function sumSplit(
  sum: number | undefined,
  value: number | undefined
): number | undefined {
  return sum === undefined || value === undefined ? undefined : sum + value;
}

/**
 * The `timeframe` (seconds) bars of `candles` (ascending 1m bars) whose
 * buckets lie inside `window` (see the module rules).
 */
export function aggregateCandles(
  candles: readonly Candle[],
  timeframe: number,
  window: CandleWindow
): Candle[] {
  const duration = timeframe * 1000;
  const bars: Candle[] = [];
  let current: Candle | null = null;
  const complete = (bar: Candle | null): void => {
    if (
      bar !== null &&
      bar.timestamp >= window.start &&
      bar.timestamp + duration <= window.end
    ) {
      bars.push(bar);
    }
  };
  for (const candle of candles) {
    const bucket = candleBucket(candle.timestamp, timeframe);
    if (current !== null && current.timestamp === bucket) {
      current = {
        timestamp: bucket,
        open: current.open,
        high: Math.max(current.high, candle.high),
        low: Math.min(current.low, candle.low),
        close: candle.close,
        volume: current.volume + candle.volume,
        qty_buy: sumSplit(current.qty_buy, candle.qty_buy),
        qty_sell: sumSplit(current.qty_sell, candle.qty_sell),
      };
      continue;
    }
    complete(current);
    current = {
      timestamp: bucket,
      open: candle.open,
      high: candle.high,
      low: candle.low,
      close: candle.close,
      volume: candle.volume,
      qty_buy: candle.qty_buy,
      qty_sell: candle.qty_sell,
    };
  }
  complete(current);
  return bars;
}
