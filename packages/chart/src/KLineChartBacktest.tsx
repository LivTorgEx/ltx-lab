import type { ChartForecastProps } from "./forecast/types";
import { useSymbolKeyFromAll } from "./hooks/api/symbolHooks";
import type { BacktestRunWithPositionsSchema } from "./types/backtest/backtestRun";
import {
  CHART_FEATURES_BACKTEST,
  resolveChartFeatures,
  type KLineChartFeatures,
} from "./types/client/features";
import type {
  DrawingStorageError,
  KLineChartNotice,
} from "./types/client/notice";
import type { ChartScreenshotOutcome } from "./types/client/screenshot";
import { KLineChart } from "./KLineChart";

type Props = {
  /**
   * The run to draw. Keep the same object between renders: its replay source feeds the
   * replay, and a new one reloads it.
   */
  backtestRun: BacktestRunWithPositionsSchema;
  /** Timeframes (seconds) the API provider supports for the backtest symbol. */
  supportedTimeframes: readonly number[];
  timeEndLoader?: number;
  /**
   * Chart tools; an omitted flag keeps `CHART_FEATURES_BACKTEST`. Replay needs a replay
   * source in the run (`backtestRun.replay`).
   */
  features?: Partial<KLineChartFeatures>;
  /**
   * The replay cursor (open time, ms, of the newest revealed bar); `null` when no replay
   * runs. Result views show the run at the cursor (`projectBacktestResultAt`).
   */
  onReplayCursor?: (cursor: number | null) => void;
  /** What a screenshot download or copy did, for the consumer's own notifications. */
  onScreenshot?: (outcome: ChartScreenshotOutcome) => void;
  /** A message for the user (`KLineChart` `onNotice`), for the consumer's own notifications. */
  onNotice?: (notice: KLineChartNotice) => void;
  /** A drawing storage read or write failed (`KLineChart` `onDrawingStorageError`). */
  onDrawingStorageError?: (error: DrawingStorageError) => void;
  /** The Simulation's forecast on this chart (`KLineChart` `forecast`). */
  forecast?: ChartForecastProps;
};

/**
 * The backtest chart: the positions with their fills and the indicators of a
 * backtest run (`KLineChart backtestRun`). Each data source converts its
 * result to `BacktestRunWithPositionsSchema`.
 *
 * A run with a replay source replays its bars on its timeframe: each step
 * draws the positions as they stood at the cursor (`replay.at`), with nothing
 * after it, and the indicators compute on the revealed bars only.
 */
export function KLineChartBacktest({
  backtestRun,
  supportedTimeframes,
  timeEndLoader,
  features,
  onReplayCursor,
  onScreenshot,
  onNotice,
  onDrawingStorageError,
  forecast,
}: Props) {
  const token = useSymbolKeyFromAll(backtestRun.symbol_key);
  const replay = backtestRun.replay;
  const chartFeatures = resolveChartFeatures(
    { ...CHART_FEATURES_BACKTEST, ...features },
    replay !== undefined
  );

  if (!token) {
    return null;
  }

  return (
    <KLineChart
      token={token}
      chartSettingName="backtest"
      supportedTimeframes={supportedTimeframes}
      timeEndLoader={timeEndLoader}
      enableRealTime={false}
      height={600}
      features={chartFeatures}
      replaySource={replay}
      onReplayCursor={onReplayCursor}
      onScreenshot={onScreenshot}
      onNotice={onNotice}
      onDrawingStorageError={onDrawingStorageError}
      backtestRun={backtestRun}
      forecast={forecast}
    />
  );
}
