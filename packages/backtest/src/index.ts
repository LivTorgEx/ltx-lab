// Public API of @ltx-lab/backtest: the run protocol and result model, the
// candle download, the forecast bars, the fill model, the run loop, the bar
// replay projection, the strategy report, the main-thread client and the worker
// message loop.

// Protocol and result
export {
  DEFAULT_BACKTEST_FEES,
  candleQuality,
  qualityError,
  qualityTimeframe,
} from "./protocol";
export type {
  BacktestActionDefinition,
  BacktestActionParam,
  BacktestActionParamOption,
  BacktestActionParamVariant,
  BacktestActionValue,
  BacktestActionValues,
  BacktestBotConfig,
  BacktestFees,
  BacktestForecastSpec,
  BacktestMarginMode,
  BacktestProgram,
  BacktestProgressPhase,
  BacktestQuality,
  BacktestRange,
  BacktestRunError,
  BacktestRunErrorKind,
  BacktestRunRequest,
  BacktestSeed,
  BacktestSeedGrid,
  BacktestSeedPosition,
  BacktestStartSignal,
  BacktestSymbol,
  BacktestUnsupportedFeature,
  BacktestWorkerEvent,
  BacktestWorkerRequest,
  ForecastErrorReason,
  ScenarioActionEvent,
  ScenarioEvent,
  ScenarioEventKind,
  ScenarioSignalEvent,
} from "./protocol";
export type {
  BacktestAlertMarker,
  BacktestCandles,
  BacktestColumn,
  BacktestDiagnostic,
  BacktestDiagnosticDraft,
  BacktestDiagnosticKind,
  BacktestEquity,
  BacktestFillOrderType,
  BacktestForecastBoundary,
  BacktestForecastOpenPosition,
  BacktestHandlerErrorMarker,
  BacktestIndicator,
  BacktestMarker,
  BacktestMarkerKind,
  BacktestOpenPositionSeries,
  BacktestOpenPositions,
  BacktestOrder,
  BacktestOrderStatus,
  BacktestOrderType,
  BacktestPnlRow,
  BacktestPosition,
  BacktestPositionOrder,
  BacktestPositionSeed,
  BacktestReportMarker,
  BacktestResult,
  BacktestScenarioMarker,
  BacktestSummary,
} from "./result";

// Candles
export {
  decodeKlineRow,
  decodeKlineRows,
  errorBodyMessage,
  jsonObject,
  klineCandle,
  retryAfterBodySeconds,
  retryAfterHeaderSeconds,
} from "./data/decode";
export type { KlineRow } from "./data/decode";
export {
  DEFAULT_RETRY_AFTER_SECONDS,
  KLINE_PAGE_LIMIT,
  KlineFetchCache,
  MAX_RATE_LIMIT_RETRIES,
  fetchKlineWindow,
  fetchKlines,
  fetchPlannedKlines,
  findKlineGaps,
  gapDiagnostic,
  klineFetchKey,
  klineFetchRunError,
  klineWindows,
  klinesUrl,
  planKlineFetches,
  windowCandles,
} from "./data/klines";
export type {
  KlineClient,
  KlineFetch,
  KlineFetchError,
  KlineFetchRange,
  KlineFetchResult,
  KlineGap,
  KlineHttpResponse,
  KlinePlan,
  KlinePlanRange,
  KlinePlanResult,
  KlineSeries,
  KlineSet,
  KlineWait,
  KlineWindow,
} from "./data/klines";

// Forecast bars
export { mulberry32, irwinHallNormal } from "./forecast/prng";
export type { UniformSource } from "./forecast/prng";
export {
  DEFAULT_FORECAST_SWING_SIZE,
  FORECAST_ATR_PERIOD,
  FORECAST_HISTORY_BARS,
  FORECAST_STEP_MS,
  FORECAST_SWING_SIZES,
  FORECAST_TIMEFRAME,
  FORECAST_VOLATILITY_SCALES,
  MIN_FORECAST_HISTORY_BARS,
  forecastSpecError,
  forecastSwingSizeChoice,
  forecastVolatilityChoice,
  forecastWavePivots,
  generateForecast,
} from "./forecast/generate";
export type {
  ForecastError,
  ForecastGeneration,
  ForecastInput,
  ForecastWavePivot,
} from "./forecast/generate";
export { aggregateCandles, candleBucket } from "./forecast/aggregate";
export type { CandleWindow } from "./forecast/aggregate";
export { forecastOrigin } from "./forecast/origin";

// Fill model, positions, PnL and grid sessions
export { BarClock } from "./sim/barClock";
export { EquityRecorder } from "./sim/equity";
export {
  AT_OPEN,
  barPath,
  comparePathPoints,
  firstTouch,
  opensThrough,
  pathStart,
  reaches,
  touchFrom,
  touchPrice,
} from "./sim/pricePath";
export type {
  CrossDirection,
  PathPoint,
  PathPosition,
  PricePath,
  SimBar,
} from "./sim/pricePath";
export { OrderBook, reducesPosition, triggerDirection } from "./sim/orders";
export type {
  OrderBookOptions,
  OrderFillRecord,
  PlaceOutcome,
  RestingOrder,
  RestingOrderRequest,
} from "./sim/orders";
export {
  END_OF_RUN_NOTE,
  REDUCE_ONLY_NOTE,
  STOP_LOSS_NOTE,
  SimAccount,
  TAKE_PROFIT_NOTE,
  barProtectionExit,
  compareCandidates,
  fillPriority,
  pathVertices,
  priceProtectionExit,
  restingCandidates,
  stopLossDirection,
  takeProfitDirection,
} from "./sim/fills";
export type {
  BarStep,
  Execution,
  ExecutionCause,
  FillCandidate,
  FillOutcome,
  MarketOrderRequest,
  PathProtectionExit,
  PathVertex,
  ProtectionExit,
  SimAccountOptions,
  SimAccountResult,
  SkippedReduce,
} from "./sim/fills";
export {
  NO_PROTECTION,
  PositionBook,
  QUANTITY_TOLERANCE,
  netPnl,
  protectionLevelPrice,
  unrealizedPnl,
} from "./sim/positions";
export type {
  AppliedFill,
  PositionBookOptions,
  PositionFillRequest,
  PositionFillResult,
  PositionState,
  ProtectionLevel,
  ProtectionPatch,
  ProtectionPrices,
  SideProtection,
} from "./sim/positions";
export {
  PNL_BUCKET_MS,
  PnlTracker,
  hourlyExtrema,
  pnlBucket,
  runSummary,
} from "./sim/pnl";
export type { AccountTotals, RunTotals } from "./sim/pnl";
export {
  GRID_ENTRY_NOTE,
  GRID_LEVEL_NOTE,
  GRID_REBALANCE_NOTE,
  GRID_SEED_MISMATCH_NOTE,
  GRID_VISIBLE_LEVELS,
  GridRuntime,
  gridDesiredLevels,
  gridEntryMark,
  gridLevelMark,
  gridLevelOrderPlan,
  gridLevelsToPlace,
  gridPriceIndexIsAnomaly,
  gridVisibleLevels,
  parseGridLevelMark,
} from "./sim/grid";
export type {
  GridAccount,
  GridFill,
  GridLevelMark,
  GridLevelOrderPlan,
  GridLevelRange,
  GridOrderDelta,
  GridOrderWindow,
  GridRebalance,
  GridRestoreOutcome,
  GridRuntimeOptions,
  GridRuntimeSymbol,
  GridSession,
  GridStartOutcome,
  GridUpdateOutcome,
} from "./sim/grid";

// Run loop
export {
  MAX_EVENT_RUNS_PER_BAR,
  backtestSeedError,
  botSymbol,
  prepareBacktestRun,
  runBacktest,
  runBotConfig,
  simulateBacktestRun,
} from "./run/runner";
export type {
  BacktestRunOptions,
  BacktestRunOutcome,
  BacktestRunUpdate,
  PreparedBacktestRun,
  PreparedBacktestRunResult,
} from "./run/runner";
export {
  START_SIGNAL_EVENT_ID,
  ScenarioTimeline,
  orderedScenario,
  scenarioError,
  scenarioEventLabel,
  scenarioSignal,
  skippedScenarioDiagnostic,
  startSignalError,
  startSignalEvent,
} from "./run/scenario";
export {
  forecastBoundaryTime,
  forecastCandles,
  forecastRangeEnd,
  forecastStartTime,
} from "./run/forecastCandles";
export type { ForecastCandlesResult } from "./run/forecastCandles";
export {
  DEFAULT_YIELD_INTERVAL_MS,
  CooperativeClock,
  ProgressReporter,
  nextTurn,
  scheduleBars,
} from "./run/schedule";
export type { ScheduledBar, YieldControl } from "./run/schedule";
export {
  MAX_EVENT_DEPTH,
  RunEventQueue,
  executionOrderUpdate,
  executionPositionEvents,
  handlerLabel,
  restingOrderUpdate,
} from "./run/events";
export type { QueuedEvent } from "./run/events";
export { SimBot, reservedMarkError } from "./run/apply";
export type {
  ApplyMode,
  BacktestMarkerDraft,
  RunLog,
  SimBotOptions,
} from "./run/apply";
export { candleColumns } from "./run/candleColumns";
export { resultIndicators, timeframeLabel } from "./run/indicatorsOut";
export { ResultLog, markerRepeatKey } from "./run/resultLog";
export type { ResultLogEntries, ResultLogOptions } from "./run/resultLog";

// Bar replay
export { projectBacktestResultAt } from "./replay/projectAt";

// Strategy report (TradingView-style results)
export { backtestReport, backtestReportParts } from "./report/report";
export type {
  BacktestBuyAndHold,
  BacktestColumnStats,
  BacktestExtremeTrade,
  BacktestPartFigures,
  BacktestReport,
  BacktestReportColumn,
  BacktestReportParts,
} from "./report/report";
export {
  backtestTrades,
  capitalShare,
  closedTrades,
  positionNetPnl,
  tradeBars,
} from "./report/trades";
export type {
  BacktestClosedTrade,
  BacktestTrade,
  BacktestTradeEntry,
  BacktestTradeExit,
} from "./report/trades";
export { backtestFills } from "./report/fills";
export type { BacktestFill } from "./report/fills";
export { closeToCloseEquity, closeToCloseExtremes } from "./report/drawdown";
export { backtestBarMemory } from "./report/barMemory";
export type { BacktestBarMemory } from "./report/barMemory";
export type { BacktestEquityExtreme } from "./report/drawdown";
export {
  BACKTEST_TOTAL_PNL_DESCRIPTION,
  backtestFeeMetric,
  backtestPerformanceRows,
  backtestTradesAnalysisRows,
} from "./report/rows";
export type { BacktestMetricRow, BacktestMetricValue } from "./report/rows";

// Main-thread client and worker message loop
export { createBacktestClient } from "./client";
export type {
  BacktestClient,
  BacktestClientOptions,
  BacktestWorkerPort,
} from "./client";
export { startBacktestWorker } from "./worker/start";
export type {
  BacktestWorkerMessage,
  BacktestWorkerOptions,
  BacktestWorkerPostOptions,
  BacktestWorkerScope,
} from "./worker/start";
