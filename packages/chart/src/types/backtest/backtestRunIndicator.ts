import type { ChartSettingsIndicator } from "../client/chart";

/**
 * An indicator of a backtest run. It is drawn like a chart indicator while the
 * chart timeframe equals `timeframe` (seconds) and is never saved to the
 * chart settings.
 */
export type BacktestRunIndicatorSchema = ChartSettingsIndicator & {
  timeframe: number;
};
