/**
 * One browser backtest run: request checks, compile, candle download and the
 * bar loop.
 *
 * Run loop on the quality bars (open `t`, close `c = t + timeframe`):
 * 1. Start: TA contexts from the warm-up bars closed by the first bar's
 *    open, i.e. every bar before the first simulated bar; `main()` runs
 *    once, at the first bar's open time (the range start when it is on the
 *    bar grid) with that bar's open as the current price; its effects are
 *    applied. With a start signal, its `@on_signal` runs next,
 *    at the same time and price on the same variables, before bar 1 and
 *    before any scenario event; the signal becomes the `scenario` marker of
 *    the event `start`. A program without `@on_signal` gets a
 *    `scenario_skipped` diagnostic for it instead. The events of `main()`'s
 *    fills run their handlers after that `@on_signal` (live queues them
 *    behind the start signal), then those of the signal's fills; without a
 *    start signal they run right after `main()`.
 * 2. Intra-bar: the account's fills in price-path order (resting and grid
 *    orders and protection exits, see `sim/fills.ts`). After each fill its
 *    events run the program's handlers (`@on_order_update`,
 *    `@on_position_opened`, `@on_position_closed`, `@on_position_update`)
 *    in order, at the fill price and the bar open time; each handler's
 *    actions are applied before the next event runs. At the bar open and at
 *    each path vertex (first extreme, second extreme, close), after the
 *    fills at or before it, the grid fast-move rebalance is checked at the
 *    vertex price (`sim/grid.ts`); its fills run their handlers the same
 *    way.
 * 3. Bar close (current price = close, time = `c`):
 *    a. every timeframe whose bar closed gets its new context first, then
 *       the `@on_indicator(tf)` handlers run in ascending timeframe order
 *       (two-phase, live);
 *    b. `@on_market_decision` never runs (one `not_modelled` diagnostic);
 *    c. scenario events due at `c` run in order: an action event runs
 *       `@on_action(code)`, a signal event runs `@on_signal(signal)` on the
 *       persistent variables; each applied event becomes a `scenario`
 *       marker. A program without `@on_signal` gets a `scenario_skipped`
 *       diagnostic for a signal instead, and no marker (as for the start
 *       signal). Then each repeating signal event (`repeat`, the server's
 *       `Infinity` trigger) after whose previous run a position closed runs
 *       again, at `c` and the close, the same way;
 *    d. the take-profit and stop-loss levels are checked at the close;
 *    e. the bar completes: position extremes and the hourly PnL row.
 *    Effects are applied after every handler (`SimBot.applyOutcome`), and
 *    the events they cause run their handlers before the next step.
 * 4. End: every open position is closed at the last close (market fee, note
 *    "backtest end"); no handler runs for these closes.
 *
 * A run with a forecast (`request.forecast`) trades the fetched history up
 * to B (T0 + 1m) and goes on, through the same loop, on the generator's
 * bars from B (`run/forecastCandles.ts`): positions, orders, grid sessions
 * and variables carry over and nothing happens at T0. On candles longer
 * than 1m the history part ends at H, the open of the quality bar that
 * holds B (B itself when it is a quality bar open); the bar from H holds the
 * real 1m bars before B and the forecast after it. Once the last bar before
 * H has closed (before the bar from H, or before the start when the range
 * starts at H) the run records `forecast_boundary`: the run totals and the
 * open positions valued at P0 when H is B, at the close of that last bar
 * otherwise. Without a forecast the run ends at the range end (H on the
 * trade page), where the open positions close.
 *
 * A seeded run (`request.seed`, no program) continues a running bot's Grid
 * from B on the forecast bars (1m candles, the range starts at B): at B the
 * seed's positions open, then its Grid sessions continue from their saved
 * cursors at P0 (`GridRuntime.restore`), and the boundary is recorded with
 * the seeded positions at P0. No program runs: no `main()`, no start signal,
 * no handler, indicator or scenario event, and nothing is fetched beyond the
 * generator's 1m window. The bar loop goes on as above (grid fills, the
 * fast-move rebalance at every vertex), and the open positions close at the
 * end.
 *
 * In cash margin mode the bot runs with leverage 1 (sizing, the summary) and
 * a short grid is refused (live); the program's signals keep the request
 * leverage, as live and the server preview pass it.
 *
 * A failed handler is a `handler_error` diagnostic and marker; its actions
 * are discarded, the module variables it assigned are kept, and the run
 * goes on. After `bot.stop` no handler runs; fills of protection levels and
 * the PnL rows go on until the end of the run.
 *
 * The loop checks the abort signal at every bar and pauses for the event
 * loop every `yieldIntervalMs`, so a worker can receive `cancel`.
 *
 * Repeated diagnostics and markers are merged (`run/resultLog.ts`). The
 * diagnostic, position, fill, resting-order and marker lists are not capped:
 * every diagnostic and every fill of every position is listed. Indicators are
 * listed as configurations only (`run/indicatorsOut.ts`). The per-bar series
 * (candles, equity, open positions) are columns of a fixed size per bar.
 *
 * Bar replay: a `BarClock` enters the first bar before the startup run and
 * each bar before its fills, so every record carries the bar that produced
 * it; the end closes belong to the last bar.
 */
import {
  BotProgramRunner,
  Decimal,
  NO_POSITION_MARGINS,
  TaState,
  autoMaxAmount,
  compileBotProgram,
  decimalFromF64,
  executionDirections,
  fail,
  formatEngineError,
  ok,
} from "@ltx-lab/engine";
import { assertNever } from "../assertNever";
import {
  fetchPlannedKlines,
  gapDiagnostic,
  klineFetchRunError,
  planKlineFetches,
} from "../data/klines";
import { klineFetchKey } from "../data/klines";
import {
  FORECAST_STEP_MS,
  FORECAST_TIMEFRAME,
  forecastSpecError,
} from "../forecast/generate";
import { qualityError, qualityTimeframe } from "../protocol";
import { BarClock } from "../sim/barClock";
import { GridRuntime } from "../sim/grid";
import { SimAccount } from "../sim/fills";
import { PositionBook, unrealizedPnl } from "../sim/positions";
import { runSummary } from "../sim/pnl";
import { SimBot } from "./apply";
import { candleColumns } from "./candleColumns";
import { MAX_EVENT_DEPTH, RunEventQueue } from "./events";
import {
  forecastBoundaryTime,
  forecastCandles,
  forecastRangeEnd,
  forecastStartTime,
} from "./forecastCandles";
import { resultIndicators } from "./indicatorsOut";
import { ResultLog } from "./resultLog";
import {
  ScenarioTimeline,
  scenarioError,
  scenarioSignal,
  skippedScenarioDiagnostic,
  startSignalError,
  startSignalEvent,
} from "./scenario";
import {
  CooperativeClock,
  DEFAULT_YIELD_INTERVAL_MS,
  ProgressReporter,
  nextTurn,
  scheduleBars,
} from "./schedule";
import type {
  BotConfig,
  BotDirection,
  BotProgram,
  BotRunOutcome,
  BotSymbol,
  EngineError,
  SourceLocation,
  TaRequirement,
  ValueResult,
} from "@ltx-lab/engine";
import type {
  KlineFetch,
  KlineFetchCache,
  KlinePlan,
  KlineSet,
  KlineWait,
} from "../data/klines";
import type {
  BacktestBotConfig,
  BacktestForecastSpec,
  BacktestProgressPhase,
  BacktestRunError,
  BacktestRunRequest,
  BacktestSeed,
  BacktestSymbol,
  ScenarioEvent,
} from "../protocol";
import type { BacktestForecastBoundary, BacktestResult } from "../result";
import type { GridRestoreOutcome } from "../sim/grid";
import type { QueuedEvent } from "./events";
import type { ScheduledBar, YieldControl } from "./schedule";

/** Most event handler runs in one bar; later events of that bar are dropped. */
export const MAX_EVENT_RUNS_PER_BAR = 10_000;

/** What a run reports while it works. */
export type BacktestRunUpdate =
  | {
      readonly type: "compiled";
      readonly requirements: readonly TaRequirement[];
    }
  | {
      readonly type: "progress";
      readonly phase: BacktestProgressPhase;
      /** 0–100. */
      readonly percent: number;
    };

/** The end of a run: its result, or why there is none. */
export type BacktestRunOutcome =
  | { readonly ok: true; readonly result: BacktestResult }
  | { readonly ok: false; readonly error: BacktestRunError };

export type BacktestRunOptions = {
  /** Aborting it cancels the run (fetch and simulation). */
  readonly signal: AbortSignal;
  readonly onUpdate?: (update: BacktestRunUpdate) => void;
  /** Candle fetch; the global `fetch` by default. */
  readonly fetch?: KlineFetch;
  /** Wait after a 429; a timer by default. */
  readonly wait?: KlineWait;
  /** Pause of the simulation loop; a zero-delay timer by default. */
  readonly yieldControl?: YieldControl;
  /** Milliseconds between pauses; default 50. */
  readonly yieldIntervalMs?: number;
  /** Wall clock for the pauses; `Date.now` by default. */
  readonly clock?: () => number;
  /**
   * The worker's last fetch: a run whose plan and symbol match it fetches
   * nothing, and a completed fetch replaces it. No reuse by default.
   */
  readonly klineCache?: KlineFetchCache;
};

/** A checked and compiled request, ready to simulate. */
export type PreparedBacktestRun = {
  readonly request: BacktestRunRequest;
  /** The compiled program; null for a seeded run. */
  readonly program: BotProgram | null;
  readonly symbol: BotSymbol;
  /** The bot settings the run trades with: leverage 1 in cash mode. */
  readonly bot: BacktestBotConfig;
  readonly config: BotConfig;
};

export type PreparedBacktestRunResult =
  | { readonly ok: true; readonly run: PreparedBacktestRun }
  | { readonly ok: false; readonly error: BacktestRunError };

const CANCELLED: BacktestRunOutcome = {
  ok: false,
  error: { kind: "cancelled" },
};

function invalid(message: string): PreparedBacktestRunResult {
  return { ok: false, error: { kind: "invalid_request", message } };
}

function positiveDecimal(text: string, label: string): ValueResult<Decimal> {
  const parsed = Decimal.parse(text);
  if (!parsed.ok) {
    return fail(`${label} is not a decimal: ${parsed.message}`);
  }
  return parsed.value.isPositive() ? parsed : fail(`${label} must be positive`);
}

function optionalLimit(
  text: string | null,
  label: string
): ValueResult<Decimal | null> {
  if (text === null) {
    return ok(null);
  }
  const parsed = Decimal.parse(text);
  if (!parsed.ok) {
    return fail(`${label} is not a decimal: ${parsed.message}`);
  }
  return parsed.value.isNegative()
    ? fail(`${label} must not be negative`)
    : parsed;
}

/** The engine view of the request symbol. */
export function botSymbol(symbol: BacktestSymbol): ValueResult<BotSymbol> {
  if (symbol.symbolKey.length === 0) {
    return fail("the symbol key must not be empty");
  }
  const tick = positiveDecimal(symbol.priceTickSize, "price tick size");
  if (!tick.ok) {
    return tick;
  }
  const step = positiveDecimal(symbol.qtyStepSize, "quantity step size");
  if (!step.ok) {
    return step;
  }
  const minOrderQty = optionalLimit(
    symbol.minOrderQty,
    "minimum order quantity"
  );
  if (!minOrderQty.ok) {
    return minOrderQty;
  }
  const minNotional = optionalLimit(symbol.minNotional, "minimum notional");
  if (!minNotional.ok) {
    return minNotional;
  }
  return ok({
    symbolKey: symbol.symbolKey,
    priceTickSize: tick.value,
    qtyStepSize: step.value,
    minOrderQty: minOrderQty.value,
    maxOrderQty: null,
    minNotional: minNotional.value,
  });
}

function compileFailure(
  error: EngineError,
  offset: number | null,
  location: SourceLocation | null
): BacktestRunError {
  switch (error.kind) {
    case "unsupported":
      return error.feature === "modules"
        ? { kind: "unsupported", feature: "modules", message: error.message }
        : { kind: "compile", message: error.message, offset, location };
    case "parse":
    case "compile":
    case "runtime":
      return { kind: "compile", message: error.message, offset, location };
    case "raised":
      return {
        kind: "compile",
        message: formatEngineError(error),
        offset,
        location,
      };
    default:
      return assertNever(error);
  }
}

/** The bot settings a run trades with: leverage 1 in cash margin mode. */
export function runBotConfig(bot: BacktestBotConfig): BacktestBotConfig {
  return bot.marginMode === "cash" ? { ...bot, leverage: 1 } : bot;
}

/**
 * Why a forecast request is unusable: a request error (`invalid_request`)
 * or a spec the generator refuses (`forecast`); null when it is usable.
 */
function forecastRequestError(
  request: BacktestRunRequest,
  forecast: BacktestForecastSpec
): BacktestRunError | null {
  const { origin } = forecast;
  if (
    !Number.isSafeInteger(origin.time) ||
    origin.time % FORECAST_STEP_MS !== 0
  ) {
    return {
      kind: "invalid_request",
      message: "the forecast origin time must be a 1m bar open time",
    };
  }
  const spec = forecastSpecError(forecast);
  if (spec !== null) {
    return { kind: "forecast", reason: spec.reason, message: spec.message };
  }
  const { quality, range } = request;
  const boundary = forecastBoundaryTime(forecast, quality);
  if (
    !Number.isSafeInteger(range.start) ||
    range.start % (qualityTimeframe(quality) * 1000) !== 0 ||
    range.start > boundary
  ) {
    return {
      kind: "invalid_request",
      message: `with a forecast the range must start on a ${quality} bar open at or before the end of the history`,
    };
  }
  const end = forecastRangeEnd(forecast, quality);
  if (end === null || range.end !== end || end <= boundary) {
    return {
      kind: "invalid_request",
      message: `with a forecast the range must end at the close of the last ${quality} bar the path completes, after the end of the history`,
    };
  }
  return null;
}

/**
 * Opens the seed's positions in `positions`, then continues its Grid
 * sessions in `grid` at `price` (P0), all at `time` (B): the restored
 * sessions in seed order. Stops at the first refusal (a position side the
 * bot direction excludes, `PositionBook.restore`, `GridRuntime.restore`).
 */
function restoreSeed(
  seed: BacktestSeed,
  direction: BotDirection,
  positions: PositionBook,
  grid: GridRuntime,
  price: number,
  time: number
): ValueResult<GridRestoreOutcome[]> {
  const sides = executionDirections(direction, "both");
  for (const position of seed.positions) {
    if (!sides.includes(position.side)) {
      return fail(
        `the bot direction does not allow a ${position.side} position`
      );
    }
    const restored = positions.restore(position, time);
    if (!restored.ok) {
      return restored;
    }
  }
  const sessions: GridRestoreOutcome[] = [];
  for (const session of seed.grids) {
    const restored = grid.restore(session, price, time);
    if (!restored.ok) {
      return restored;
    }
    sessions.push(restored.value);
  }
  return ok(sessions);
}

/**
 * Why the request's seed is unusable; null when it is usable or the request
 * has none. A run has no program exactly when it has a seed. A seeded run
 * has a forecast, runs on `candle_1m` without a start signal or scenario
 * events and starts at B. Its seed has at least one Grid session; Grid
 * sessions and positions are at most one per side and on sides the bot
 * direction allows; no short Grid in cash margin mode; every Grid amount is
 * a positive decimal, every cursor a non-negative whole number, and every
 * Grid plans at P0 (`GridRuntime.restore`); every position has a positive
 * quantity and entry price and a whole-millisecond open time
 * (`PositionBook.restore`).
 */
export function backtestSeedError(request: BacktestRunRequest): string | null {
  const { seed, program, forecast } = request;
  if (seed === undefined) {
    return program === null
      ? "a run without a strategy program needs a bot seed"
      : null;
  }
  if (program !== null) {
    return "a seeded run has no strategy program";
  }
  if (forecast === null) {
    return "a seeded run needs a forecast";
  }
  if (request.quality !== "candle_1m") {
    return "a seeded run runs on candle_1m";
  }
  if (request.startSignal !== null) {
    return "a seeded run has no start signal";
  }
  if (request.scenario.length > 0) {
    return "a seeded run has no scenario events";
  }
  const start = forecastStartTime(forecast);
  if (request.range.start !== start) {
    return "a seeded run starts at the forecast start";
  }
  if (seed.grids.length === 0) {
    return "the seed has no Grid session";
  }
  const symbol = botSymbol(request.symbol);
  if (!symbol.ok) {
    return symbol.message;
  }
  const account = new SimAccount({
    fees: request.fees,
    leverage: runBotConfig(request.bot).leverage,
  });
  const restored = restoreSeed(
    seed,
    request.bot.direction,
    account.positions,
    new GridRuntime({
      account,
      symbol: symbol.value,
      direction: request.bot.direction,
      marginMode: request.bot.marginMode,
    }),
    forecast.origin.price,
    start
  );
  return restored.ok ? null : restored.message;
}

/**
 * Checks the request and compiles its program. Refuses a leg with WASM
 * modules and a program that starts one (`unsupported/modules`). A seeded
 * run has no program: its seed is checked (`backtestSeedError`) and nothing
 * is compiled.
 */
export function prepareBacktestRun(
  request: BacktestRunRequest
): PreparedBacktestRunResult {
  const quality = qualityError(request.quality);
  if (quality !== null) {
    return invalid(quality);
  }
  const symbol = botSymbol(request.symbol);
  if (!symbol.ok) {
    return invalid(symbol.message);
  }
  const { fees } = request;
  const bot = runBotConfig(request.bot);
  if (!Number.isFinite(bot.margin) || bot.margin <= 0) {
    return invalid("the bot margin must be a positive number");
  }
  // The request leverage: the program's signals carry it, also in cash mode.
  const { leverage } = request.bot;
  if (!Number.isSafeInteger(leverage) || leverage < 1) {
    return invalid("the bot leverage must be a positive whole number");
  }
  if (
    !Number.isFinite(fees.market) ||
    fees.market < 0 ||
    !Number.isFinite(fees.limit) ||
    fees.limit < 0
  ) {
    return invalid("fee rates must be finite and not negative");
  }
  const margin = decimalFromF64(bot.margin, "bot margin");
  if (!margin.ok) {
    return invalid(margin.message);
  }
  const config: BotConfig = {
    direction: bot.direction,
    margin: margin.value,
    leverage: bot.leverage,
    realizedPnl: Decimal.ZERO,
    positionMargins: NO_POSITION_MARGINS,
  };
  const amount = autoMaxAmount(config);
  if (!amount.ok) {
    return invalid(amount.message);
  }
  const { program } = request;
  if (program !== null) {
    const scenario = scenarioError(request.scenario, program.actions);
    if (scenario !== null) {
      return invalid(scenario);
    }
  }
  if (request.startSignal !== null) {
    const start = startSignalError(request.startSignal, request.scenario);
    if (start !== null) {
      return invalid(start);
    }
  }
  if (request.forecast !== null) {
    const forecast = forecastRequestError(request, request.forecast);
    if (forecast !== null) {
      return { ok: false, error: forecast };
    }
  }
  const seed = backtestSeedError(request);
  if (seed !== null) {
    return invalid(seed);
  }
  if (program === null) {
    return {
      ok: true,
      run: { request, program: null, symbol: symbol.value, bot, config },
    };
  }
  if (program.hasModules) {
    return {
      ok: false,
      error: {
        kind: "unsupported",
        feature: "modules",
        message:
          "the strategy leg uses WASM modules, which only the server backtest runs",
      },
    };
  }
  const compiled = compileBotProgram(program.source);
  if (!compiled.ok) {
    return {
      ok: false,
      error: compileFailure(compiled.error, compiled.offset, compiled.location),
    };
  }
  return {
    ok: true,
    run: {
      request,
      program: compiled.program,
      symbol: symbol.value,
      bot,
      config,
    },
  };
}

/** Runs the queued events of the account through the program's handlers. */
class EventDispatcher {
  private readonly runner: BotProgramRunner;
  private readonly bot: SimBot;
  private readonly events: RunEventQueue;
  private barRuns = 0;
  private droppedRuns = 0;

  constructor(runner: BotProgramRunner, bot: SimBot, events: RunEventQueue) {
    this.runner = runner;
    this.bot = bot;
    this.events = events;
  }

  /** Events dropped by the per-bar limit. */
  get dropped(): number {
    return this.droppedRuns;
  }

  /** A new bar starts its event budget. */
  startBar(): void {
    this.barRuns = 0;
  }

  /** Runs every waiting event, including the events their handlers cause. */
  drain(): void {
    for (;;) {
      if (this.bot.stopped) {
        this.events.clear();
        return;
      }
      const next = this.events.shift();
      if (next === undefined) {
        return;
      }
      if (this.barRuns >= MAX_EVENT_RUNS_PER_BAR) {
        this.droppedRuns += 1 + this.events.clear();
        return;
      }
      this.barRuns += 1;
      this.dispatch(next);
    }
  }

  private dispatch(event: QueuedEvent): void {
    const outcome = this.runner.runEvent(event.input);
    this.events.withParent(event, () => {
      this.bot.applyOutcome(outcome, "event");
    });
  }
}

/**
 * Why a scenario event or the start signal is not applied now; null when it
 * runs. No event runs after `bot.stop`. A signal needs an `@on_signal`
 * handler (live does not evaluate the program for a signal without one).
 */
function scenarioSkipReason(
  event: ScenarioEvent,
  bot: SimBot,
  program: BotProgram
): string | null {
  if (bot.stopped) {
    return "the bot stopped before it";
  }
  switch (event.kind) {
    case "action":
      return null;
    case "signal":
      return program.handlers.eventHandler("signal") === null
        ? "the bot program does not define an @on_signal handler"
        : null;
    default:
      return assertNever(event);
  }
}

/** The run of one scenario event at a bar close. */
function runScenarioEvent(
  event: ScenarioEvent,
  runner: BotProgramRunner,
  prepared: PreparedBacktestRun,
  price: number
): BotRunOutcome {
  switch (event.kind) {
    case "action":
      return runner.runAction(event.code, { ...event.values });
    case "signal":
      return runner.runSignal(
        scenarioSignal(
          event,
          prepared.request.symbol.symbolKey,
          price,
          prepared.request.bot
        )
      );
    default:
      return assertNever(event);
  }
}

/**
 * The run state at `time` (H), once the last bar before it has closed: the
 * run totals and the open positions valued at `price`.
 */
function forecastBoundary(
  account: SimAccount,
  time: number,
  price: number
): BacktestForecastBoundary {
  const totals = account.positions.runTotals();
  return {
    time,
    history: { profit: totals.profit, fee: totals.fee, volume: totals.volume },
    open_positions: account.positions.open().map((position) => ({
      side: position.side,
      qty: position.quantity,
      entry_price: position.entryPrice,
      unrealized_pnl: unrealizedPnl(position, price),
    })),
  };
}

/** The program side of a run: its TA state, runner and event dispatch. */
type ProgramRun = {
  readonly program: BotProgram;
  readonly ta: TaState;
  readonly runner: BotProgramRunner;
  readonly dispatcher: EventDispatcher;
};

/** The program side of a run starting at `start`, trading on `bot`. */
function programRun(
  program: BotProgram,
  candles: KlineSet,
  start: number,
  bot: SimBot,
  events: RunEventQueue
): ProgramRun {
  const ta = new TaState(program.requirements, candles.candles, start);
  const runner = new BotProgramRunner(program, {
    host: bot,
    ta,
    now: () => bot.time,
  });
  return {
    program,
    ta,
    runner,
    dispatcher: new EventDispatcher(runner, bot, events),
  };
}

/**
 * Simulates a prepared run over fetched candles (step 1–4 of the module
 * rules; a seeded run starts from its seed instead of `main()`). `candles`
 * holds every timeframe of `plan`.
 */
export async function simulateBacktestRun(
  prepared: PreparedBacktestRun,
  plan: KlinePlan,
  candles: KlineSet,
  options: BacktestRunOptions
): Promise<BacktestRunOutcome> {
  const { request, program, symbol } = prepared;
  const { range, forecast } = request;
  const barClock = new BarClock();
  // A marker repeats within one cycle of the slowest handler.
  const log = new ResultLog({
    repeatWindow:
      Math.max(
        plan.baseTimeframe,
        ...(program?.handlers.indicatorTimeframes() ?? [])
      ) * 1000,
    barClock,
  });
  for (const gap of candles.gaps) {
    log.diagnostic(gapDiagnostic(gap));
  }
  for (const note of program?.notes ?? []) {
    log.diagnostic({ time: null, kind: "not_modelled", message: note.message });
  }
  const account = new SimAccount({
    fees: request.fees,
    leverage: prepared.bot.leverage,
    barClock,
  });
  const timeline = new ScenarioTimeline(request.scenario);
  const bars = scheduleBars(
    candles.candles.get(plan.baseTimeframe) ?? [],
    range,
    plan.baseTimeframe
  );
  const first = bars[0];
  const last = bars[bars.length - 1];
  if (first === undefined || last === undefined) {
    log.diagnostic({
      time: range.start,
      kind: "data_gap",
      message: "the range has no candles to simulate",
    });
    if (request.startSignal !== null) {
      log.diagnostic(
        skippedScenarioDiagnostic(
          startSignalEvent(request.startSignal, range.start),
          "the range has no candles"
        )
      );
    }
    for (const event of timeline.remaining()) {
      log.diagnostic(
        skippedScenarioDiagnostic(event, "the range has no candles")
      );
    }
    return {
      ok: true,
      result: buildResult(prepared, account, log, bars, null),
    };
  }

  const events = new RunEventQueue(
    program === null ? null : program.handlers,
    symbol.symbolKey
  );
  const grid = new GridRuntime({
    account,
    symbol,
    direction: prepared.bot.direction,
    marginMode: prepared.bot.marginMode,
  });
  const bot = new SimBot({
    symbol,
    account,
    grid,
    events,
    log,
    config: prepared.config,
    time: first.candle.timestamp,
    price: first.candle.open,
  });
  const run =
    program === null
      ? null
      : programRun(program, candles, first.candle.timestamp, bot, events);
  const progress = new ProgressReporter("simulate", (phase, percent) => {
    options.onUpdate?.({ type: "progress", phase, percent });
  });
  const pauses = new CooperativeClock(
    options.yieldIntervalMs ?? DEFAULT_YIELD_INTERVAL_MS,
    options.yieldControl ?? nextTurn,
    options.clock ?? Date.now
  );

  // H, while the history part is still running; then the state at H.
  let boundaryTime =
    forecast === null ? null : forecastBoundaryTime(forecast, request.quality);
  let boundary: BacktestForecastBoundary | null = null;
  // The close of the last simulated bar; null before the first bar.
  let lastClose: number | null = null;
  const recordBoundary = (barTime: number): void => {
    if (forecast !== null && boundaryTime !== null && barTime >= boundaryTime) {
      // P0 when H is B; otherwise the close of the last real bar, and when
      // the range starts at H no position is open yet.
      const price =
        boundaryTime === forecastStartTime(forecast)
          ? forecast.origin.price
          : (lastClose ?? first.candle.open);
      boundary = forecastBoundary(account, boundaryTime, price);
      boundaryTime = null;
    }
  };

  progress.update(0, bars.length);
  if (run === null) {
    // A seeded run: the bot's state at B, then the boundary at P0.
    const { seed } = request;
    if (seed === undefined || forecast === null) {
      return {
        ok: false,
        error: {
          kind: "invalid_request",
          message: "a run without a strategy program needs a bot seed",
        },
      };
    }
    barClock.enter(first.candle.timestamp);
    const restored = restoreSeed(
      seed,
      prepared.bot.direction,
      account.positions,
      grid,
      forecast.origin.price,
      range.start
    );
    if (!restored.ok) {
      return {
        ok: false,
        error: { kind: "invalid_request", message: restored.message },
      };
    }
    for (const session of restored.value) {
      if (session.notModelled !== null) {
        log.diagnostic({
          time: range.start,
          kind: "not_modelled",
          message: session.notModelled,
        });
      }
    }
    recordBoundary(first.candle.timestamp);
  } else {
    const { runner, dispatcher } = run;
    recordBoundary(first.candle.timestamp);
    barClock.enter(first.candle.timestamp);
    bot.applyOutcome(runner.runMain(), "startup");
    // The events of main()'s fills wait behind the start signal (live queues
    // them behind it in the actor channel); without one they run now.
    if (request.startSignal !== null) {
      const event = startSignalEvent(
        request.startSignal,
        first.candle.timestamp
      );
      bot.at(first.candle.timestamp, first.candle.open);
      const skipped = scenarioSkipReason(event, bot, run.program);
      if (skipped !== null) {
        log.diagnostic(skippedScenarioDiagnostic(event, skipped));
      } else {
        log.marker({
          kind: "scenario",
          time: first.candle.timestamp,
          price: first.candle.open,
          event,
        });
        bot.applyOutcome(
          runner.runSignal(
            scenarioSignal(
              event,
              symbol.symbolKey,
              first.candle.open,
              request.bot
            )
          ),
          "signal"
        );
      }
    }
    dispatcher.drain();
  }

  // A scenario event at the bar close `time` with the close `price`; a skip
  // is reported at `skipTime` (the event's own time, or a repeat's close).
  const applyScenarioEvent = (
    active: ProgramRun,
    event: ScenarioEvent,
    time: number,
    price: number,
    skipTime: number
  ): void => {
    const skipped = scenarioSkipReason(event, bot, active.program);
    if (skipped !== null) {
      log.diagnostic(skippedScenarioDiagnostic(event, skipped, skipTime));
      timeline.recordSkip(event);
      return;
    }
    log.marker({ kind: "scenario", time, price, event });
    bot.applyOutcome(
      runScenarioEvent(event, active.runner, prepared, price),
      event.kind === "action" ? "action" : "signal"
    );
    active.dispatcher.drain();
    timeline.recordRun(event, account.positions.closedPositions());
  };

  for (const [index, bar] of bars.entries()) {
    if (options.signal.aborted) {
      return CANCELLED;
    }
    if (pauses.due()) {
      await pauses.pause();
      if (options.signal.aborted) {
        return CANCELLED;
      }
    }
    const { candle, close } = bar;
    recordBoundary(candle.timestamp);
    barClock.enter(candle.timestamp);
    run?.dispatcher.startBar();
    for (const step of account.barSteps(candle)) {
      bot.at(candle.timestamp, step.price);
      switch (step.kind) {
        case "vertex":
          bot.rebalanceGrids();
          break;
        case "execution":
        case "no_position":
          bot.recordFill(step);
          break;
        default:
          assertNever(step);
      }
      run?.dispatcher.drain();
    }

    bot.at(close, candle.close);
    if (run !== null) {
      const updated = run.ta.advance(close);
      // `runIndicator` runs each handler when it is pulled: check the stop
      // before pulling the next one.
      for (const timeframe of updated) {
        if (bot.stopped) {
          break;
        }
        for (const outcome of run.runner.runIndicator(timeframe)) {
          bot.applyOutcome(outcome, "indicator");
          run.dispatcher.drain();
          if (bot.stopped) {
            break;
          }
        }
      }
      for (const event of timeline.due(close)) {
        applyScenarioEvent(run, event, close, candle.close, event.time_ms);
      }
      for (const event of timeline.repeatsDue(
        account.positions.closedPositions()
      )) {
        applyScenarioEvent(run, event, close, candle.close, close);
      }
    }
    bot.protectionCheck();
    run?.dispatcher.drain();
    account.completeBar(close, candle.close);
    lastClose = candle.close;
    progress.update(index + 1, bars.length);
  }

  account.finish(last.close, last.candle.close);
  for (const event of timeline.remaining()) {
    log.diagnostic(
      skippedScenarioDiagnostic(
        event,
        "no bar of the range closes at or after its time"
      )
    );
  }
  if (events.dropped > 0) {
    log.notice({
      time: null,
      kind: "handler_error",
      message: `${events.dropped} events were not dispatched: a chain of handler-caused events went deeper than ${MAX_EVENT_DEPTH} levels`,
    });
  }
  const dropped = run?.dispatcher.dropped ?? 0;
  if (dropped > 0) {
    log.notice({
      time: null,
      kind: "handler_error",
      message: `${dropped} events were not dispatched: a bar exceeded ${MAX_EVENT_RUNS_PER_BAR} event handler runs`,
    });
  }
  return {
    ok: true,
    result: buildResult(prepared, account, log, bars, boundary),
  };
}

function buildResult(
  prepared: PreparedBacktestRun,
  account: SimAccount,
  log: ResultLog,
  bars: readonly ScheduledBar[],
  boundary: BacktestForecastBoundary | null
): BacktestResult {
  const { request } = prepared;
  const simulated = account.result();
  const { markers, diagnostics } = log.entries();
  return {
    symbol_key: request.symbol.symbolKey,
    quality: request.quality,
    start: request.range.start,
    end: request.range.end,
    indicators:
      prepared.program === null
        ? []
        : resultIndicators(prepared.program.dependencies),
    orders: simulated.orders,
    positions: simulated.positions,
    pnl: simulated.pnl,
    markers,
    summary: runSummary(
      prepared.bot.margin,
      prepared.bot.leverage,
      simulated.totals
    ),
    diagnostics,
    candles: candleColumns(bars),
    equity: simulated.equity,
    open_positions: simulated.openPositions,
    forecast_boundary: boundary,
  };
}

/**
 * The candles of a plan: the worker's last fetch when it matches, otherwise
 * a download (progress phase `fetch`; `rate_limited` before each wait after
 * a 429, with the fetch percent).
 */
async function planCandles(
  request: BacktestRunRequest,
  plan: KlinePlan,
  options: BacktestRunOptions
): Promise<
  { ok: true; candles: KlineSet } | { ok: false; error: BacktestRunError }
> {
  const progress = new ProgressReporter("fetch", (phase, percent) => {
    options.onUpdate?.({ type: "progress", phase, percent });
  });
  progress.update(0, 1);
  const key = klineFetchKey(
    request.marketDataBaseUrl,
    request.symbol.symbolKey,
    plan
  );
  const cached = options.klineCache?.get(key) ?? null;
  if (cached !== null) {
    progress.update(1, 1);
    return { ok: true, candles: cached };
  }
  const fetched = await fetchPlannedKlines(
    plan,
    {
      baseUrl: request.marketDataBaseUrl,
      symbolKey: request.symbol.symbolKey,
      signal: options.signal,
      fetch: options.fetch,
      wait: options.wait,
      onRateLimited: () => {
        options.onUpdate?.({
          type: "progress",
          phase: "rate_limited",
          percent: progress.percent,
        });
        progress.repeat();
      },
    },
    (done, total) => progress.update(done, total)
  );
  if (!fetched.ok) {
    return { ok: false, error: klineFetchRunError(fetched.error) };
  }
  options.klineCache?.set(key, fetched.value);
  return { ok: true, candles: fetched.value };
}

/**
 * B of the fetch plan (`planKlineFetches`): the open of the first forecast
 * bar of a run with a path; the range end of a trade-page simulation on 1m
 * candles without one (a run with a start signal), so that a path drawn
 * later plans the same fetch (same S and B) and the worker's last fetch
 * serves it; null for other runs, which fetch only their own ranges (on
 * longer candles a run with a path also fetches its 1m bars, so the plans
 * differ anyway).
 */
function fetchBoundary(request: BacktestRunRequest): number | null {
  if (request.forecast !== null) {
    return forecastStartTime(request.forecast);
  }
  return request.startSignal === null ||
    qualityTimeframe(request.quality) !== FORECAST_TIMEFRAME
    ? null
    : request.range.end;
}

/**
 * A whole run: checks and compiles the request, reports the requirements,
 * downloads the candles (progress phase `fetch`, see `planCandles`), adds
 * the forecast bars and simulates them (progress phase `simulate`).
 */
export async function runBacktest(
  request: BacktestRunRequest,
  options: BacktestRunOptions
): Promise<BacktestRunOutcome> {
  const prepared = prepareBacktestRun(request);
  if (!prepared.ok) {
    return prepared;
  }
  const { program } = prepared.run;
  const { forecast } = request;
  // A seeded run has no program, so it needs no indicator candles.
  const requirements = program === null ? [] : program.requirements;
  options.onUpdate?.({ type: "compiled", requirements });
  const planned = planKlineFetches(
    request.quality,
    request.range,
    requirements,
    fetchBoundary(request)
  );
  if (!planned.ok) {
    return planned;
  }
  if (options.signal.aborted) {
    return CANCELLED;
  }
  const fetched = await planCandles(request, planned.plan, options);
  if (!fetched.ok) {
    return fetched;
  }
  if (options.signal.aborted) {
    return CANCELLED;
  }
  let candles = fetched.candles;
  if (forecast !== null) {
    const continued = forecastCandles(
      planned.plan,
      candles,
      forecast,
      request.range.end
    );
    if (!continued.ok) {
      return continued;
    }
    candles = continued.candles;
  }
  return simulateBacktestRun(prepared.run, planned.plan, candles, options);
}
