import type {
  ActionCallback,
  BarSpaceLimit,
  Chart,
  Coordinate,
  KLineData,
  Nullable,
  Period,
  VisibleRange,
} from "klinecharts";

import { barDurationMs } from "../drawings/geometry/forecasting";
import { realBarCount } from "../forecast/forecastData";
import { CANDLE_PANE_ID } from "../indicators/indicatorOperations";
import { paneButtonsShown } from "../legend/legendValues";
import type { ChartButtonsVisibility } from "../types/client/chart";
import { resolveTimeframeSpan } from "../utils/timeframe";
import { zonedDayNumber } from "./timeZones";
import { reportViewSet } from "./viewSet";

/** klinecharts' default bar space in pixels: the bar width Reset time scale restores. */
export const DEFAULT_BAR_SPACE = 10;
/** klinecharts' default smallest bar space. */
export const DEFAULT_MIN_BAR_SPACE = 1;
/** klinecharts' default largest bar space. */
export const DEFAULT_MAX_BAR_SPACE = 50;
/** The smallest bar space a date range or a custom range may fit to. */
export const MIN_FIT_BAR_SPACE = 0.5;

/** Bars Left / Right move the chart. */
export const ARROW_SCROLL_BARS = 1;
/** Bars Ctrl+Left / Ctrl+Right move the chart (klinecharts' own Shift+Arrow step). */
export const FURTHER_SCROLL_BARS = 3;
/** Bars the Scroll left / Scroll right navigation buttons move the chart. */
export const BUTTON_SCROLL_BARS = 10;
/** Zoom in (Ctrl+Up, the Zoom in button) widens the bars by this factor; zoom out narrows. */
export const ZOOM_IN_SCALE = 1.05;
export const ZOOM_OUT_SCALE = 0.95;

const DAY_SECONDS = 86_400;

/** The bar space limits of a chart's layout options. */
export type BarSpaceLimits = {
  getLayoutOptions: () => { barSpaceLimit: BarSpaceLimit };
  setLayoutOptions: (layout: { barSpaceLimit: Partial<BarSpaceLimit> }) => void;
};

/** What the time scale actions use of a chart. */
export type TimeScaleChart = Pick<
  Chart,
  | "getBarSpace"
  | "setBarSpace"
  | "getOffsetRightDistance"
  | "setOffsetRightDistance"
  | "scrollToRealTime"
  | "scrollByDistance"
  | "scrollToDataIndex"
  | "zoomAtCoordinate"
  | "getDataList"
  | "getSize"
> &
  BarSpaceLimits;

/** The width of the price pane's drawing area, or `null` before the chart is laid out. */
export function mainPaneWidth(chart: Pick<Chart, "getSize">): number | null {
  const size = chart.getSize(CANDLE_PANE_ID, "main");
  return size === null || size.width <= 0 ? null : size.width;
}

/**
 * The largest bar space in pixels. A wide-bar chart type (`isWideBarChartType`: the Volume
 * footprint, whose cells need room for their numbers) zooms in to half the price pane, the
 * maximum bar spacing of TradingView's Lightweight Charts ("half of the width is default value
 * for maximum bar spacing", `maxBarSpacing` 0), never below klinecharts' 50 px. Every other
 * type, and a pane that is not laid out yet, keeps klinecharts' 50 px.
 */
export function maxBarSpace(
  wideBars: boolean,
  paneWidth: number | null
): number {
  return wideBars && paneWidth !== null
    ? Math.max(DEFAULT_MAX_BAR_SPACE, paneWidth / 2)
    : DEFAULT_MAX_BAR_SPACE;
}

/**
 * Sets the largest bar space to `max`. A wider bar space narrows to it: klinecharts drops
 * every bar space outside its limits, so a wider bar would block each zoom step. Not for
 * klinecharts' own callbacks: a new bar space lays the chart out again.
 */
export function setMaxBarSpace(
  chart: Pick<Chart, "getBarSpace" | "setBarSpace"> & BarSpaceLimits,
  max: number
): void {
  if (chart.getLayoutOptions().barSpaceLimit.max !== max) {
    chart.setLayoutOptions({ barSpaceLimit: { max } });
  }
  if (chart.getBarSpace().bar > max) {
    chart.setBarSpace(max);
  }
}

/**
 * Reset time scale (Ctrl+Alt+Q): the default bar space, the Canvas right margin
 * (`canvas.marginRightBars` bars of the default space) and the last bar in view. The new view is
 * reported (`reportViewSet`): the view a resize keeps is this one from now on, also where
 * klinecharts moved it without a scroll.
 */
export function resetTimeScale(
  chart: TimeScaleChart,
  marginRightBars: number
): void {
  if (chart.getLayoutOptions().barSpaceLimit.min !== DEFAULT_MIN_BAR_SPACE) {
    chart.setLayoutOptions({ barSpaceLimit: { min: DEFAULT_MIN_BAR_SPACE } });
  }
  chart.setBarSpace(DEFAULT_BAR_SPACE);
  chart.setOffsetRightDistance(marginRightBars * DEFAULT_BAR_SPACE);
  scrollToNewestBar(chart);
  reportViewSet(chart);
}

/**
 * Scroll to the most recent bar (the button, Alt+Shift+Right): the newest real bar with the
 * stored right offset after it. Forecast candles after it show to its right. They are counted
 * before the scroll to the data's end: there the chart data takes the next page of them, with
 * the view kept on the bars it had.
 */
export function scrollToNewestBar(
  chart: Pick<
    Chart,
    "scrollToRealTime" | "scrollByDistance" | "getDataList" | "getBarSpace"
  >
): void {
  const list = chart.getDataList();
  const forecastBars = list.length - realBarCount(list);
  chart.scrollToRealTime();
  if (forecastBars > 0) {
    chart.scrollByDistance(forecastBars * chart.getBarSpace().bar);
  }
}

/**
 * Reset chart view (Alt+R, the navigation button, the chart menu): the time scale as Reset
 * time scale does, then the price scale through `resetPriceScale` (auto scale).
 */
export function resetChartView(
  chart: TimeScaleChart,
  marginRightBars: number,
  resetPriceScale?: () => void
): void {
  resetTimeScale(chart, marginRightBars);
  resetPriceScale?.();
}

/** Moves the view `bars` bars back in time (a negative count moves it forward). */
export function scrollBars(
  chart: Pick<Chart, "getBarSpace" | "scrollByDistance">,
  bars: number
): void {
  chart.scrollByDistance(bars * chart.getBarSpace().bar);
}

/** The wheel delta modes `WheelEvent.DOM_DELTA_LINE` and `WheelEvent.DOM_DELTA_PAGE`. */
const WHEEL_DELTA_LINE = 1;
const WHEEL_DELTA_PAGE = 2;
/** Pixels of one wheel line, as klinecharts counts them. */
const WHEEL_LINE_PIXELS = 32;

/** The fields of a wheel event that Shift+Scroll reads. */
export type WheelDelta = Pick<WheelEvent, "deltaX" | "deltaY" | "deltaMode">;

/**
 * The pixels Shift+Scroll moves the chart; positive for wheel down (later bars). Browsers send
 * Shift+wheel either unchanged (deltaY) or turned horizontal (deltaX, with deltaY 0), so the
 * larger of the two axes is the wheel. A line is 32 pixels, a page is `page` pixels.
 */
export function shiftWheelPixels(delta: WheelDelta, page: number): number {
  const amount =
    Math.abs(delta.deltaY) >= Math.abs(delta.deltaX)
      ? delta.deltaY
      : delta.deltaX;
  switch (delta.deltaMode) {
    case WHEEL_DELTA_LINE:
      return amount * WHEEL_LINE_PIXELS;
    case WHEEL_DELTA_PAGE:
      return amount * page;
    default:
      return amount;
  }
}

/**
 * Shift+Scroll: moves the view by the wheel (wheel down: later bars). A page of the wheel is
 * the width of the price pane.
 */
export function scrollByWheel(
  chart: Pick<Chart, "getSize" | "scrollByDistance">,
  delta: WheelDelta
): void {
  const pixels = shiftWheelPixels(delta, mainPaneWidth(chart) ?? 0);
  if (pixels !== 0) {
    chart.scrollByDistance(-pixels);
  }
}

/**
 * Zooms the time scale by `scale` (over 1 widens the bars). Without `at` it zooms at the
 * crosshair, else at the middle of the chart, as klinecharts does.
 */
export function zoomTimeScale(
  chart: Pick<Chart, "zoomAtCoordinate">,
  scale: number,
  at?: Coordinate
): void {
  chart.zoomAtCoordinate(scale, at);
}

/** Zooms at the middle of the price pane (the navigation buttons). */
export function zoomAtCenter(
  chart: Pick<Chart, "zoomAtCoordinate" | "getSize">,
  scale: number
): void {
  const width = mainPaneWidth(chart);
  chart.zoomAtCoordinate(
    scale,
    width === null ? undefined : { x: width / 2, y: 0 }
  );
}

/** Alt+Shift+Left: the first loaded bar at the left edge. */
export function scrollToFirstBar(
  chart: Pick<
    Chart,
    "getBarSpace" | "getDataList" | "getSize" | "scrollToDataIndex"
  >
): void {
  const count = chart.getDataList().length;
  const width = mainPaneWidth(chart);
  if (count === 0 || width === null) {
    return;
  }
  const visibleBars = Math.ceil(width / chart.getBarSpace().bar);
  chart.scrollToDataIndex(Math.min(count - 1, Math.max(0, visibleBars - 1)));
}

/**
 * Shows the navigation buttons (`canvas.navigationButtons`): always, never, or on mouse over
 * the price pane or the buttons themselves.
 */
export function navigationButtonsShown(
  visibility: ChartButtonsVisibility,
  pointerPaneId: string | null,
  pointerOnButtons: boolean
): boolean {
  return paneButtonsShown(
    visibility,
    pointerOnButtons || pointerPaneId === CANDLE_PANE_ID
  );
}

/** Whether the last bar is out of view (scrolled back): Scroll to real time shows then. */
export function lastBarOutOfView(
  range: Pick<VisibleRange, "realTo">,
  dataCount: number
): boolean {
  return dataCount > 0 && range.realTo < dataCount;
}

/** Bars shorter than a day: their labels and fields carry the time. */
export function isIntradayTimeframe(timeframe: number): boolean {
  return timeframe < DAY_SECONDS;
}

/** Session breaks exist on intraday intervals only (they are off on 1D and above). */
export function sessionBreaksAvailable(timeframe: number): boolean {
  return isIntradayTimeframe(timeframe);
}

/**
 * The bars that start a day in `zone`: a session break is drawn before each. The first bar is
 * left out (its previous day is not loaded). None on 1D and above.
 */
export function sessionBreakTimes(
  times: readonly number[],
  timeframe: number,
  zone: string
): number[] {
  if (!sessionBreaksAvailable(timeframe)) {
    return [];
  }
  const breaks: number[] = [];
  let previousDay: number | null = null;
  times.forEach((time) => {
    const day = zonedDayNumber(time, zone);
    if (previousDay !== null && day !== previousDay) {
      breaks.push(time);
    }
    previousDay = day;
  });
  return breaks;
}

/** The bar space that fits `bars` bars into `width` pixels beside a right margin of `offset`. */
export function fitBarSpace(
  width: number,
  offset: number,
  bars: number
): number {
  return Math.max(0, width - offset) / Math.max(1, bars);
}

/** The index of the last bar at or before `time`; -1 when every bar is later. */
export function barIndexAtOrBefore(
  list: readonly Pick<KLineData, "timestamp">[],
  time: number
): number {
  let low = 0;
  let high = list.length - 1;
  let found = -1;
  while (low <= high) {
    const middle = Math.floor((low + high) / 2);
    const bar = list[middle];
    if (bar !== undefined && bar.timestamp <= time) {
      found = middle;
      low = middle + 1;
    } else {
      high = middle - 1;
    }
  }
  return found;
}

/** The first data index at or after `time`. */
export function firstIndexFrom(
  list: readonly Pick<KLineData, "timestamp">[],
  time: number
): number {
  const index = barIndexAtOrBefore(list, time);
  const bar = list[index];
  return bar !== undefined && bar.timestamp < time
    ? index + 1
    : Math.max(0, index);
}

/**
 * Sets the bar space a fit wants, within the chart's limits. The smallest bar space is lowered
 * for a fit wider than one bar per pixel, down to `MIN_FIT_BAR_SPACE`.
 */
function setFitBarSpace(chart: TimeScaleChart, wanted: number): void {
  const limit = chart.getLayoutOptions().barSpaceLimit;
  if (wanted < limit.min && limit.min > MIN_FIT_BAR_SPACE) {
    chart.setLayoutOptions({
      barSpaceLimit: { min: Math.max(MIN_FIT_BAR_SPACE, wanted) },
    });
  }
  const { min, max } = chart.getLayoutOptions().barSpaceLimit;
  chart.setBarSpace(Math.min(max, Math.max(min, wanted)));
}

/**
 * Shows the bars `first` to `last` (data indexes) across the price pane. When `last` is the
 * last bar, the Canvas right margin stays beside it. The smallest bar space is lowered for a
 * range wider than one bar per pixel, down to `MIN_FIT_BAR_SPACE`.
 */
export function fitBars(
  chart: TimeScaleChart,
  first: number,
  last: number
): void {
  const count = chart.getDataList().length;
  const width = mainPaneWidth(chart);
  if (count === 0 || width === null || last < first) {
    return;
  }
  const lastIndex = Math.min(last, count - 1);
  const toEnd = lastIndex === count - 1;
  const offset = toEnd ? chart.getOffsetRightDistance() : 0;
  setFitBarSpace(
    chart,
    fitBarSpace(width, offset, lastIndex - Math.max(0, first) + 1)
  );
  if (toEnd) {
    chart.scrollToRealTime();
  } else {
    chart.scrollToDataIndex(lastIndex);
  }
}

/**
 * The data bars klinecharts keeps in the price pane at its right scroll limit (its default
 * `setLeftMinVisibleBarCount`): a fit past the last bar keeps these in it.
 */
const RIGHT_LIMIT_BARS = 2;

/** What a fit of a time span uses of a chart: the time scale and the chart's interval. */
export type TimeSpanChart = TimeScaleChart & Pick<Chart, "getPeriod">;

/**
 * Shows the time `from` to `to` (ms) across the price pane. A span that ends at or before the
 * last bar fits its bars as `fitBars` does. A span that ends after the last bar also counts the
 * bars of the chart's interval from the last bar up to `to`, and at least the last
 * `RIGHT_LIMIT_BARS` bars, then the view scrolls past the last bar, as Scroll to the most recent
 * bar scrolls past forecast candles, so the Canvas right margin stays beside `to`. The stored
 * right offset never changes.
 */
export function fitTimeSpan(
  chart: TimeSpanChart,
  from: number,
  to: number
): void {
  const list = chart.getDataList();
  const last = list[list.length - 1];
  const width = mainPaneWidth(chart);
  if (last === undefined || width === null || to < from) {
    return;
  }
  const first = firstIndexFrom(list, from);
  const barMs = barDurationMs(chart.getPeriod(), list);
  const barsAfter =
    to > last.timestamp && barMs !== null && barMs > 0
      ? Math.ceil((to - last.timestamp) / barMs)
      : 0;
  if (barsAfter === 0) {
    fitBars(chart, first, barIndexAtOrBefore(list, to));
    return;
  }
  const start = Math.max(0, Math.min(first, list.length - RIGHT_LIMIT_BARS));
  // Real time puts the last bar at the stored right offset: the margin kept beside `to`.
  chart.scrollToRealTime();
  const margin = chart.getOffsetRightDistance();
  setFitBarSpace(
    chart,
    fitBarSpace(width, margin, list.length - start + barsAfter)
  );
  chart.scrollToRealTime();
  chart.scrollByDistance(-barsAfter * chart.getBarSpace().bar);
}

/** Puts the bar `index` in the middle of the price pane (Go to a date). */
export function centerOnBar(
  chart: Pick<
    Chart,
    | "getBarSpace"
    | "getDataList"
    | "getSize"
    | "scrollToDataIndex"
    | "scrollToRealTime"
  >,
  index: number
): void {
  const count = chart.getDataList().length;
  const width = mainPaneWidth(chart);
  if (count === 0 || width === null) {
    return;
  }
  const right = index + Math.floor(width / chart.getBarSpace().bar / 2);
  if (right >= count - 1) {
    chart.scrollToRealTime();
  } else {
    chart.scrollToDataIndex(Math.max(0, right));
  }
}

/** Whether the chart shows bars of `timeframe` (seconds). */
export function periodMatches(
  period: Nullable<Period>,
  timeframe: number
): boolean {
  if (period === null) {
    return false;
  }
  const { unit, span } = resolveTimeframeSpan(timeframe);
  return period.type === unit.periodType && period.span === span;
}

/** How loading older bars for a time ended. */
export type RevealOutcome =
  | { kind: "revealed" }
  /** No bar exists at or before the time. */
  | { kind: "before_data" }
  | { kind: "failed"; error: string };

/**
 * Go to a date once its bars are loaded: the bar at or before `time` in the middle of the
 * price pane. A time before the data shows the first bar at the left edge (the last older page
 * leaves the view on the bar that was first before it). A failed load leaves the view.
 */
export function showGoToDate(
  chart: Pick<
    Chart,
    | "getBarSpace"
    | "getDataList"
    | "getSize"
    | "scrollToDataIndex"
    | "scrollToRealTime"
  >,
  time: number,
  outcome: RevealOutcome
): void {
  switch (outcome.kind) {
    case "revealed":
      centerOnBar(
        chart,
        Math.max(0, barIndexAtOrBefore(chart.getDataList(), time))
      );
      return;
    case "before_data":
      scrollToFirstBar(chart);
      return;
    case "failed":
      return;
    default: {
      const unexpected: never = outcome;
      throw new Error(`Unexpected outcome: ${String(unexpected)}`);
    }
  }
}

export type RevealOptions = {
  chart: Pick<
    Chart,
    | "getDataList"
    | "scrollToDataIndex"
    | "subscribeAction"
    | "unsubscribeAction"
  >;
  /** The time to load bars back to (ms); `null` loads every older bar (All). */
  time: number | null;
  /**
   * Whether bars exist before the bar at `firstTimestamp`: the chart's own request for its next
   * older page, so the chart then reads it from the query cache.
   */
  hasOlderBars: (firstTimestamp: number) => Promise<boolean>;
  onDone: (outcome: RevealOutcome) => void;
};

/**
 * Makes the chart load older pages until its first bar is at or before `time` (or, for
 * `null`, until no older bar exists). Each page is requested the way a scroll to the first bar
 * does, so klinecharts adds it itself. Returns a function that stops it.
 */
export function revealTime({
  chart,
  time,
  hasOlderBars,
  onDone,
}: RevealOptions): () => void {
  let stopped = false;
  let listener: ActionCallback | null = null;
  let requesting = false;

  const stopListening = () => {
    if (listener !== null) {
      chart.unsubscribeAction("onVisibleRangeChange", listener);
      listener = null;
    }
  };
  const finish = (outcome: RevealOutcome) => {
    stopped = true;
    stopListening();
    onDone(outcome);
  };
  const listen = (ready: () => boolean, next: () => void) => {
    stopListening();
    const callback: ActionCallback = () => {
      if (stopped || requesting) {
        return;
      }
      if (ready()) {
        stopListening();
        // klinecharts reports the range in the middle of laying out a new page: after its
        // listeners return, it builds the bars it draws and their high and low from the range
        // it had before them. A scroll from here would move the time axis but draw those old
        // bars off the pane, so the next step (and the scroll at its end) waits until
        // klinecharts is done. `step` does nothing once stopped.
        queueMicrotask(next);
      }
    };
    listener = callback;
    chart.subscribeAction("onVisibleRangeChange", callback);
  };

  const step = () => {
    if (stopped) {
      return;
    }
    const first = chart.getDataList()[0];
    if (first === undefined) {
      listen(() => chart.getDataList().length > 0, step);
      return;
    }
    if (time !== null && first.timestamp <= time) {
      finish({ kind: "revealed" });
      return;
    }
    hasOlderBars(first.timestamp).then(
      (older) => {
        if (stopped) {
          return;
        }
        if (!older) {
          finish(
            time === null ? { kind: "revealed" } : { kind: "before_data" }
          );
          return;
        }
        listen(() => {
          const next = chart.getDataList()[0];
          return next !== undefined && next.timestamp < first.timestamp;
        }, step);
        requesting = true;
        chart.scrollToDataIndex(0);
        requesting = false;
      },
      (error: Error) => {
        if (!stopped) {
          finish({
            kind: "failed",
            error: error instanceof Error ? error.message : String(error),
          });
        }
      }
    );
  };

  step();
  return () => {
    stopped = true;
    stopListening();
  };
}
