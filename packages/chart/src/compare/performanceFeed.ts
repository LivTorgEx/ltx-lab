import type { Chart, Indicator } from "klinecharts";

import type { PerformanceData } from "../indicators/performance";

/** One listed symbol of the Performance indicator: its row label and its daily bars. */
export type PerformanceSymbol = PerformanceData["symbols"][number];

/**
 * Timeframe of the bars loaded for the listed symbols, in seconds: one day. Performance
 * measures daily closes; the bars cover the chart's loaded span (deep history is not loaded).
 */
export const PERFORMANCE_BARS_TIMEFRAME = 86_400;

/** The listed symbol keys in list order, each exact key once. */
export function uniquePerformanceSymbolKeys(
  symbolKeys: readonly string[]
): string[] {
  return [...new Set(symbolKeys)];
}

/**
 * The Performance data of a symbol list: one entry per listed key, in list order.
 * `undefined` while a listed symbol is still loading (the table changes once, when every
 * symbol has its bars or has none), and for an empty list (only the chart symbol's row).
 */
export function performanceData(
  symbolKeys: readonly string[],
  loaded: ReadonlyMap<string, PerformanceSymbol>
): PerformanceData | undefined {
  const symbols: PerformanceSymbol[] = [];
  for (const symbolKey of symbolKeys) {
    const entry = loaded.get(symbolKey);
    if (entry === undefined) {
      return undefined;
    }
    symbols.push(entry);
  }
  return symbols.length === 0 ? undefined : { symbols };
}

type IndicatorCalc = Indicator["calc"];

/** The template calc behind each feeding calc, so a new feed wraps the template again. */
const TEMPLATE_CALCS = new WeakMap<IndicatorCalc, IndicatorCalc>();

/**
 * Gives the Performance indicator `id` on `chart` the listed symbols' bars: its calc is
 * replaced by one that calls the template calc with `data` as `extendData`; `undefined`
 * restores the template calc. klinecharts deep-merges an `extendData` override into the
 * previous value (arrays by index, so a shorter list would keep stale rows) and does not
 * calculate again when only `extendData` changes; a new calc does both right. The same
 * feeding as the lower-timeframe indicators get (`feedIndicator`). `null` when the chart
 * has no indicator `id`.
 */
export function feedPerformance(
  chart: Pick<Chart, "getIndicators" | "overrideIndicator">,
  id: string,
  data: PerformanceData | undefined
): IndicatorCalc | null {
  const indicator = chart.getIndicators({ id })[0];
  if (indicator === undefined) {
    return null;
  }
  const template = TEMPLATE_CALCS.get(indicator.calc) ?? indicator.calc;
  const calc: IndicatorCalc =
    data === undefined
      ? template
      : (dataList, current) =>
          template(dataList, { ...current, extendData: data });
  if (calc !== template) {
    TEMPLATE_CALCS.set(calc, template);
  }
  chart.overrideIndicator({ id, name: indicator.name, calc });
  return calc;
}
