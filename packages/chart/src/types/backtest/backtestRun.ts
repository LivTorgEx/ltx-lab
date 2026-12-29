import type { PnlSeries } from "../../indicators/pnlSeries";
import type { KLineChartDataAdapter } from "../client/dataAdapter";
import type { BacktestRunIndicatorSchema } from "./backtestRunIndicator";
import type { BacktestRunPositionSchema } from "./backtestRunPosition";

/**
 * Bar replay of a backtest run with no look-ahead. The replay is locked to the run's
 * timeframe and range.
 */
export type BacktestReplaySource = {
  /** Seconds: the timeframe of the run's bars. */
  timeframe: number;
  /** Milliseconds, inclusive: the first bar of the run opens at or after it. */
  start: number;
  /** Milliseconds, exclusive. */
  end: number;
  /** The bars the run used (`timeframe` only). */
  loadBars: KLineChartDataAdapter["loadBars"];
  /**
   * The run as it stood once the bar that opens at or before `cursor` (ms) closed; pure.
   * Frames carry no replay source of their own.
   */
  at: (cursor: number) => BacktestRunWithPositionsSchema;
};

export type BacktestRunWithPositionsSchema = {
  id: number;
  name?: string;
  symbol_name?: string;
  symbol_key?: string;
  positions?: BacktestRunPositionSchema[];
  indicators?: BacktestRunIndicatorSchema[];
  /**
   * The run's PnL over time, drawn by the "Backtest PnL" indicator in its own pane: the net
   * PnL, the long and short PnL and the lowest and highest PnL of each step. A browser run
   * carries its account at every bar close (`backtestRunFromResult`); a server run carries
   * its hourly PnL rows (`pnlSeriesFromHourlyRows`).
   */
  pnl_series?: PnlSeries;
  /** Present only when the source supports bar replay. */
  replay?: BacktestReplaySource;
};
