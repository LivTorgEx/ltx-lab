/**
 * The candles of a run with a forecast: the fetched history up to B (the
 * open of the first forecast bar), then the generator's 1m bars from B.
 *
 * - 1m, the generator's timeframe: the fetched 1m bars, which end with the
 *   bar at T0 (otherwise `forecast` `origin_missing`), then the synthetic
 *   bars.
 * - Every other timeframe of the plan, the quality's too: the fetched bars
 *   closed by B (`time + timeframe ≤ B`), then the bars `aggregateCandles`
 *   builds from the 1m bars, from the bar still forming at T0 on (its real
 *   1m part before B and its synthetic part after it). A bar still open at
 *   the end of the range is not built.
 * - The gaps are those of the fetch.
 *
 * On candles longer than 1m the history part ends at H, the open of the
 * quality bar that holds B (`forecastBoundaryTime`): when B is not a quality
 * bar open, the bar from H holds the real 1m bars before B and the forecast
 * after it, and counts in the forecast part. The run ends with the last
 * quality bar the path completes (`forecastRangeEnd`).
 *
 * The fetched candles are not changed (a worker may reuse them).
 */
import { aggregateCandles, candleBucket } from "../forecast/aggregate";
import {
  FORECAST_STEP_MS,
  FORECAST_TIMEFRAME,
  generateForecast,
} from "../forecast/generate";
import { qualityTimeframe } from "../protocol";
import type { Candle } from "@ltx-lab/ta";
import type { KlinePlan, KlineSet } from "../data/klines";
import type {
  BacktestForecastSpec,
  BacktestQuality,
  BacktestRunError,
} from "../protocol";

export type ForecastCandlesResult =
  | { readonly ok: true; readonly candles: KlineSet }
  | { readonly ok: false; readonly error: BacktestRunError };

/** B: the open of the first forecast bar, one 1m bar after T0. */
export function forecastStartTime(
  forecast: Pick<BacktestForecastSpec, "origin">
): number {
  return forecast.origin.time + FORECAST_STEP_MS;
}

/**
 * H: where the history part of a run on `quality` candles ends, the open of
 * the quality bar that holds B. It is B on 1m candles and whenever B is a
 * quality bar open.
 */
export function forecastBoundaryTime(
  forecast: Pick<BacktestForecastSpec, "origin">,
  quality: BacktestQuality
): number {
  return candleBucket(forecastStartTime(forecast), qualityTimeframe(quality));
}

/**
 * The range end of a run with a forecast on `quality` candles: the close of
 * the last quality bar the path completes, the open of the quality bar that
 * holds the last anchor time + 60 000 (that time itself on 1m candles); null
 * without anchors.
 */
export function forecastRangeEnd(
  forecast: Pick<BacktestForecastSpec, "anchors">,
  quality: BacktestQuality
): number | null {
  const last = forecast.anchors[forecast.anchors.length - 1];
  return last === undefined
    ? null
    : candleBucket(last.time + FORECAST_STEP_MS, qualityTimeframe(quality));
}

/**
 * The fetched candles of `plan` continued with the forecast bars up to
 * `rangeEnd` (see the module rules).
 */
export function forecastCandles(
  plan: KlinePlan,
  fetched: KlineSet,
  forecast: BacktestForecastSpec,
  rangeEnd: number
): ForecastCandlesResult {
  const boundary = forecastStartTime(forecast);
  const history = (fetched.candles.get(FORECAST_TIMEFRAME) ?? []).filter(
    (candle) => candle.timestamp < boundary
  );
  const generated = generateForecast({ ...forecast, history });
  if (!generated.ok) {
    return {
      ok: false,
      error: {
        kind: "forecast",
        reason: generated.error.reason,
        message: generated.error.message,
      },
    };
  }
  const minutes = [...history, ...generated.candles];
  const candles = new Map<number, Candle[]>();
  for (const range of plan.ranges) {
    if (range.timeframe === FORECAST_TIMEFRAME) {
      candles.set(range.timeframe, minutes);
      continue;
    }
    const duration = range.timeframe * 1000;
    const closed = (fetched.candles.get(range.timeframe) ?? []).filter(
      (candle) => candle.timestamp + duration <= boundary
    );
    const forming = candleBucket(forecast.origin.time, range.timeframe);
    const from = forming + duration > boundary ? forming : boundary;
    const continued = aggregateCandles(
      minutes.filter((candle) => candle.timestamp >= from),
      range.timeframe,
      { start: from, end: rangeEnd }
    );
    candles.set(range.timeframe, [...closed, ...continued]);
  }
  return { ok: true, candles: { candles, gaps: fetched.gaps } };
}
