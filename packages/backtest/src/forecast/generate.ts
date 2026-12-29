/**
 * Synthetic 1m bars that follow a drawn forecast path (Simulation on the
 * trade page). Pure; a run's worker runs it, and the trade page runs it for
 * the bars it shows before a run.
 *
 * Input: the closed 1m history ending with the bar at T0 (`origin.time`),
 * P0 (`origin.price`), the anchors (the bar opening at `time` closes at
 * `price`), the volatility scale 0, 2, 4, 8 or 16, the swings (a whole
 * number from 0) and the swing size 5, 10, 25, 50 or 75 (percent). A path
 * may have any number of anchors and reach any time after T0.
 *
 * Model:
 * - Knot 0 is (0, P0); knot i is bar `k_i = (time_i − T0) / 60 000` with
 *   price `p_i`. Segment i runs from knot i−1 to knot i over
 *   `n = k_i − k_{i−1}` bars; bar k of it is step `j = k − k_{i−1}`.
 * - Waves (`forecastWavePivots`): with `S` swings the segment holds S groups
 *   of 5 waves. Each group takes `1/S` of the segment and moves
 *   `M = (p_i − p_{i−1}) / S`. Waves 1, 3 and 5 go the way of the line,
 *   `a = M / (3 − 2s)` each (`s` = swing size / 100), and waves 2 and 4 go
 *   back by `s·a`, the share `s` of the wave right before them, so the group
 *   ends on the line (`3a − 2s·a = M`): a staircase in the line's direction,
 *   up or down. Every wave end lies between its group's start and end
 *   price, so it stays positive. Wave w of the `5S` (w = 1…5S) ends at step
 *   `round(w·n / 5S)`; when several end at one step the last one counts,
 *   and one at step 0 is dropped. With S = 0 the only wave end is the point
 *   itself: the straight line.
 * - The wave price `d_k` of bar k is linear between the wave ends around its
 *   step, and the wave end's own price at its step.
 * - Volatility: `atr` is `AverageTrueRange(14)` (Wilder, the chart's ATR)
 *   over the last 100 history bars; `σ = scale × atr / P0 / 1.6`. A body
 *   averages about 0.8σ and each wick about 0.4σ, so the noise range is
 *   about scale × ATR, plus the waves.
 * - Noise is a Brownian bridge per segment: `W` is the running sum of the
 *   normals `z_k` of the segment, `B_k = W_j − (j/n)·W_n`, and
 *   `close_k = d_k · pos(σ·B_k)` with `pos(x) = x ≥ 0 ? 1 + x : 1 / (1 − x)`
 *   (always positive): the noise scales the wave price, so every close stays
 *   positive. The last bar of a segment closes at `p_i`, so every anchor is
 *   hit exactly.
 * - Bar: `open_k = close_{k−1}` (the first open is P0);
 *   `high = max(o, c) · pos(0.5σ·|z_h|)`, `low = min(o, c) / pos(0.5σ·|z_l|)`;
 *   the volume is the median of the last 100 history bars, split half buy,
 *   half sell; `timestamp = T0 + k·60 000`.
 * - Random numbers: one mulberry32 stream per bar, seeded
 *   `(FORECAST_SEED + Math.imul(k, 0x9E3779B9)) >>> 0`, drawing `z_k`, `z_h`,
 *   `z_l` (Irwin–Hall normals). The seed is fixed, so the same path and
 *   fields give the same bars. Moving an anchor changes only its two
 *   segments. The arithmetic is `+ − × ÷`, `%` on whole numbers,
 *   `Math.imul`, `Math.abs` and comparisons, so the output is bit-identical
 *   on every JavaScript engine.
 *
 * Guarantees: `0 < low ≤ min(o, c) ≤ max(o, c) ≤ high`; anchor bars close
 * at the anchor prices; times on the 1m grid; scale 0 puts every close on
 * the wave price (on the line itself with swings 0), with no wicks.
 */
import { AverageTrueRange } from "@ltx-lab/ta";
import { irwinHallNormal, mulberry32 } from "./prng";
import type { Candle } from "@ltx-lab/ta";
import type { BacktestForecastSpec, ForecastErrorReason } from "../protocol";

/** Forecast bars are 1m bars (ms). */
export const FORECAST_STEP_MS = 60_000;

/** The timeframe of the forecast bars (seconds). */
export const FORECAST_TIMEFRAME = FORECAST_STEP_MS / 1000;

/** Fewest closed history bars the generator needs. */
export const MIN_FORECAST_HISTORY_BARS = 15;

/** History bars the ATR and the volume are measured on. */
export const FORECAST_HISTORY_BARS = 100;

/** Period of the ATR. */
export const FORECAST_ATR_PERIOD = 14;

/** The volatility scales of a forecast (ATRs of the 1m history). */
export const FORECAST_VOLATILITY_SCALES: readonly ForecastVolatilityScale[] = [
  0, 2, 4, 8, 16,
];

/**
 * The swing sizes of a forecast: how far waves 2 and 4 go back, in percent
 * of the wave right before them.
 */
export const FORECAST_SWING_SIZES: readonly ForecastSwingSize[] = [
  5, 10, 25, 50, 75,
];

/** The swing size of a value that is not one of `FORECAST_SWING_SIZES`. */
export const DEFAULT_FORECAST_SWING_SIZE: ForecastSwingSize = 25;

/** Waves of one swing group. */
const GROUP_WAVES = 5;
/** The seed of every forecast's random numbers. */
const FORECAST_SEED = 1;
const BAR_SEED_STEP = 0x9e3779b9;
/** σ = scale × ATR / P0 / 1.6: body ≈ 0.8σ plus two wicks ≈ 0.4σ. */
const RANGE_PER_SIGMA = 1.6;

type ForecastVolatilityScale = BacktestForecastSpec["volatilityScale"];
type ForecastSwingSize = BacktestForecastSpec["swingSize"];

/** Why the forecast bars cannot be generated. */
export type ForecastError = {
  readonly reason: ForecastErrorReason;
  readonly message: string;
};

/** The spec plus the closed 1m history that ends with the bar at T0. */
export type ForecastInput = BacktestForecastSpec & {
  readonly history: readonly Candle[];
};

export type ForecastGeneration =
  | {
      readonly ok: true;
      readonly candles: Candle[];
      /** The ATR the volatility was scaled from. */
      readonly atr: number;
    }
  | { readonly ok: false; readonly error: ForecastError };

function forecastError(
  reason: ForecastErrorReason,
  message: string
): ForecastError {
  return { reason, message };
}

function positivePrice(price: number): boolean {
  return Number.isFinite(price) && price > 0;
}

/**
 * The error of the spec alone (settings, anchors); null when the spec is
 * usable. The history is checked by `generateForecast`.
 */
export function forecastSpecError(
  spec: BacktestForecastSpec
): ForecastError | null {
  const { origin, anchors, volatilityScale, swings, swingSize } = spec;
  if (!FORECAST_VOLATILITY_SCALES.includes(volatilityScale)) {
    return forecastError(
      "invalid_settings",
      "the forecast volatility scale must be 0, 2, 4, 8 or 16"
    );
  }
  if (!Number.isInteger(swings) || swings < 0) {
    return forecastError(
      "invalid_settings",
      "the forecast swings must be a whole number from 0"
    );
  }
  if (!FORECAST_SWING_SIZES.includes(swingSize)) {
    return forecastError(
      "invalid_settings",
      "the forecast swing size must be 5, 10, 25, 50 or 75 percent"
    );
  }
  if (!positivePrice(origin.price)) {
    return forecastError(
      "invalid_anchors",
      "the forecast path must start at a positive price"
    );
  }
  if (anchors.length === 0) {
    return forecastError("invalid_anchors", "the forecast path has no points");
  }
  let previous = origin.time;
  for (const [index, anchor] of anchors.entries()) {
    const label = `forecast point ${index + 1}`;
    if (
      !Number.isSafeInteger(anchor.time) ||
      anchor.time % FORECAST_STEP_MS !== 0
    ) {
      return forecastError("invalid_anchors", `${label} is not on the 1m grid`);
    }
    if (anchor.time <= origin.time) {
      return forecastError("invalid_anchors", `${label} is not after T0`);
    }
    if (anchor.time <= previous) {
      return forecastError(
        "invalid_anchors",
        `${label} is not after the previous point`
      );
    }
    if (!positivePrice(anchor.price)) {
      return forecastError(
        "invalid_anchors",
        `${label} needs a positive finite price`
      );
    }
    previous = anchor.time;
  }
  return null;
}

/** `x ≥ 0 ? 1 + x : 1 / (1 − x)`: a positive factor for any `x`. */
function positiveFactor(value: number): number {
  return value >= 0 ? 1 + value : 1 / (1 - value);
}

/** Median of the volumes of `candles` (not empty). */
function medianVolume(candles: readonly Candle[]): number {
  const volumes = candles
    .map((candle) => candle.volume)
    .sort((left, right) => left - right);
  const middle = Math.floor(volumes.length / 2);
  const upper = volumes[middle] ?? 0;
  if (volumes.length % 2 === 1) {
    return upper;
  }
  const lower = volumes[middle - 1] ?? upper;
  return (lower + upper) / 2;
}

/** ATR(14) after the bars of `candles`. */
function averageTrueRange(candles: readonly Candle[]): number {
  const atr = new AverageTrueRange(FORECAST_ATR_PERIOD);
  let value = 0;
  for (const candle of candles) {
    value = atr.next(candle);
  }
  return value;
}

/**
 * The volatility scale nearest to `value`, the larger of two equally near
 * ones: a scale stays, and an earlier one (1×) becomes a current one.
 */
export function forecastVolatilityChoice(
  value: number
): ForecastVolatilityScale {
  return FORECAST_VOLATILITY_SCALES.reduce<ForecastVolatilityScale>(
    (nearest, scale) =>
      Math.abs(scale - value) <= Math.abs(nearest - value) ? scale : nearest,
    0
  );
}

/**
 * `value` when it is a swing size; any other value (an earlier size in ATRs:
 * 1, 2 or 3) is `DEFAULT_FORECAST_SWING_SIZE`.
 */
export function forecastSwingSizeChoice(value: number): ForecastSwingSize {
  return (
    FORECAST_SWING_SIZES.find((size) => size === value) ??
    DEFAULT_FORECAST_SWING_SIZE
  );
}

/** Where a wave ends: its step in the segment (1…n) and its price. */
export type ForecastWavePivot = {
  readonly step: number;
  readonly price: number;
};

/**
 * Where wave `wave` (0…3: waves 1 to 4) of a group ends, as a share of the
 * group's move, when waves 2 and 4 go back by `share` of the wave right
 * before them: waves 1, 3 and 5 go `1 / (3 − 2·share)` of the move each.
 */
function waveShare(wave: number, share: number): number {
  const impulses = 3 - 2 * share;
  switch (wave) {
    case 0:
      return 1 / impulses;
    case 1:
      return (1 - share) / impulses;
    case 2:
      return (2 - share) / impulses;
    default:
      return (2 - 2 * share) / impulses;
  }
}

/**
 * The wave ends of a segment of `count` bars from the price `from` to `to`
 * with `swings` groups of 5 waves of swing size `swingSize` (see the module
 * rules), in step order. The last one is (`count`, `to`); swings 0 give only
 * that one. The bars of the segment follow the straight lines between them.
 * The work is the smaller of the wave count and the bar count: with more
 * waves than bars every step before the last ends a wave, and only the last
 * wave of each step is read.
 */
export function forecastWavePivots(
  from: number,
  to: number,
  count: number,
  swings: number,
  swingSize: ForecastSwingSize
): ForecastWavePivot[] {
  const waves = GROUP_WAVES * swings;
  const priceOf = (wave: number): number => {
    const within = (wave - 1) % GROUP_WAVES;
    const group = (wave - 1 - within) / GROUP_WAVES;
    return within === GROUP_WAVES - 1
      ? from + ((to - from) * (group + 1)) / swings
      : from +
          ((to - from) * group) / swings +
          ((to - from) / swings) * waveShare(within, swingSize / 100);
  };
  const pivots: ForecastWavePivot[] = [];
  if (waves > count) {
    for (let step = 1; step < count; step += 1) {
      // The last wave w with round(w · count / waves) = step:
      // floor(((2·step + 1) · waves − 1) / (2·count)), in whole numbers.
      const top = (2 * step + 1) * waves - 1;
      const wave = (top - (top % (2 * count))) / (2 * count);
      pivots.push({ step, price: priceOf(wave) });
    }
    pivots.push({ step: count, price: to });
    return pivots;
  }
  for (let wave = 1; wave < waves; wave += 1) {
    // round(wave · count / waves), in whole numbers.
    const twice = 2 * wave * count + waves;
    const step = (twice - (twice % (2 * waves))) / (2 * waves);
    if (step === 0) {
      continue;
    }
    const price = priceOf(wave);
    const last = pivots[pivots.length - 1];
    if (last !== undefined && last.step === step) {
      pivots[pivots.length - 1] = { step, price };
    } else {
      pivots.push({ step, price });
    }
  }
  const last = pivots[pivots.length - 1];
  if (last !== undefined && last.step === count) {
    pivots.pop();
  }
  pivots.push({ step: count, price: to });
  return pivots;
}

/** The three normals of bar `k`, from its own stream. */
type BarNoise = {
  readonly close: number;
  readonly high: number;
  readonly low: number;
};

function barNoise(bar: number): BarNoise {
  const next = mulberry32(
    (FORECAST_SEED + Math.imul(bar, BAR_SEED_STEP)) >>> 0
  );
  const close = irwinHallNormal(next);
  const high = irwinHallNormal(next);
  const low = irwinHallNormal(next);
  return { close, high, low };
}

/** The forecast bars of the path (see the module rules). */
export function generateForecast(input: ForecastInput): ForecastGeneration {
  const specError = forecastSpecError(input);
  if (specError !== null) {
    return { ok: false, error: specError };
  }
  const { history, origin, anchors, volatilityScale, swings, swingSize } =
    input;
  if (history.length < MIN_FORECAST_HISTORY_BARS) {
    return {
      ok: false,
      error: forecastError(
        "too_few_history_bars",
        `the forecast needs at least ${MIN_FORECAST_HISTORY_BARS} closed 1m bars before it; ${history.length} are available`
      ),
    };
  }
  const last = history[history.length - 1];
  if (last === undefined || last.timestamp !== origin.time) {
    return {
      ok: false,
      error: forecastError(
        "origin_missing",
        `the history does not end with the 1m bar at T0 (${new Date(origin.time).toISOString()})`
      ),
    };
  }

  const recent = history.slice(-FORECAST_HISTORY_BARS);
  const atr = averageTrueRange(recent);
  const volume = medianVolume(recent);
  const sigma = (volatilityScale * atr) / origin.price / RANGE_PER_SIGMA;
  const candles: Candle[] = [];
  let previousClose = origin.price;
  let fromBar = 0;
  let fromPrice = origin.price;
  for (const anchor of anchors) {
    const toBar = (anchor.time - origin.time) / FORECAST_STEP_MS;
    const count = toBar - fromBar;
    const noise: BarNoise[] = [];
    let total = 0;
    for (let step = 1; step <= count; step += 1) {
      const drawn = barNoise(fromBar + step);
      noise.push(drawn);
      total += drawn.close;
    }
    const pivots = forecastWavePivots(
      fromPrice,
      anchor.price,
      count,
      swings,
      swingSize
    );
    let previous: ForecastWavePivot = { step: 0, price: fromPrice };
    let pivotIndex = 0;
    let walk = 0;
    for (const [index, drawn] of noise.entries()) {
      const step = index + 1;
      walk += drawn.close;
      let next = pivots[pivotIndex];
      while (next !== undefined && next.step < step) {
        previous = next;
        pivotIndex += 1;
        next = pivots[pivotIndex];
      }
      const wave =
        next === undefined || next.step === step
          ? (next?.price ?? anchor.price)
          : previous.price +
            ((next.price - previous.price) * (step - previous.step)) /
              (next.step - previous.step);
      const bridge = walk - (step / count) * total;
      const close =
        step === count ? anchor.price : wave * positiveFactor(sigma * bridge);
      const open = previousClose;
      candles.push({
        timestamp: origin.time + (fromBar + step) * FORECAST_STEP_MS,
        open,
        high:
          Math.max(open, close) *
          positiveFactor(0.5 * sigma * Math.abs(drawn.high)),
        low:
          Math.min(open, close) /
          positiveFactor(0.5 * sigma * Math.abs(drawn.low)),
        close,
        volume,
        qty_buy: volume / 2,
        qty_sell: volume / 2,
      });
      previousClose = close;
    }
    fromBar = toBar;
    fromPrice = anchor.price;
  }
  return { ok: true, candles, atr };
}
