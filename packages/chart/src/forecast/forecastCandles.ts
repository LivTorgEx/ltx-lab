import type { KLineData } from "klinecharts";

import { aggregateBars } from "../data/aggregateBars";
import { KLINE_PAGE_SIZE, toKLineData } from "../data/klineQuery";
import {
  heikinAshiChainEnd,
  heikinAshiPrices,
  type HeikinAshiLink,
} from "../display/heikinAshi";
import { firstIndexFrom } from "../navigation/timeScaleActions";
import type { KLineChartBar } from "../types/client/dataAdapter";
import { ONE_MINUTE_MS } from "./forecastAnchors";
import type { ForecastOrigin } from "./types";

/**
 * What the chart builds its forecast candles from (`useForecastSource`): the forecast's 1m bars
 * and the real 1m bars of the chart bar they start in. B is the open of the first forecast 1m
 * bar (T0 + 1m) and P the chart period.
 */
export type ForecastSource = {
  /** The market-data key the chart's bars load for; compared exactly. */
  readonly symbolKey: string;
  /** The chart interval, seconds. */
  readonly timeframe: number;
  readonly origin: ForecastOrigin;
  /** The real 1m bars of [B − P, B), ascending; none on 1m. */
  readonly real: readonly KLineData[];
  /**
   * The forecast's 1m bars from B, ascending, each a forecast candle (`forecastMinuteBar`). They
   * are built once for the forecast's bars, so a change of the interval keeps the same list.
   */
  readonly minutes: readonly KLineData[];
};

/**
 * The forecast candles of one page. The chart data takes them page by page as the view reaches
 * them, the same way it takes pages of real bars, so every candle stays reachable.
 */
export const FORECAST_PAGE_CANDLES = KLINE_PAGE_SIZE;

/**
 * Where the forecast candles of a source sit on the chart's bar grid: bar j opens at
 * `anchor + j · P`. Pages of candles are cut at grid times from `from` to `end`
 * (`forecastCandlePage`).
 */
export type ForecastCandleSpan = {
  /** P, ms. */
  readonly periodMs: number;
  /** The grid's origin: the open time of the chart's newest real bar at entry. */
  readonly anchor: number;
  /** H: the open of the chart bar that holds B. */
  readonly from: number;
  /** The grid time after the chart bar that holds the forecast's last minute (exclusive). */
  readonly end: number;
};

/** The open of the grid bar of `span` that holds `time`. */
function gridTime(
  span: Pick<ForecastCandleSpan, "periodMs" | "anchor">,
  time: number
): number {
  return (
    span.anchor +
    Math.floor((time - span.anchor) / span.periodMs) * span.periodMs
  );
}

/** A forecast 1m bar of the consumer (`ChartForecastProps.bars`) as a forecast candle. */
export function forecastMinuteBar(bar: KLineChartBar): KLineData {
  const minute = toKLineData(bar);
  minute.forecast = true;
  return minute;
}

/**
 * The span of the forecast candles of `source` on the bar grid of `anchor` (the open time of
 * the chart's newest real bar at entry); `null` without forecast minutes.
 */
export function forecastCandleSpan(
  source: Pick<ForecastSource, "timeframe" | "origin" | "minutes">,
  anchor: number
): ForecastCandleSpan | null {
  const last = source.minutes[source.minutes.length - 1];
  if (last === undefined) {
    return null;
  }
  const grid = { periodMs: source.timeframe * 1_000, anchor };
  return {
    ...grid,
    from: gridTime(grid, source.origin.time + ONE_MINUTE_MS),
    end: gridTime(grid, last.timestamp) + grid.periodMs,
  };
}

/**
 * The forecast candles of `source` that open in [start, stop), both grid times of `span`, each
 * with `forecast: true`. The candle at H mixes the real minutes from H up to B with the
 * forecast's from B; on 1m, and when B is a bar open, H is B. Each candle takes the first open,
 * the highest high, the lowest low, the last close and the summed volume, buy and sell; the
 * last one may be partial. Pages cut at grid times join to the candles of one pass over the
 * whole forecast. On 1m, with the grid on whole minutes, the forecast minutes are the candles
 * themselves, so a page costs no copy of them.
 */
export function forecastCandlePage(
  source: Pick<ForecastSource, "timeframe" | "origin" | "real" | "minutes">,
  span: ForecastCandleSpan,
  start: number,
  stop: number
): KLineData[] {
  const startMinute = source.origin.time + ONE_MINUTE_MS;
  const forecast = source.minutes.slice(
    firstIndexFrom(source.minutes, Math.max(start, startMinute)),
    firstIndexFrom(source.minutes, stop)
  );
  if (span.periodMs === ONE_MINUTE_MS && span.from === startMinute) {
    return forecast;
  }
  // The real minutes of [H, B) belong to the candle at H only.
  const real =
    start <= span.from
      ? source.real.filter(({ timestamp }) => timestamp >= span.from)
      : [];
  const members = real.length === 0 ? forecast : [...real, ...forecast];
  const bars = aggregateBars(members, source.timeframe, (time) =>
    gridTime(span, time)
  );
  // The candles are new objects: each is marked in place, with no copy of it.
  for (const bar of bars) {
    bar.forecast = true;
  }
  return bars;
}

/**
 * The forecast candles of `source` that open in [from, to] (ms, both inclusive) and that the
 * chart data does not hold yet: those from `until` on (the grid time the data's forecast candles
 * end at), up to the span's end. They are the candles the data gets when its pages reach there
 * (`forecastCandlePage`), and only the candles of that range are built.
 */
export function forecastCandlesAhead(
  source: Pick<ForecastSource, "timeframe" | "origin" | "real" | "minutes">,
  span: ForecastCandleSpan,
  until: number,
  from: number,
  to: number
): KLineData[] {
  const first = gridTime(span, from);
  const start = Math.max(until, first < from ? first + span.periodMs : first);
  const stop = Math.min(span.end, gridTime(span, to) + span.periodMs);
  return start < stop ? forecastCandlePage(source, span, start, stop) : [];
}

/**
 * The candles of `forecastCandlesAhead` as the chart draws them after its data. With Heikin
 * Ashi (`heikinAshi`, with the data's last bar as `previous`) the chain continues from that bar:
 * the candles between the data's end and the range only pass on their open and close, and the
 * range's candles carry their time, Heikin Ashi prices and volume. Without it (`null`) they are
 * the candles themselves.
 */
export function drawnCandlesAhead(
  source: Pick<ForecastSource, "timeframe" | "origin" | "real" | "minutes">,
  span: ForecastCandleSpan,
  until: number,
  from: number,
  to: number,
  heikinAshi: { readonly previous: HeikinAshiLink | undefined } | null
): KLineData[] {
  const candles = forecastCandlesAhead(source, span, until, from, to);
  const first = candles[0];
  if (heikinAshi === null || first === undefined) {
    return candles;
  }
  const link = heikinAshiChainEnd(
    forecastCandlePage(source, span, until, first.timestamp),
    heikinAshi.previous
  );
  return heikinAshiPrices(candles, link);
}

/**
 * The grid time the chart data's forecast candles end at (exclusive) when they enter or change:
 * the candles from H up to the view's right edge (`viewCandles`, that edge counted in candles
 * from H) and one page more. Pages the data held before (`loaded`, the earlier end; `null`
 * without one) stay. At most the span's end.
 */
export function forecastWindowEnd(
  span: ForecastCandleSpan,
  viewCandles: number,
  loaded: number | null
): number {
  const view =
    span.from +
    (Math.max(0, Math.ceil(viewCandles)) + FORECAST_PAGE_CANDLES) *
      span.periodMs;
  return Math.min(span.end, Math.max(view, loaded ?? span.from));
}

/** The grid time the page after `until` ends at (exclusive): at most the span's end. */
export function forecastNextPageEnd(
  span: ForecastCandleSpan,
  until: number
): number {
  return Math.min(span.end, until + FORECAST_PAGE_CANDLES * span.periodMs);
}

/**
 * The grid time the forecast candles must reach (exclusive) before the view jumps to `time`
 * (Continue drawing from the path's last point, Go to): the candle that holds it, a pane of
 * candles after it (`paneCandles`) and one page more, as a view that scrolled there would have.
 * At most the span's end.
 */
export function forecastReachEnd(
  span: ForecastCandleSpan,
  time: number,
  paneCandles: number
): number {
  return Math.min(
    span.end,
    gridTime(span, Math.max(time, span.from)) +
      (Math.max(0, Math.ceil(paneCandles)) + 1 + FORECAST_PAGE_CANDLES) *
        span.periodMs
  );
}

/** Whether two candle lists draw the same candles (time, prices and volumes). */
export function sameForecastBars(
  a: readonly KLineData[],
  b: readonly KLineData[]
): boolean {
  return (
    a === b ||
    (a.length === b.length &&
      a.every((bar, index) => {
        const other = b[index];
        return (
          other === bar ||
          (other !== undefined &&
            other.timestamp === bar.timestamp &&
            other.open === bar.open &&
            other.high === bar.high &&
            other.low === bar.low &&
            other.close === bar.close &&
            other.volume === bar.volume &&
            other.buy === bar.buy &&
            other.sell === bar.sell)
        );
      }))
  );
}

/** Whether two sources build the same candles: the same key, interval, origin and 1m bars. */
export function sameForecastSource(
  a: ForecastSource | null,
  b: ForecastSource | null
): boolean {
  if (a === null || b === null) {
    return a === b;
  }
  return (
    a.symbolKey === b.symbolKey &&
    a.timeframe === b.timeframe &&
    a.origin.time === b.origin.time &&
    a.origin.price === b.origin.price &&
    sameForecastBars(a.real, b.real) &&
    sameForecastBars(a.minutes, b.minutes)
  );
}
