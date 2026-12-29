import type { Chart, KLineData } from "klinecharts";

import { firstIndexFrom } from "../navigation/timeScaleActions";

/**
 * The forecast candles a chart's data does not hold yet. The data takes the forecast page by
 * page (`KLineDataLoader`); these candles are built from the same source in memory, as the data
 * gets them when its pages reach there. One object stands for one state of the data's forecast
 * candles: it is replaced when they change (a new forecast, a new page, a reset).
 */
export type ForecastAhead = {
  /** The grid time the data's forecast candles end at: every candle ahead opens at or after it. */
  readonly start: number;
  /** The real close of the forecast's last candle: the chart's last bar once every page is in. */
  readonly endClose: number;
  /**
   * The candles ahead that open in [from, to] (ms, both inclusive), oldest first: each with its
   * time, its prices as the chart draws them (Heikin Ashi included) and its volume.
   */
  readonly candles: (from: number, to: number) => readonly KLineData[];
};

/** The candles ahead of each chart's time-based data loader (`KLineDataLoader`). */
const CHART_FORECAST_AHEAD = new WeakMap<object, () => ForecastAhead | null>();

/**
 * Registers the candles ahead of `chart`'s data loader (`null` while none are ahead); the
 * returned function removes them again.
 */
export function registerForecastAhead(
  chart: object,
  ahead: () => ForecastAhead | null
): () => void {
  CHART_FORECAST_AHEAD.set(chart, ahead);
  return () => {
    if (CHART_FORECAST_AHEAD.get(chart) === ahead) {
      CHART_FORECAST_AHEAD.delete(chart);
    }
  };
}

/**
 * The forecast candles `chart`'s data does not hold yet; `null` when it holds every candle,
 * holds no forecast or has no time-based data loader.
 */
export function forecastAhead(chart: object): ForecastAhead | null {
  return CHART_FORECAST_AHEAD.get(chart)?.() ?? null;
}

/** What a reader got from the chart's bars over its range, and the data it read it from. */
type ChartRangeEntry<T> = {
  readonly data: readonly KLineData[];
  readonly key: string;
  readonly value: T;
};

/**
 * The values of the readers of one kind (`readChartRange`), per state of the candles ahead
 * they were read with and per reader. Weak on both, so a kept value goes with its candles
 * ahead: once the forecast leaves or changes, no reader keeps the old one, drawn or not.
 */
export type ChartRangeCache<T> = WeakMap<
  ForecastAhead,
  WeakMap<object, ChartRangeEntry<T>>
>;

/** An empty `ChartRangeCache`. */
export function createChartRangeCache<T>(): ChartRangeCache<T> {
  return new WeakMap();
}

/** The range a reader reads (`readChartRange`). */
export type ChartRange = {
  /** Open times, ms, in either order: the bars of [min, max] are read. */
  readonly from: number;
  readonly to: number;
  /** The reader's other inputs, which its value also depends on. */
  readonly inputs: string;
};

/**
 * `read` over the bars of the chart from `range.from` to `range.to`, for `owner` (a drawing).
 * Without forecast candles ahead of the chart data in that range, `read` gets the chart data
 * itself. With them it gets the data's bars of the range and then the candles ahead in it
 * (`forecastAhead`), built for the range only, so the drawing counts every candle of its range
 * as when the data held them all. That value stays in `cache` for `owner` while the data, the
 * candles ahead and the range stay the same, so a frame with nothing changed builds and reads
 * nothing.
 */
export function readChartRange<T>(
  cache: ChartRangeCache<T>,
  chart: Pick<Chart, "getDataList">,
  owner: object,
  range: ChartRange,
  read: (bars: readonly KLineData[]) => T
): T {
  const data = chart.getDataList();
  const ahead = forecastAhead(chart);
  const low = Math.min(range.from, range.to);
  const high = Math.max(range.from, range.to);
  if (ahead === null || high < ahead.start) {
    return read(data);
  }
  const key = `${range.from}:${range.to}:${range.inputs}`;
  const entries = cache.get(ahead) ?? new WeakMap<object, ChartRangeEntry<T>>();
  const kept = entries.get(owner);
  if (kept !== undefined && kept.data === data && kept.key === key) {
    return kept.value;
  }
  // Every bar of the data from `low` on opens before the candles ahead, so before `high`.
  const bars = [
    ...data.slice(firstIndexFrom(data, low)),
    ...ahead.candles(low, high),
  ];
  const value = read(bars);
  entries.set(owner, { data, key, value });
  cache.set(ahead, entries);
  return value;
}
