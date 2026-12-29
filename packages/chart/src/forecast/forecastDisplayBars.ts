// Where forecast times sit on the chart: the slot of a time inside or after the data.

import type { KLineData } from "klinecharts";

import { intervalMonths } from "../data/customIntervals";
import { isTimeBasedChartType } from "../display/chartType";
import type { DrawingToolbarForecast } from "../drawings/toolbarGroups";
import type { ChartType } from "../types/client/chart";
import { ONE_MINUTE_MS, type ForecastPathPoint } from "./forecastAnchors";
import type { ChartForecastProps, ForecastAnchor } from "./types";

/**
 * The period (ms) the forecast's 1m bars can be shown on: whole minutes up to weeks. Calendar
 * months and years have no fixed slot, and sub-minute periods would split a 1m bar: `null`.
 */
export function forecastPeriodMs(timeframeSeconds: number): number | null {
  if (
    !Number.isInteger(timeframeSeconds) ||
    timeframeSeconds <= 0 ||
    intervalMonths(timeframeSeconds) !== null
  ) {
    return null;
  }
  const periodMs = timeframeSeconds * 1000;
  return periodMs % ONE_MINUTE_MS === 0 ? periodMs : null;
}

/**
 * The index of the last bar opening at or before `time`, for a time from the first bar's open
 * up to the last bar's open (ascending bars).
 */
function holdingBarIndex(
  time: number,
  dataList: readonly Pick<KLineData, "timestamp">[]
): number {
  let low = 0;
  let high = dataList.length - 1;
  while (high - low > 1) {
    const middle = Math.floor((low + high) / 2);
    const bar = dataList[middle];
    if (bar !== undefined && bar.timestamp <= time) {
      low = middle;
    } else {
      high = middle;
    }
  }
  return low;
}

/**
 * The slot of `time` on the chart: inside the bars (ascending), the index of the bar that
 * holds it (the last one opening at or before it); after the last bar, the future slot
 * `lastIndex + ⌊(time − last) / period⌋`; before the first bar, a negative slot. `null`
 * without bars.
 */
export function forecastDataIndex(
  time: number,
  dataList: readonly Pick<KLineData, "timestamp">[],
  periodMs: number
): number | null {
  const lastIndex = dataList.length - 1;
  const first = dataList[0];
  const last = dataList[lastIndex];
  if (first === undefined || last === undefined) {
    return null;
  }
  if (time >= last.timestamp) {
    return lastIndex + Math.floor((time - last.timestamp) / periodMs);
  }
  if (time < first.timestamp) {
    return Math.floor((time - first.timestamp) / periodMs);
  }
  return holdingBarIndex(time, dataList);
}

/**
 * The timestamp that makes klinecharts draw `time` in its slot (`forecastDataIndex`): inside
 * the bars, the open of the bar that holds it, because klinecharts maps a time inside the
 * data to the nearest bar; elsewhere the time itself, which klinecharts floors to its slot.
 */
export function forecastDisplayTimestamp(
  time: number,
  dataList: readonly Pick<KLineData, "timestamp">[]
): number {
  const first = dataList[0];
  const last = dataList[dataList.length - 1];
  if (
    first === undefined ||
    last === undefined ||
    time >= last.timestamp ||
    time < first.timestamp
  ) {
    return time;
  }
  return dataList[holdingBarIndex(time, dataList)]?.timestamp ?? time;
}

/** The overlay points that draw `anchors` in their slots (`forecastDisplayTimestamp`). */
export function forecastAnchorDisplayPoints(
  anchors: readonly ForecastAnchor[],
  dataList: readonly Pick<KLineData, "timestamp">[]
): ForecastPathPoint[] {
  return anchors.map(({ time, price }) => ({
    timestamp: forecastDisplayTimestamp(time, dataList),
    value: price,
  }));
}

/** Whether two point lists are the same. */
export function sameForecastPoints(
  a: readonly ForecastPathPoint[],
  b: readonly ForecastPathPoint[]
): boolean {
  return (
    a.length === b.length &&
    a.every((point, index) => {
      const other = b[index];
      return (
        other !== undefined &&
        other.timestamp === point.timestamp &&
        other.value === point.value
      );
    })
  );
}

/** Whether the forecast can be drawn: a chart type that puts bars in time slots. */
export function forecastTimeBased(chartType: ChartType): boolean {
  return isTimeBasedChartType(chartType);
}

/**
 * The Forecast row of the Forecasting fly-out (`DrawingToolbar` and
 * `FavoriteDrawingToolsBar` `forecast`) and the forecast bar's Forecast button: listed while
 * the chart has `forecast`; with a drawn path they continue it, whatever its number of points.
 * Disabled on price-based chart types.
 */
export function forecastToolbarState(
  forecast: Pick<ChartForecastProps, "spec"> | null | undefined,
  chartType: ChartType
): DrawingToolbarForecast | undefined {
  return forecast === null || forecast === undefined
    ? undefined
    : {
        timeBased: forecastTimeBased(chartType),
        pathExists: forecast.spec.anchors.length > 0,
      };
}
