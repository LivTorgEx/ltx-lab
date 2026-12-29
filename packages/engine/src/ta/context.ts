/**
 * TA state of a bot run: closed-bar windows per timeframe and the indicator
 * context built over each window (Rust `indicators::ta::QuantflowTaContext`
 * plus the bot worker's kline cache windows).
 *
 * - A program needs `bars` closed bars per timeframe: the largest
 *   `offset + max(period, whole-number literal parameters)` of its TA calls,
 *   and at least 1 for every `@on_indicator(timeframe)` handler.
 * - A bar of timeframe `tf` (seconds) is closed at time `c` (milliseconds)
 *   when `bar.timestamp + tf * 1000 <= c`. Closes are detected from the bars
 *   themselves, not from clock alignment, so bars that are not aligned to the
 *   epoch (weekly bars) and gaps in the data work.
 * - On every update of a timeframe a new `TaContext` is built over the last
 *   `bars` closed bars, and every indicator is recomputed from the first bar
 *   of that window (EMA-type values are seeded at the window start, as live).
 * - Reading a warm-up row (`null` row) is the error "insufficient candle
 *   history"; a `null` value inside a row (the inactive SAR side) is a legal
 *   value.
 */
import {
  createIndicatorConfig,
  getIndicatorDefinition,
  indicatorConfigKey,
  normalizeIndicatorName,
  validateIndicatorOutput,
} from "./catalog";
import { calculateSeries } from "./series";
import { engineOk, runtimeFailure } from "../runtime/errors";
import {
  NULL_VALUE,
  booleanValue,
  finiteNumber,
  stringValue,
} from "../value/value";
import type { Candle } from "@ltx-lab/ta";
import type { IndicatorConfig, IndicatorValue } from "./catalog";
import type { IndicatorSeries } from "./series";
import type { EngineResult } from "../runtime/errors";
import type { Value } from "../value/value";

/** One `ta.*` read a program makes, as found by the static analysis. */
export type TaDependency = {
  /** Indicator name as written after `ta.` (`ema`, `Bollinger_Bands`). */
  readonly indicator: string;
  /** Output name as written (`value`, `next_sar`). */
  readonly output: string;
  /** Timeframe in seconds whose closed bars the call reads. */
  readonly timeframe: number;
  /**
   * Literal parameters in call order, the period first. Empty for
   * `ta.candle()` and `ta.ntps()`.
   */
  readonly parameters: readonly number[];
  /** History offset `[k]`; 0 when the call has none. */
  readonly offset: number;
};

/** Closed bars a run keeps for one timeframe (seconds). */
export type TaRequirement = {
  readonly timeframe: number;
  readonly bars: number;
};

/** Candles of one timeframe, by timeframe in seconds. */
export type TaCandleSource = {
  get(timeframe: number): readonly Candle[] | undefined;
};

const MILLISECONDS_PER_SECOND = 1000;

const OUTSIDE_HISTORY = "TA candle offset is outside the available history";

/**
 * Closed bars one dependency needs: its offset plus the largest of the period
 * and the whole-number literal parameters, at least 1 (Rust
 * `required_kline_history`).
 */
export function requiredBars(dependency: TaDependency): number {
  let lookback = 1;
  for (const parameter of dependency.parameters) {
    if (Number.isInteger(parameter) && parameter > lookback) {
      lookback = parameter;
    }
  }
  return Math.max(dependency.offset + lookback, 1);
}

/**
 * Closed bars to keep per timeframe, in ascending timeframe order (Rust
 * `indicator_kline_requirements`): every `@on_indicator` timeframe needs at
 * least one bar, every dependency `requiredBars`; one timeframe keeps the
 * largest of them.
 */
export function taRequirements(
  dependencies: readonly TaDependency[],
  indicatorTimeframes: readonly number[]
): TaRequirement[] {
  const bars = new Map<number, number>();
  const require = (timeframe: number, count: number): void => {
    bars.set(timeframe, Math.max(bars.get(timeframe) ?? 0, count));
  };
  for (const timeframe of indicatorTimeframes) {
    require(timeframe, 1);
  }
  for (const dependency of dependencies) {
    require(dependency.timeframe, requiredBars(dependency));
  }
  return [...bars]
    .sort(([left], [right]) => left - right)
    .map(([timeframe, count]) => ({ timeframe, bars: count }));
}

/** An indicator row value as a program value. */
function programValue(value: IndicatorValue): Value {
  if (value === null) {
    return NULL_VALUE;
  }
  if (typeof value === "number") {
    return finiteNumber(value) ?? NULL_VALUE;
  }
  if (typeof value === "boolean") {
    return booleanValue(value);
  }
  return stringValue(value);
}

/** Indicator parameters must be `number` values (Rust `builtin_config`). */
function numericParameters(
  parameters: readonly Value[]
): EngineResult<number[]> {
  const numbers: number[] = [];
  for (const parameter of parameters) {
    if (parameter.type !== "number") {
      return runtimeFailure("indicator parameters must be finite numbers");
    }
    numbers.push(parameter.value);
  }
  return engineOk(numbers);
}

/**
 * Indicator reads over one closed-bar window of one timeframe. The last
 * candle is offset 0. Each indicator configuration is calculated once per
 * context and shared by every output and offset read from it.
 */
export class TaContext {
  /** Timeframe in seconds. */
  readonly timeframe: number;
  /** Closed bars of the window, oldest first. */
  readonly candles: readonly Candle[];
  private readonly series = new Map<string, IndicatorSeries>();

  constructor(timeframe: number, candles: readonly Candle[]) {
    this.timeframe = timeframe;
    this.candles = candles;
  }

  /**
   * `ta.<indicator>(parameters)[offset].<output>` over this window. Names
   * are normalized (`Bollinger_Bands`, `next_sar`). Errors carry the live
   * texts.
   */
  resolve(
    indicator: string,
    offset: number,
    output: string,
    parameters: readonly Value[]
  ): EngineResult<Value> {
    const name = normalizeIndicatorName(indicator);
    if (name === "candle") {
      return parameters.length > 0
        ? runtimeFailure("ta.candle does not accept parameters")
        : this.candleValue(offset, output);
    }
    if (name === "ntps") {
      if (parameters.length > 0) {
        return runtimeFailure("ta.ntps does not accept parameters");
      }
      return offset > 0
        ? runtimeFailure(`ta.ntps history is unavailable for offset ${offset}`)
        : runtimeFailure("NTPS is unavailable in this TA context");
    }

    // The live index of the last candle saturates at 0 for an empty window.
    const last = Math.max(this.candles.length - 1, 0);
    if (offset > last) {
      return runtimeFailure(OUTSIDE_HISTORY);
    }
    const numbers = numericParameters(parameters);
    if (!numbers.ok) {
      return numbers;
    }
    const created = createIndicatorConfig(name, numbers.value);
    if (!created.ok) {
      return runtimeFailure(created.error);
    }
    const selected = validateIndicatorOutput(created.config.name, output);
    if (!selected.ok) {
      return runtimeFailure(selected.error);
    }
    const row = this.seriesOf(created.config)[last - offset];
    if (row === undefined) {
      return runtimeFailure(
        `indicator output is unavailable at candle offset ${offset}`
      );
    }
    if (row === null) {
      return runtimeFailure(
        `insufficient candle history for ${indicator}(${numbers.value.join(", ")}) at offset ${offset}`
      );
    }
    const value = row[selected.output.name];
    return value === undefined
      ? runtimeFailure(
          `indicator \`${indicator}\` does not produce output \`${output}\``
        )
      : engineOk(programValue(value));
  }

  /** The value a static dependency reads in this window. */
  resolveDependency(dependency: TaDependency): EngineResult<Value> {
    return this.resolve(
      dependency.indicator,
      dependency.offset,
      dependency.output,
      dependency.parameters.map(
        (parameter): Value => finiteNumber(parameter) ?? NULL_VALUE
      )
    );
  }

  private seriesOf(config: IndicatorConfig): IndicatorSeries {
    const key = indicatorConfigKey(config);
    const cached = this.series.get(key);
    if (cached !== undefined) {
      return cached;
    }
    const calculated = calculateSeries(this.candles, config);
    this.series.set(key, calculated);
    return calculated;
  }

  /** `ta.candle()[offset].<output>`: raw bar fields, no warm-up. */
  private candleValue(offset: number, output: string): EngineResult<Value> {
    const index = Math.max(this.candles.length - 1, 0) - offset;
    const candle = index < 0 ? undefined : this.candles[index];
    if (candle === undefined) {
      return runtimeFailure(OUTSIDE_HISTORY);
    }
    const selected = validateIndicatorOutput("candle", output);
    if (!selected.ok) {
      return runtimeFailure(`ta.candle does not produce output \`${output}\``);
    }
    const row = getIndicatorDefinition("candle").create([]).next(candle);
    const value = row[selected.output.name];
    return value === undefined
      ? runtimeFailure(`ta.candle does not produce output \`${output}\``)
      : engineOk(programValue(value));
  }
}

/**
 * Candles in strictly ascending time order. Unsorted input is sorted; of
 * bars with the same open time the later one in the input wins, as a newer
 * version of the bar replaces the cached one live.
 */
function orderedCandles(candles: readonly Candle[]): readonly Candle[] {
  let ordered = true;
  for (let index = 1; index < candles.length && ordered; index++) {
    const previous = candles[index - 1];
    const current = candles[index];
    ordered =
      previous !== undefined &&
      current !== undefined &&
      previous.timestamp < current.timestamp;
  }
  if (ordered) {
    return candles;
  }
  const byTime = new Map<number, Candle>();
  for (const candle of candles) {
    byTime.set(candle.timestamp, candle);
  }
  return [...byTime.values()].sort(
    (left, right) => left.timestamp - right.timestamp
  );
}

/**
 * The closed bars of one timeframe. `advance(c)` moves past every bar that
 * has closed by time `c`; `window()` returns the last `bars` closed bars.
 */
export class TimeframeWindow {
  /** Timeframe in seconds. */
  readonly timeframe: number;
  /** Closed bars the window keeps. */
  readonly bars: number;
  private readonly candles: readonly Candle[];
  private readonly durationMs: number;
  private closed = 0;

  constructor(timeframe: number, bars: number, candles: readonly Candle[]) {
    this.timeframe = timeframe;
    this.bars = Math.max(bars, 1);
    this.candles = orderedCandles(candles);
    this.durationMs = timeframe * MILLISECONDS_PER_SECOND;
  }

  /** Number of bars closed so far. */
  get closedCount(): number {
    return this.closed;
  }

  /**
   * Marks every bar with `timestamp + timeframe <= closeTimeMs` as closed.
   * Returns `true` when at least one bar closed since the last call.
   */
  advance(closeTimeMs: number): boolean {
    const before = this.closed;
    let next = this.candles[this.closed];
    while (
      next !== undefined &&
      next.timestamp + this.durationMs <= closeTimeMs
    ) {
      this.closed += 1;
      next = this.candles[this.closed];
    }
    return this.closed > before;
  }

  /** The last `bars` closed bars, oldest first. */
  window(): readonly Candle[] {
    return this.candles.slice(
      Math.max(this.closed - this.bars, 0),
      this.closed
    );
  }
}

/**
 * The TA contexts of a run, one per required timeframe. The constructor
 * builds every context from the bars closed by `startTimeMs` (the warm-up);
 * `advance` rebuilds the contexts whose timeframe had a bar close. Pass a
 * `TaState` to the `ta` resolver: it always reads the current contexts.
 */
export class TaState {
  /** Required timeframes in ascending order. */
  readonly timeframes: readonly number[];
  private readonly windows: readonly TimeframeWindow[];
  private readonly contexts = new Map<number, TaContext>();

  constructor(
    requirements: readonly TaRequirement[],
    candles: TaCandleSource,
    startTimeMs: number
  ) {
    const bars = new Map<number, number>();
    for (const requirement of requirements) {
      bars.set(
        requirement.timeframe,
        Math.max(bars.get(requirement.timeframe) ?? 0, requirement.bars)
      );
    }
    const windows = [...bars]
      .sort(([left], [right]) => left - right)
      .map(
        ([timeframe, count]) =>
          new TimeframeWindow(timeframe, count, candles.get(timeframe) ?? [])
      );
    this.windows = windows;
    this.timeframes = windows.map((window) => window.timeframe);
    for (const window of windows) {
      window.advance(startTimeMs);
      this.contexts.set(
        window.timeframe,
        new TaContext(window.timeframe, window.window())
      );
    }
  }

  /** The current context of `timeframe` (seconds), if it is required. */
  get(timeframe: number): TaContext | undefined {
    return this.contexts.get(timeframe);
  }

  /**
   * Closes every bar that ended by `closeTimeMs` and rebuilds the context of
   * each timeframe that got a new closed bar. All contexts are rebuilt before
   * this returns, so `@on_indicator` handlers of one close see each other's
   * timeframes updated. Returns the updated timeframes in ascending order.
   */
  advance(closeTimeMs: number): number[] {
    const updated: number[] = [];
    for (const window of this.windows) {
      if (window.advance(closeTimeMs)) {
        this.contexts.set(
          window.timeframe,
          new TaContext(window.timeframe, window.window())
        );
        updated.push(window.timeframe);
      }
    }
    return updated;
  }
}
