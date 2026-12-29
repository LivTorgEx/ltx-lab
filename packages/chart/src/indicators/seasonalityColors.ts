// The heatmap colours of the Seasonality registrations (TradingView's
// `calcColor`), from the theme's up and down colours.
import type { Chart } from "klinecharts";

import { themeToneColor } from "./indicatorSeries";

/** A colour and its opacity. */
export type SeasonalityColor = { color: string; alpha: number };

/**
 * The colour of a change of `value` percent: up for ≥ 0, down below. With
 * a `cutoff`, its opacity runs from 10 % at 0 to 50 % at the cutoff and
 * beyond; without one it is opaque.
 */
export function seasonalityColor(
  chart: Chart,
  value: number,
  cutoff?: number
): SeasonalityColor {
  const color = themeToneColor(chart, value >= 0 ? "up" : "down");
  if (cutoff === undefined) {
    return { color, alpha: 1 };
  }
  const strength = cutoff > 0 ? Math.min(1, Math.abs(value) / cutoff) : 1;
  return { color, alpha: 0.1 + 0.4 * strength };
}

/** A percent as Pine's `format.percent` writes it. */
export function percentText(value: number): string {
  return `${value.toFixed(2)}%`;
}
