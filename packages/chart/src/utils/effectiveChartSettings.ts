import type {
  ChartSettings,
  ChartSettingsCompare,
} from "../types/client/chart";
import type { KLineChartFeatures } from "../types/client/features";

const NO_COMPARES: ChartSettingsCompare[] = [];

/**
 * The settings as the chart draws them. `timeframe` is the timeframe in effect (a stored one
 * the provider does not support falls back without being saved). A tool that is turned off
 * shows its default (candles, linear scale, no compares), so the controls, the data loader
 * and the screenshot caption read what is drawn. The stored settings are kept as they are.
 * Returns `settings` itself when nothing differs.
 */
export function effectiveChartSettings(
  settings: ChartSettings,
  timeframe: number,
  features: Pick<KLineChartFeatures, "chartType" | "priceScale" | "compare">
): ChartSettings {
  const chartType = features.chartType ? settings.chartType : "candles";
  const priceScale = features.priceScale ? settings.priceScale : "linear";
  const compare = features.compare ? settings.compare : NO_COMPARES;

  if (
    timeframe === settings.timeframe &&
    chartType === settings.chartType &&
    priceScale === settings.priceScale &&
    compare === settings.compare
  ) {
    return settings;
  }
  return { ...settings, timeframe, chartType, priceScale, compare };
}
