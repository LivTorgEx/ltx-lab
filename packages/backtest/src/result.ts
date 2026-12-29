/**
 * The result of one browser run: virtual chart data plus the numbers the
 * existing backtest views show. Nothing of it is saved.
 *
 * Field names are snake_case so that the parts plug into the existing server
 * backtest types (`StrategyLeaderBacktestPosition`, `StrategyLeaderBacktestPnlRow`,
 * the chart's `BacktestRunPositionSchema`). Everything is plain data, so the
 * result survives `postMessage`.
 *
 * Bar replay (`replay/projectAt.ts`) shows the result as it stood at a bar:
 * - Orders, positions, fills and markers carry a `bar_time`: the open time
 *   (ms) of the bar whose processing produced them. Fills inside a bar carry
 *   that bar; actions at a bar close carry the bar that closed (their `time`
 *   is the close, which is also the next bar's open); the startup run carries
 *   the first bar. Their lists are in `bar_time` order. Diagnostics are notes
 *   of the whole run and carry none.
 * - Series are columns (typed arrays, transferable), one entry per simulated
 *   bar, not one object per bar: `candles` holds the bars, `equity` and
 *   `open_positions` the account at each bar close.
 */
import type {
  IndicatorName,
  IndicatorPane,
  JsonValue,
  OrderSide,
  PositionSide,
  ProgramAlertSeverity,
} from "@ltx-lab/engine";
import type { BacktestQuality, ScenarioEvent } from "./protocol";

/**
 * One `ta.*` dependency of the program (an indicator configuration on a
 * timeframe). The chart draws it as a normal chart indicator; the result
 * holds no per-bar values.
 */
export type BacktestIndicator = {
  /** QuantFlow indicator name; `candle` is the bars themselves and never listed. */
  name: Exclude<IndicatorName, "candle">;
  /** Every parameter in catalog order; omitted optional ones hold their default. */
  params: number[];
  /** Seconds. */
  timeframe: number;
  pane: IndicatorPane;
  /** Legend title, e.g. `ema(9) 5m`. */
  title: string;
};

/** Order types of resting orders. */
export type BacktestOrderType = "limit" | "stop_market";

/** `new` = still working when the run ended. */
export type BacktestOrderStatus = "new" | "filled" | "canceled";

/** A resting order (program `order.place`, `position.open` entry, grid level). */
export type BacktestOrder = {
  id: number;
  mark: string | null;
  position_side: PositionSide;
  side: OrderSide;
  order_type: BacktestOrderType;
  /** Limit price, or the trigger price of a stop-market order. */
  price: number;
  qty: number;
  filled_qty: number;
  reduce_only: boolean;
  /** Milliseconds. */
  placed_at: number;
  /** Milliseconds of the fill or cancel; `null` while still working. */
  ended_at: number | null;
  status: BacktestOrderStatus;
  fee: number | null;
  realized_pnl: number | null;
  /** Open time (ms) of the bar the order was placed in. */
  bar_time: number;
  /** Open time (ms) of the bar of the fill or cancel; `null` while still working. */
  ended_bar_time: number | null;
};

/** Order types of a fill. */
export type BacktestFillOrderType = "market" | "limit" | "stop_market";

/** One fill of a position (server `StrategyLeaderBacktestOrder`). */
export type BacktestPositionOrder = {
  id: number;
  price: number;
  /** Signed: buy positive, sell negative. */
  qty: number;
  side: OrderSide;
  order_type: BacktestFillOrderType;
  /** `|qty| × price`. */
  amount: number;
  fee: number | null;
  /** Gross realized PnL; exits only. */
  realized_pnl: number | null;
  /** Trigger price of a stop fill; 0 otherwise. */
  stop_price: number;
  /** Milliseconds. */
  created_at: number;
  /** Milliseconds. */
  update_at: number;
  note: string | null;
  mark: string | null;
  /** Open time (ms) of the bar of the fill. */
  bar_time: number;
};

/** One position (server `StrategyLeaderBacktestPosition`). */
export type BacktestPosition = {
  id: number;
  side: PositionSide;
  /** Gross PnL; net = `total_profit - fee`. */
  total_profit: number;
  fee: number;
  max_profit: number;
  max_loss: number;
  open_notional: number | null;
  max_notional: number | null;
  min_notional: number | null;
  orders: BacktestPositionOrder[];
  /** Open time (ms) of the bar of the opening fill. */
  bar_time: number;
  /** Open time (ms) of the bar of the closing fill; `null` while open. */
  closed_bar_time: number | null;
  /**
   * A running bot's position the run started with (a seeded run): its size,
   * entry price and open time at B. The position's figures and fills cover
   * the run only, and its `bar_time` is B. Null for a position the run
   * opened; server runs omit it.
   */
  seed?: BacktestPositionSeed | null;
};

/** The bot's position a seeded run started with. */
export type BacktestPositionSeed = {
  /** Milliseconds the bot's position opened. */
  opened_at: number;
  /** Base quantity. */
  qty: number;
  entry_price: number;
};

/** One UTC hour of cumulative PnL (server `StrategyLeaderBacktestPnlRow`). */
export type BacktestPnlRow = {
  /** Milliseconds of the UTC hour. */
  time: number;
  pnl: number;
  min_pnl: number;
  max_pnl: number;
  fee: number;
  funding_fee: number;
  volume: number;
  long_pnl: number;
  short_pnl: number;
};

/**
 * Where a marker sits on the chart. A marker that repeats soon after its
 * previous occurrence extends that marker instead of adding one (see
 * `ResultLog`): `count` occurrences from `time` to `last_time`.
 */
type BacktestMarkerBase = {
  /** Unique within the result. */
  id: number;
  /** Milliseconds of the first occurrence. */
  time: number;
  price: number;
  /** Occurrences this marker stands for; at least 1. */
  count: number;
  /** Milliseconds of the last occurrence (`time` when `count` is 1). */
  last_time: number;
  /** Open time (ms) of the bar of the first occurrence. */
  bar_time: number;
  /** Open time (ms) of the bar of the last occurrence. */
  last_bar_time: number;
};

/**
 * A scenario event that was applied. `time` is the bar close it applied at;
 * `event.time_ms` is the time the scenario asked for.
 */
export type BacktestScenarioMarker = BacktestMarkerBase & {
  kind: "scenario";
  event: ScenarioEvent;
};

/** `alert.info` / `alert.warn` / `alert.error` of a handler. */
export type BacktestAlertMarker = BacktestMarkerBase & {
  kind: "alert";
  severity: ProgramAlertSeverity;
  message: string;
};

/** `bot.report(payload)` of a handler. */
export type BacktestReportMarker = BacktestMarkerBase & {
  kind: "report";
  payload: JsonValue;
};

/** A handler failed; its actions were discarded and the run continued. */
export type BacktestHandlerErrorMarker = BacktestMarkerBase & {
  kind: "handler_error";
  /** The handler, e.g. `main`, `on_indicator(300)`, `on_action(code)`. */
  handler: string;
  message: string;
};

export type BacktestMarker =
  | BacktestScenarioMarker
  | BacktestAlertMarker
  | BacktestReportMarker
  | BacktestHandlerErrorMarker;

export type BacktestMarkerKind = BacktestMarker["kind"];

/** Run totals (server `backtest_run` columns). */
export type BacktestSummary = {
  margin: number;
  margin_leverage: number;
  /** Gross; net = `profit - fee`. */
  profit: number;
  fee: number;
  volume: number;
};

/**
 * The run state at the end of the real history (a run with a forecast):
 * when the last quality bar before `time` closed, the bar at T0 on 1m
 * candles. The forecast part of the run is `summary` minus `history`. A
 * seeded run starts at B: its history is zero and its open positions are the
 * seeded ones at P0.
 */
export type BacktestForecastBoundary = {
  /**
   * H: the open of the quality bar that holds B = `origin.time` + 60 000,
   * the open of the first forecast bar. It is B on 1m candles and whenever
   * B is a quality bar open; otherwise the bar from H holds the real 1m bars
   * before B and the forecast after it.
   */
  time: number;
  /**
   * The fills of the bars before `time` (their `bar_time` is before it; the
   * actions at the close of the last bar before it happen at `time` and
   * count here): gross PnL, fees, volume (net = `profit - fee`). A snapshot
   * of the run totals when that bar closed.
   */
  history: Pick<BacktestSummary, "profit" | "fee" | "volume">;
  /**
   * Positions open when the last bar before `time` closed; unrealized gross
   * PnL at P0 when `time` is B, at that bar's close otherwise.
   */
  open_positions: BacktestForecastOpenPosition[];
};

/** A position open at the end of the real history. */
export type BacktestForecastOpenPosition = {
  side: PositionSide;
  qty: number;
  entry_price: number;
  unrealized_pnl: number;
};

/**
 * - `data_gap`: candles are missing in the fetched range.
 * - `skipped_open`: an open was skipped (for example below the minimum quantity).
 * - `not_modelled`: the program uses something the browser does not simulate.
 * - `handler_error`: a handler failed (also drawn as a marker).
 * - `scenario_skipped`: a scenario event or the start signal was not applied
 *   (no bar close reached it, the bot had stopped, or the program has no
 *   `@on_signal` for a scenario signal or the start signal).
 */
export type BacktestDiagnosticKind =
  | "data_gap"
  | "skipped_open"
  | "not_modelled"
  | "handler_error"
  | "scenario_skipped";

/** One occurrence of a diagnostic, as the run reports it. */
export type BacktestDiagnosticDraft = {
  /** Milliseconds, or `null` when the diagnostic is not tied to a time. */
  time: number | null;
  kind: BacktestDiagnosticKind;
  message: string;
};

/**
 * A diagnostic of the result. Occurrences with the same kind and message are
 * one entry: `count` of them, the first at `time`, the last at `last_time`.
 */
export type BacktestDiagnostic = BacktestDiagnosticDraft & {
  /** Milliseconds of the last occurrence tied to a time, or `null`. */
  last_time: number | null;
  /** Occurrences; at least 1. */
  count: number;
};

/** One value per simulated bar, oldest bar first. */
export type BacktestColumn = Float64Array<ArrayBuffer>;

/** The simulated bars as columns (the range bars the run used). */
export type BacktestCandles = {
  /** Milliseconds of the bar open, ascending. */
  timestamp: BacktestColumn;
  open: BacktestColumn;
  high: BacktestColumn;
  low: BacktestColumn;
  close: BacktestColumn;
  volume: BacktestColumn;
  /** Taker buy volume; NaN when the bar has no taker split. */
  qty_buy: BacktestColumn;
  /** Taker sell volume; NaN when the bar has no taker split. */
  qty_sell: BacktestColumn;
};

/**
 * The account at each bar close, after everything of that bar (`summary` and
 * the hourly `pnl` rows at that bar).
 */
export type BacktestEquity = {
  /** Net PnL: closed positions plus the open ones valued at the close. */
  pnl: BacktestColumn;
  /** Gross realized PnL of every position (`summary.profit`). */
  profit: BacktestColumn;
  fee: BacktestColumn;
  volume: BacktestColumn;
  /** `pnl` of the long positions (closed ones net, open ones at the close). */
  long_pnl: BacktestColumn;
  /** `pnl` of the short positions. */
  short_pnl: BacktestColumn;
  /**
   * The lowest and highest net PnL inside the bar: the account valued at
   * every price the fill model processes in it (the open, both extremes, each
   * fill, the close), before and after what happens at that price. Between
   * those prices the positions do not change and the price moves one way, so
   * no lower or higher PnL is reached on the assumed path.
   */
  min_pnl: BacktestColumn;
  max_pnl: BacktestColumn;
};

/**
 * The open position of one side at each bar close, with the `BacktestPosition`
 * figures it had then; NaN while the side is flat.
 */
export type BacktestOpenPositionSeries = {
  total_profit: BacktestColumn;
  fee: BacktestColumn;
  max_profit: BacktestColumn;
  max_loss: BacktestColumn;
  open_notional: BacktestColumn;
  max_notional: BacktestColumn;
  min_notional: BacktestColumn;
};

/** The open positions at each bar close, per side. */
export type BacktestOpenPositions = {
  [S in PositionSide]: BacktestOpenPositionSeries;
};

export type BacktestResult = {
  symbol_key: string;
  quality: BacktestQuality;
  /** Milliseconds, inclusive. */
  start: number;
  /** Milliseconds, exclusive. */
  end: number;
  indicators: BacktestIndicator[];
  orders: BacktestOrder[];
  positions: BacktestPosition[];
  pnl: BacktestPnlRow[];
  markers: BacktestMarker[];
  summary: BacktestSummary;
  diagnostics: BacktestDiagnostic[];
  candles: BacktestCandles;
  /** Entry `i` is the close of `candles` bar `i`. */
  equity: BacktestEquity;
  /** Entry `i` is the close of `candles` bar `i`. */
  open_positions: BacktestOpenPositions;
  /** The state at the end of the real history; null without a forecast. */
  forecast_boundary: BacktestForecastBoundary | null;
};
