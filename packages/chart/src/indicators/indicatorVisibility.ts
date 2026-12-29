// Per-interval visibility of indicators (the Visibility tab of the indicator settings dialog):
// which stored indicators the chart draws on its interval. The drawing intervals' rules
// (`drawings/intervalVisibility.ts`) decide; on every timeframe change the chart applies
// `indicatorVisibilityFilter` through `indicatorOperations.applyVisibility`.
import { DEFAULT_INTERVAL_VISIBILITY } from "../drawings/drawingSettings";
import {
  timeframeVisibilityInterval,
  visibleOnAllIntervals,
  visibleOnInterval,
  type VisibilityInterval,
} from "../drawings/intervalVisibility";
import type {
  ChartSettingsIndicator,
  IntervalVisibility,
} from "../types/client/chart";

/** The Visibility tab value of a stored indicator: every interval when it stores none. */
export function indicatorIntervalVisibility(
  item: Pick<ChartSettingsIndicator, "visibility">
): IntervalVisibility {
  return item.visibility ?? DEFAULT_INTERVAL_VISIBILITY;
}

/**
 * `item` drawn on the intervals of `visibility`. Every interval is the default, so it is not
 * stored (an indicator without `visibility` is drawn on every interval).
 */
export function withIndicatorVisibility(
  item: ChartSettingsIndicator,
  visibility: IntervalVisibility
): ChartSettingsIndicator {
  const { visibility: _stored, ...rest } = item;
  return visibleOnAllIntervals(visibility) ? rest : { ...rest, visibility };
}

/**
 * The interval of the chart timeframe `seconds`, as the Visibility tab sees it; `null` when the
 * chart has no timeframe in seconds (every indicator is drawn).
 */
export function chartVisibilityInterval(
  seconds: number | null
): VisibilityInterval | null {
  return seconds === null || !(seconds > 0)
    ? null
    : timeframeVisibilityInterval(seconds);
}

/** Whether the Visibility of `item` draws it on `interval` (`null`: drawn). */
export function indicatorVisibleOnInterval(
  item: Pick<ChartSettingsIndicator, "visibility">,
  interval: VisibilityInterval | null
): boolean {
  return (
    interval === null ||
    visibleOnInterval(indicatorIntervalVisibility(item), interval)
  );
}

/** What decides whether the chart draws its stored indicators. */
export type IndicatorVisibilityState = {
  /** The chart timeframe in seconds; `null` without one. */
  timeframe: number | null;
  /** Hide indicators is off (`ChartSettings.drawings.indicatorsVisible`). */
  indicatorsVisible: boolean;
};

/**
 * The filter `indicatorOperations.applyVisibility` takes: an indicator is drawn while Hide
 * indicators is off and its Visibility lists the chart's interval. (The operations add each
 * indicator's own Hide.)
 */
export function indicatorVisibilityFilter(
  state: IndicatorVisibilityState
): (item: Pick<ChartSettingsIndicator, "visibility">) => boolean {
  const interval = chartVisibilityInterval(state.timeframe);
  return (item) =>
    state.indicatorsVisible && indicatorVisibleOnInterval(item, interval);
}

/** Whether the chart draws `item`: not hidden, and drawn by `indicatorVisibilityFilter`. */
export function indicatorShown(
  item: Pick<ChartSettingsIndicator, "indicator" | "visibility">,
  state: IndicatorVisibilityState
): boolean {
  return (
    item.indicator.visible !== false && indicatorVisibilityFilter(state)(item)
  );
}
