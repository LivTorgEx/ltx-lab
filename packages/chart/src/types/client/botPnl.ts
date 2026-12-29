import type {
  PnlSeries,
  PnlSeriesPane,
  PnlSeriesSettings,
} from "../../indicators/pnlSeries";

/** One bot the consumer shows on the chart: one "Bot PnL" line. */
export type ChartBotPnlLine = {
  /** The consumer's stable id of the line (for example the bot id). */
  readonly id: string;
  /** The bot's name, shown in the legend. */
  readonly name: string;
  /**
   * The bot's report rows as a series (`pnlSeriesFromHourlyRows` of
   * `pnlHourlyRowsFromReportRows`); empty while they load.
   */
  readonly series: PnlSeries;
  /**
   * The lines it draws, as those of "Backtest PnL" (its settings dialog); a new line starts
   * with `DEFAULT_BOT_PNL_SETTINGS` (only the PnL).
   */
  readonly settings: PnlSeriesSettings;
  /** The pane all bots share, or a pane of its own (the legend's Move to). */
  readonly pane: PnlSeriesPane;
};

/** The time span (ms) of a chart's loaded bars: the first bar's open to the last bar's close. */
export type ChartLoadedRange = {
  readonly from: number;
  readonly to: number;
};

/**
 * The "Bot PnL" lines of a chart (`KLineChart` `botPnl`). The lines share one pane under the
 * candles; a line with `pane: "own"` gets a pane of its own. The settings dialog, the legend's
 * Move to and the tooltip's remove act through the callbacks; the consumer keeps the state.
 */
export type ChartBotPnl = {
  readonly lines: readonly ChartBotPnlLine[];
  /** A line's settings dialog was saved. */
  readonly onSettingsChange: (id: string, settings: PnlSeriesSettings) => void;
  /** A line was moved to the shared pane or to a pane of its own (the legend's Move to). */
  readonly onPaneChange: (id: string, pane: PnlSeriesPane) => void;
  /** A line was removed from its tooltip. */
  readonly onRemove: (id: string) => void;
  /**
   * The loaded bars changed: the consumer loads the report rows for this range. `null`
   * while the chart has no bars.
   */
  readonly onLoadedRangeChange: (range: ChartLoadedRange | null) => void;
};
