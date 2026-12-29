// Whether a chart offers bar replay: hidden without the feature or while the
// Simulation's forecast is shown; disabled, with the reason, on the chart types TradingView
// cannot replay.

import { CHART_TYPE_LABELS, isReplayableChartType } from "../display/chartType";
import type { ChartType } from "../types/client/chart";

/**
 * Why replay is disabled on a chart type TradingView cannot replay (TradingView Bar replay
 * help).
 */
export function chartTypeReplayReason(chartType: ChartType): string {
  return `Bar replay is not available for ${CHART_TYPE_LABELS[chartType]}`;
}

/**
 * - `hidden`: no replay control (the surface has no replay, or the Simulation's forecast is
 *   shown).
 * - `disabled`: the Replay button shows, disabled with `reason`; a running replay ends.
 * - `available`: replay can start.
 */
export type ReplayAvailability =
  | { kind: "hidden" }
  | { kind: "disabled"; reason: string }
  | { kind: "available" };

export type ReplayAvailabilityInput = {
  /** `features.replay` with a replay source. */
  enabled: boolean;
  /** The Simulation's `forecast` is passed to the chart. */
  forecast: boolean;
  chartType: ChartType;
};

export function replayAvailability({
  enabled,
  forecast,
  chartType,
}: ReplayAvailabilityInput): ReplayAvailability {
  if (!enabled || forecast) {
    return { kind: "hidden" };
  }
  if (!isReplayableChartType(chartType)) {
    return { kind: "disabled", reason: chartTypeReplayReason(chartType) };
  }
  return { kind: "available" };
}
