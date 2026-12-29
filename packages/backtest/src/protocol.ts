/**
 * Messages between the app (main thread) and the backtest worker, and the run
 * request they carry.
 *
 * Everything here is plain data, because it crosses `postMessage` (structured
 * clone): no class instances, no `bigint`, no `Decimal`. Decimal symbol
 * metadata travels as decimal strings, exactly as the symbol API returns it.
 */
import type {
  BotDirection,
  GridSpacing,
  JsonValue,
  PositionSide,
  SourceLocation,
  TaRequirement,
} from "@ltx-lab/engine";
import type { BacktestResult } from "./result";

/**
 * The candles a browser run steps on: `candle_<minutes>m` with a positive
 * whole number of minutes written without leading zeros (`candle_1m`,
 * `candle_5m`, `candle_60m`, `candle_1440m`). The run checks the form
 * (`qualityError`).
 */
export type BacktestQuality = `candle_${number}m`;

const QUALITY_PREFIX = "candle_";
const QUALITY_SUFFIX = "m";

/** The base candle timeframe of a quality, in seconds. */
export function qualityTimeframe(quality: BacktestQuality): number {
  return (
    Number(quality.slice(QUALITY_PREFIX.length, -QUALITY_SUFFIX.length)) * 60
  );
}

/** The quality of `timeframe` (seconds, a positive whole number of minutes). */
export function candleQuality(timeframe: number): BacktestQuality {
  return `${QUALITY_PREFIX}${timeframe / 60}${QUALITY_SUFFIX}`;
}

/**
 * Why `quality` is not a quality a run can step on (see `BacktestQuality`);
 * null when it is one.
 */
export function qualityError(quality: string): string | null {
  const minutes = Number(
    quality.slice(QUALITY_PREFIX.length, -QUALITY_SUFFIX.length)
  );
  return Number.isSafeInteger(minutes) &&
    minutes > 0 &&
    quality === `${QUALITY_PREFIX}${minutes}${QUALITY_SUFFIX}`
    ? null
    : `the quality ${quality} is not candle_<minutes>m with a positive whole number of minutes`;
}

/** The simulated period in milliseconds: `start` inclusive, `end` exclusive. */
export type BacktestRange = {
  readonly start: number;
  readonly end: number;
};

/**
 * Symbol metadata of the run (symbol API `SymbolSchema`). Decimals are
 * strings so they keep their exact value; `null` means the symbol has no such
 * limit.
 */
export type BacktestSymbol = {
  /** The run symbol key; `/api/klines` resolves a linked market-data symbol itself. */
  readonly symbolKey: string;
  readonly priceTickSize: string;
  readonly qtyStepSize: string;
  readonly minOrderQty: string | null;
  readonly minNotional: string | null;
};

/** How the form edits an action parameter (Rust `BotActionParamVariant`). */
export type BacktestActionParamVariant =
  | "Number"
  | "Direction"
  | "OrderType"
  | "PriceRange"
  | "Select";

/** One option of a `Select` parameter. */
export type BacktestActionParamOption = {
  readonly label: string;
  readonly value: number;
};

/** One parameter of a leg action (Rust `BotActionParamDef`, JSON form). */
export type BacktestActionParam = {
  readonly name: string;
  readonly code: string;
  readonly description?: string | null;
  readonly default?: JsonValue;
  readonly variant: BacktestActionParamVariant;
  readonly options?: readonly BacktestActionParamOption[];
};

/**
 * A leg action as the strategy code endpoint returns it (Rust `BotActionDef`):
 * the actions a scenario can fire, with the parameters their values fill.
 */
export type BacktestActionDefinition = {
  readonly code: string;
  readonly name: string;
  readonly description?: string | null;
  readonly params: readonly BacktestActionParam[];
};

/** The QuantFlow program of the selected strategy leg. */
export type BacktestProgram = {
  readonly source: string;
  readonly legKey: string;
  /** The leg actions (signal and `@on_action` codes with their parameters). */
  readonly actions: readonly BacktestActionDefinition[];
  /** The leg pins WASM modules; the browser cannot run those. */
  readonly hasModules: boolean;
};

/** Margin mode of a bot (Rust `MarginMode`). */
export type BacktestMarginMode = "isolated" | "cross" | "cash";

/** Bot settings of the run. */
export type BacktestBotConfig = {
  readonly direction: BotDirection;
  /** Bot margin in quote currency; positive. */
  readonly margin: number;
  /**
   * Bot leverage; a positive whole number. In cash mode the run sizes with 1
   * and the program's signals keep this value (live, server preview).
   */
  readonly leverage: number;
  /**
   * The margin mode of the strategy leg; null counts as non-cash. Cash mode
   * (live `bot_amount_leverage`, grid start): leverage 1, and a short grid
   * is refused.
   */
  readonly marginMode: BacktestMarginMode | null;
};

/** Fee rates as fractions of the notional (0.0005 = 0.05 %). */
export type BacktestFees = {
  readonly market: number;
  readonly limit: number;
};

/** The server backtest fee rates. */
export const DEFAULT_BACKTEST_FEES: BacktestFees = {
  market: 0.0005,
  limit: 0.0002,
};

/** One parameter value of an action or signal, by parameter code. */
export type BacktestActionValue = number | string;

/**
 * Parameter values of an action or signal by parameter code. A `PriceRange`
 * parameter has the keys `<code>_lower` and `<code>_upper`.
 */
export type BacktestActionValues = { [code: string]: BacktestActionValue };

/** A leg action at a point in time: runs `@on_action(code)` with `values`. */
export type ScenarioActionEvent = {
  readonly id: string;
  readonly time_ms: number;
  readonly kind: "action";
  readonly code: string;
  readonly values: BacktestActionValues;
};

/**
 * How a signal event runs again after its first run:
 * - `after_position_close`: at every later bar close that comes after a
 *   position closed since its previous run, after the events due at that
 *   close. This is how the server backtest's `Infinity` trigger restarts
 *   its signal after each position close. Closes that its own run causes
 *   (its actions and the handlers they cause) do not count. Once a run is
 *   skipped (the bot stopped, or the program has no `@on_signal`), the
 *   event does not repeat any more.
 */
export type ScenarioSignalRepeat = "after_position_close";

/**
 * A signal at a point in time: runs `@on_signal(signal)` on the bot's
 * persistent variables. A program without `@on_signal` does not evaluate
 * it (live): the event is not applied, has no marker and gets a
 * `scenario_skipped` diagnostic, as the start signal does. Without
 * `repeat` the event runs once.
 */
export type ScenarioSignalEvent = {
  readonly id: string;
  readonly time_ms: number;
  readonly kind: "signal";
  readonly code: string;
  readonly direction: BotDirection;
  readonly values: BacktestActionValues;
  readonly repeat?: ScenarioSignalRepeat;
};

/**
 * One entry of the scenario timeline. Events apply in time order at the
 * close of the first bar whose close time is at or after `time_ms`; events
 * with the same time keep their list order. An action event runs
 * `@on_action(code)`, a signal event `@on_signal(signal)`; both run on the
 * variables `main()` set at the range start. A signal event with `repeat`
 * runs again later (`ScenarioSignalRepeat`).
 */
export type ScenarioEvent = ScenarioActionEvent | ScenarioSignalEvent;

export type ScenarioEventKind = ScenarioEvent["kind"];

/**
 * The signal that starts the bot (a trade-page Start). After `main()` at the
 * range start, its `@on_signal` runs at the same time, at the open of the
 * first range bar, before bar 1 and before any scenario event.
 */
export type BacktestStartSignal = {
  readonly code: string;
  readonly direction: BotDirection;
  readonly values: BacktestActionValues;
};

/**
 * A drawn forecast path: the run continues after the real history on
 * synthetic 1m bars that follow it (`forecast/generate.ts`); a run on longer
 * candles steps on the bars built from them (`run/forecastCandles.ts`).
 */
export type BacktestForecastSpec = {
  /**
   * T0 and P0: open time and close of the newest closed 1m bar. The fetched
   * history ends with this bar; B = `time` + 60 000 is the open of the first
   * forecast bar.
   */
  readonly origin: { readonly time: number; readonly price: number };
  /** 1m bar open times after `origin.time`; each bar closes at `price`. */
  readonly anchors: readonly {
    readonly time: number;
    readonly price: number;
  }[];
  /** The noise of the bars, in ATRs of the 1m history: 0, 2, 4, 8 or 16. */
  readonly volatilityScale: 0 | 2 | 4 | 8 | 16;
  /**
   * The 5-wave groups between two drawn points: a whole number from 0, with
   * no upper limit; 0 is off (the bars follow the straight line).
   */
  readonly swings: number;
  /**
   * How far waves 2 and 4 of a group go back, in percent of the wave right
   * before them: 5, 10, 25, 50 or 75.
   */
  readonly swingSize: 5 | 10 | 25 | 50 | 75;
};

/** An open position of a running bot, as the seed of a run. */
export type BacktestSeedPosition = {
  readonly side: PositionSide;
  /** Base quantity; positive. */
  readonly qty: number;
  readonly entryPrice: number;
  /** Milliseconds the position opened. */
  readonly openedAt: number;
};

/** A Grid session of a running bot, as the seed of a run. */
export type BacktestSeedGrid = {
  readonly side: PositionSide;
  readonly lower: number;
  readonly upper: number;
  readonly count: number;
  readonly spacing: GridSpacing;
  /** Decimal text: the saved Grid amount as the bot's state holds it. */
  readonly amount: string;
  /** The saved level cursor; a cursor outside the levels uses the level nearest P0. */
  readonly currentIndex: number;
};

/**
 * A running bot's Grid state; a seeded run continues it at B without a
 * strategy program: the positions open at B, the Grid sessions continue
 * from their saved cursor, and nothing else runs.
 */
export type BacktestSeed = {
  readonly grids: readonly BacktestSeedGrid[];
  readonly positions: readonly BacktestSeedPosition[];
};

/** Everything one browser run needs. */
export type BacktestRunRequest = {
  /** Base URL of the market-data API, without a trailing `/api`. */
  readonly marketDataBaseUrl: string;
  readonly quality: BacktestQuality;
  readonly range: BacktestRange;
  readonly symbol: BacktestSymbol;
  /** The strategy program; null only with a `seed` (no program runs). */
  readonly program: BacktestProgram | null;
  readonly bot: BacktestBotConfig;
  readonly fees: BacktestFees;
  readonly scenario: readonly ScenarioEvent[];
  /** The start signal; null starts the bot with `main()` only. */
  readonly startSignal: BacktestStartSignal | null;
  /**
   * The forecast after the real history; null for a run on real bars only.
   * With a forecast `range.start` is a quality bar open at or before H (the
   * open of the quality bar that holds B, `forecastBoundaryTime`), and
   * `range.end` is the close of the last quality bar the path completes
   * (`forecastRangeEnd`), after H. On 1m candles H is B and the end is the
   * last anchor time + 60 000.
   */
  readonly forecast: BacktestForecastSpec | null;
  /**
   * A running bot's state to continue from B (`backtestSeedError` lists the
   * rules): present exactly when `program` is null.
   */
  readonly seed?: BacktestSeed;
};

/** Main thread → worker. */
export type BacktestWorkerRequest =
  | {
      readonly type: "run";
      readonly runId: string;
      readonly request: BacktestRunRequest;
    }
  | { readonly type: "cancel"; readonly runId: string };

/**
 * - `fetch`: candles are loading.
 * - `rate_limited`: the fetch waits after a 429; the percent is the fetch
 *   percent.
 * - `simulate`: the bar loop runs.
 */
export type BacktestProgressPhase = "fetch" | "rate_limited" | "simulate";

/**
 * Why a forecast cannot be generated (`forecast/generate.ts`):
 * - `too_few_history_bars`: fewer than 15 closed 1m bars before B.
 * - `origin_missing`: the history does not end with the bar at T0.
 * - `invalid_anchors`: none, not after T0, off the 1m grid, not increasing,
 *   or a price that is not positive and finite.
 * - `invalid_settings`: the volatility scale is not 0, 2, 4, 8 or 16, the
 *   swings not a whole number from 0, or the swing size not 5, 10, 25, 50
 *   or 75.
 */
export type ForecastErrorReason =
  | "too_few_history_bars"
  | "origin_missing"
  | "invalid_anchors"
  | "invalid_settings";

/**
 * Features a browser run refuses:
 * - `modules`: the strategy leg uses WASM modules.
 * - `timeframe_below_quality`: the program needs candles shorter than the
 *   quality's.
 * - `timeframe_not_quality_multiple`: the program needs candles that are not
 *   a whole number of quality candles, so their bars would close between
 *   two quality bar closes.
 */
export type BacktestUnsupportedFeature =
  | "modules"
  | "timeframe_below_quality"
  | "timeframe_not_quality_multiple";

/** Why a run produced no result. */
export type BacktestRunError =
  /** The request itself is unusable (range, symbol metadata, bot settings). */
  | { readonly kind: "invalid_request"; readonly message: string }
  /** The program does not compile. `offset` is a UTF-8 byte offset. */
  | {
      readonly kind: "compile";
      readonly message: string;
      readonly offset: number | null;
      readonly location: SourceLocation | null;
    }
  | {
      readonly kind: "unsupported";
      readonly feature: BacktestUnsupportedFeature;
      readonly message: string;
    }
  /**
   * Candles could not be loaded. `status` is the HTTP status of the failing
   * response, or `null` when no response arrived (network or CORS failure).
   */
  | {
      readonly kind: "fetch";
      readonly status: number | null;
      readonly message: string;
    }
  /** The forecast bars could not be generated. */
  | {
      readonly kind: "forecast";
      readonly reason: ForecastErrorReason;
      readonly message: string;
    }
  | { readonly kind: "cancelled" }
  /** An unexpected failure inside the worker. */
  | { readonly kind: "internal"; readonly message: string };

export type BacktestRunErrorKind = BacktestRunError["kind"];

/** Worker → main thread. */
export type BacktestWorkerEvent =
  | {
      readonly type: "compiled";
      readonly runId: string;
      readonly requirements: readonly TaRequirement[];
    }
  | {
      readonly type: "progress";
      readonly runId: string;
      readonly phase: BacktestProgressPhase;
      /** 0–100. */
      readonly percent: number;
    }
  | {
      readonly type: "result";
      readonly runId: string;
      readonly result: BacktestResult;
    }
  | {
      readonly type: "failed";
      readonly runId: string;
      readonly error: BacktestRunError;
    };
