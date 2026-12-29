import type { Candle } from "@ltx-lab/ta";
import { getIndicatorDefinition } from "./catalog";
import type { IndicatorConfig, IndicatorRow } from "./catalog";

/**
 * One entry per candle. `null` marks a warm-up bar: the indicator has not yet
 * seen enough bars for its parameters. Reading a warm-up bar is an
 * "insufficient candle history" error for the caller.
 */
export type IndicatorSeries = readonly (IndicatorRow | null)[];

/**
 * Bars needed before the first value counts: the largest whole-number
 * parameter (the period for most indicators; 0 for `candle`).
 */
export function requiredHistory(config: IndicatorConfig): number {
  let required = 0;
  for (const parameter of config.parameters) {
    if (Number.isInteger(parameter) && parameter > required) {
      required = parameter;
    }
  }
  return required;
}

/**
 * Calculates an indicator over a candle window, seeded at the first candle.
 * Candles must be closed bars in ascending time order. Row `i` is `null`
 * while `i + 1 < requiredHistory(config)`.
 */
export function calculateSeries(
  candles: readonly Candle[],
  config: IndicatorConfig
): IndicatorSeries {
  const calculator = getIndicatorDefinition(config.name).create(
    config.parameters
  );
  const required = requiredHistory(config);

  return candles.map((candle, index) => {
    const row = calculator.next(candle);
    return index + 1 < required ? null : row;
  });
}
