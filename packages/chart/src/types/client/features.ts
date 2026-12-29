/** Chart tools a surface shows. Prop `features` on `KLineChart` and its variant wrappers. */
export type KLineChartFeatures = {
  drawings: boolean;
  chartType: boolean;
  priceScale: boolean;
  screenshot: boolean;
  compare: boolean;
  /** Bar replay; it runs only on a chart that has a replay source. */
  replay: boolean;
  /** Typing a letter or digit on the focused chart opens symbol search or the interval dialog. */
  typeToSearch: boolean;
  /**
   * The symbol name after the main menu of the top toolbar (plain text, or the app's
   * `renderSymbolSearch`). Off: the toolbar has no name and no symbol search, and Compare
   * takes its place; for a surface whose own token selection sits outside the chart.
   */
  symbolName: boolean;
};

/** Every flag set, as `resolveChartFeatures` returns and the presets give. */
export type ResolvedChartFeatures = Required<KLineChartFeatures>;

/** Every tool: the trade page; without replay on the trading-lead market chart. */
export const CHART_FEATURES_FULL: Readonly<ResolvedChartFeatures> = {
  drawings: true,
  chartType: true,
  priceScale: true,
  screenshot: true,
  compare: true,
  replay: true,
  typeToSearch: true,
  symbolName: true,
};

/** Backtest charts: replay turns on only when the backtest data carries a replay source. */
export const CHART_FEATURES_BACKTEST: Readonly<ResolvedChartFeatures> = {
  drawings: true,
  chartType: true,
  priceScale: true,
  screenshot: true,
  compare: false,
  replay: true,
  typeToSearch: false,
  symbolName: true,
};

/** Screener and the default when a surface passes no `features`. */
export const CHART_FEATURES_MINIMAL: Readonly<ResolvedChartFeatures> = {
  drawings: true,
  chartType: true,
  priceScale: true,
  screenshot: true,
  compare: false,
  replay: false,
  typeToSearch: false,
  symbolName: true,
};

/**
 * The tools a chart shows: the requested flags over `CHART_FEATURES_MINIMAL` (an omitted
 * prop or flag keeps its default). Replay stays off when the chart has no replay source.
 */
export function resolveChartFeatures(
  features: Partial<KLineChartFeatures> | undefined,
  hasReplaySource: boolean
): ResolvedChartFeatures {
  const base = CHART_FEATURES_MINIMAL;
  return {
    drawings: features?.drawings ?? base.drawings,
    chartType: features?.chartType ?? base.chartType,
    priceScale: features?.priceScale ?? base.priceScale,
    screenshot: features?.screenshot ?? base.screenshot,
    compare: features?.compare ?? base.compare,
    replay: hasReplaySource && (features?.replay ?? base.replay),
    typeToSearch: features?.typeToSearch ?? base.typeToSearch,
    symbolName: features?.symbolName ?? base.symbolName,
  };
}
