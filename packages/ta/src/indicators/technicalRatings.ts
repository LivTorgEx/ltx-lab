import type { Candle } from "../candle";
import { AverageDirectionalIndex } from "./averageDirectionalIndex";
import { HullMovingAverage } from "./hullMovingAverage";
import { IchimokuCloud } from "./ichimokuCloud";
import {
  RollingWindow,
  SeriesChange,
  SeriesEma,
  SeriesRsi,
  SeriesStoch,
  WindowMean,
} from "./rollingWindow";
import { StochasticRsi } from "./stochasticRsi";
import { UltimateOscillator } from "./ultimateOscillator";
import { VolumeWeightedMovingAverage } from "./volumeWeightedMovingAverage";

export type TechnicalRatingsOutput = {
  /** Average of the two group ratings (−1 sell … +1 buy). */
  total: number | undefined;
  /** Oscillators and other indicators. */
  oscillators: number | undefined;
  movingAverages: number | undefined;
};

/** What a rating says, as TradingView's `ratingStatus` names it. */
export type TechnicalRatingStatus =
  | "strongSell"
  | "sell"
  | "neutral"
  | "buy"
  | "strongBuy";

export type TechnicalRatingsBar = Pick<
  Candle,
  "high" | "low" | "close" | "volume"
>;

const MA_LENGTHS = [10, 20, 30, 50, 100, 200];

/** `math.sign(src − ma)`; `undefined` while the average is. */
function maRating(ma: number | undefined, source: number): number | undefined {
  return ma === undefined ? undefined : Math.sign(source - ma);
}

/** `calcRating`: +1 bullish, −1 bearish, 0 neither, `undefined` without `src`. */
function rating(
  source: number | undefined,
  bull: boolean,
  bear: boolean
): number | undefined {
  if (source === undefined) {
    return undefined;
  }
  return bull ? 1 : bear ? -1 : 0;
}

/** `array.avg` of the defined ratings. */
function average(values: readonly (number | undefined)[]): number | undefined {
  let sum = 0;
  let count = 0;
  for (const value of values) {
    if (value !== undefined) {
      sum += value;
      count += 1;
    }
  }
  return count === 0 ? undefined : sum / count;
}

// Comparisons with `na` are false in Pine.
const lt = (a: number | undefined, b: number | undefined) =>
  a !== undefined && b !== undefined && a < b;
const gt = (a: number | undefined, b: number | undefined) =>
  a !== undefined && b !== undefined && a > b;
const le = (a: number | undefined, b: number | undefined) =>
  a !== undefined && b !== undefined && a <= b;
const ge = (a: number | undefined, b: number | undefined) =>
  a !== undefined && b !== undefined && a >= b;

/**
 * Technical ratings (TradingView's TechnicalRating library, v3): the
 * moving-average rating averages close against SMA and EMA 10–200, HMA 9,
 * VWMA 20 and the Ichimoku cloud; the oscillator rating averages RSI,
 * Stochastic, CCI, ADX/DMI, Awesome oscillator, Momentum, MACD, Stochastic
 * RSI, Williams %R, Bull bear power and the Ultimate oscillator signals.
 * Indicators still warming up are left out of the averages.
 */
export class TechnicalRatings {
  private readonly smas = MA_LENGTHS.map((length) => new WindowMean(length));
  private readonly emas = MA_LENGTHS.map((length) => new SeriesEma(length));
  private readonly hma = new HullMovingAverage(9);
  private readonly vwma = new VolumeWeightedMovingAverage(20);
  private readonly ichimoku = new IchimokuCloud(9, 26, 52);
  private readonly leadA = new RollingWindow(27);
  private readonly leadB = new RollingWindow(27);
  private readonly rsi = new SeriesRsi(14);
  private readonly stoch = new SeriesStoch(14);
  private readonly stochK = new WindowMean(3);
  private readonly stochD = new WindowMean(3);
  private readonly stochRsi = new StochasticRsi(3, 3, 14, 14);
  private readonly cci = new RollingWindow(20);
  private readonly dmi = new AverageDirectionalIndex(14, 14);
  private readonly aoFast = new WindowMean(5);
  private readonly aoSlow = new WindowMean(34);
  private readonly momentum = new SeriesChange(10);
  private readonly macdFast = new SeriesEma(12);
  private readonly macdSlow = new SeriesEma(26);
  private readonly macdSignal = new SeriesEma(9);
  private readonly power = new SeriesEma(13);
  private readonly trend = new SeriesEma(50);
  private readonly ultimate = new UltimateOscillator(7, 14, 28);
  private readonly wprHighs = new RollingWindow(14);
  private readonly wprLows = new RollingWindow(14);
  private previous: {
    rsi: number | undefined;
    stochD: number | undefined;
    cci: number | undefined;
    adx: number | undefined;
    ao: number | undefined;
    ao2: number | undefined;
    momentum: number | undefined;
    wpr: number | undefined;
    bearPower: number | undefined;
    bullPower: number | undefined;
  } = {
    rsi: undefined,
    stochD: undefined,
    cci: undefined,
    adx: undefined,
    ao: undefined,
    ao2: undefined,
    momentum: undefined,
    wpr: undefined,
    bearPower: undefined,
    bullPower: undefined,
  };

  next(bar: TechnicalRatingsBar): TechnicalRatingsOutput {
    const { high, low, close, volume } = bar;
    const ichimoku = this.ichimoku.next(bar);
    this.leadA.push(ichimoku.leadingA ?? Number.NaN);
    this.leadB.push(ichimoku.leadingB ?? Number.NaN);
    const defined = (value: number | undefined) =>
      value === undefined || Number.isNaN(value) ? undefined : value;
    const leadA26 = defined(this.leadA.at(26));
    const leadB26 = defined(this.leadB.at(26));
    const { conversion, base } = ichimoku;
    const maRatings = [
      ...this.smas.map((sma) => maRating(sma.next(close), close)),
      ...this.emas.map((ema) => maRating(ema.next(close), close)),
      maRating(this.hma.next(close), close),
      maRating(this.vwma.next(close, volume), close),
      rating(
        ichimoku.leadingB,
        gt(leadA26, leadB26) &&
          gt(base, leadA26) &&
          gt(conversion, base) &&
          gt(close, conversion),
        lt(leadA26, leadB26) &&
          lt(base, leadA26) &&
          lt(conversion, base) &&
          lt(close, conversion)
      ),
    ];

    const previous = this.previous;
    const rsi = this.rsi.next(close);
    const stochK = this.stochK.next(this.stoch.next(close, high, low));
    const stochD = this.stochD.next(stochK);
    this.cci.push(close);
    const cciMean = this.cci.mean();
    const cciDeviation = this.cci.meanDeviation();
    const cci =
      cciMean === undefined || cciDeviation === undefined || cciDeviation === 0
        ? undefined
        : (close - cciMean) / (0.015 * cciDeviation);
    const { plus, minus, adx } = this.dmi.nextDirectional(bar);
    const hl2 = (high + low) / 2;
    const aoFast = this.aoFast.next(hl2);
    const aoSlow = this.aoSlow.next(hl2);
    const ao =
      aoFast === undefined || aoSlow === undefined
        ? undefined
        : aoFast - aoSlow;
    const momentum = this.momentum.next(close);
    const fast = this.macdFast.next(close);
    const slow = this.macdSlow.next(close);
    const macd =
      fast === undefined || slow === undefined ? undefined : fast - slow;
    const signal = this.macdSignal.next(macd);
    const ema13 = this.power.next(close);
    const bullPower = ema13 === undefined ? undefined : high - ema13;
    const bearPower = ema13 === undefined ? undefined : low - ema13;
    const priceAverage = this.trend.next(close);
    const downTrend = lt(close, priceAverage);
    const upTrend = gt(close, priceAverage);
    const stochRsi = this.stochRsi.next(close);
    this.wprHighs.push(high);
    this.wprLows.push(low);
    const highest = this.wprHighs.highest();
    const lowest = this.wprLows.lowest();
    const wpr =
      highest === undefined || lowest === undefined || highest === lowest
        ? undefined
        : (100 * (close - highest)) / (highest - lowest);
    const ultimate = this.ultimate.next(bar);

    const aoCrossUp = gt(ao, 0) && le(previous.ao, 0);
    const aoCrossDown = lt(ao, 0) && ge(previous.ao, 0);
    const otherRatings = [
      rating(
        previous.rsi,
        lt(rsi, 30) && lt(previous.rsi, rsi),
        gt(rsi, 70) && gt(previous.rsi, rsi)
      ),
      rating(
        previous.stochD,
        lt(stochK, 20) && lt(stochD, 20) && gt(stochK, stochD),
        gt(stochK, 80) && gt(stochD, 80) && lt(stochK, stochD)
      ),
      rating(
        previous.cci,
        lt(cci, -100) && gt(cci, previous.cci),
        gt(cci, 100) && lt(cci, previous.cci)
      ),
      rating(
        adx,
        gt(adx, 20) && gt(adx, previous.adx) && gt(plus, minus),
        gt(adx, 20) && gt(adx, previous.adx) && lt(plus, minus)
      ),
      rating(
        previous.ao,
        aoCrossUp ||
          (gt(ao, 0) &&
            gt(previous.ao, 0) &&
            gt(ao, previous.ao) &&
            gt(previous.ao2, previous.ao)),
        aoCrossDown ||
          (lt(ao, 0) &&
            lt(previous.ao, 0) &&
            lt(ao, previous.ao) &&
            lt(previous.ao2, previous.ao))
      ),
      rating(
        previous.momentum,
        gt(momentum, previous.momentum),
        lt(momentum, previous.momentum)
      ),
      rating(signal, gt(macd, signal), lt(macd, signal)),
      rating(
        priceAverage,
        downTrend &&
          lt(stochRsi.k, 20) &&
          lt(stochRsi.d, 20) &&
          gt(stochRsi.k, stochRsi.d),
        upTrend &&
          gt(stochRsi.k, 80) &&
          gt(stochRsi.d, 80) &&
          lt(stochRsi.k, stochRsi.d)
      ),
      rating(
        previous.wpr,
        lt(wpr, -80) && gt(wpr, previous.wpr),
        gt(wpr, -20) && lt(wpr, previous.wpr)
      ),
      rating(
        priceAverage,
        upTrend && lt(bearPower, 0) && gt(bearPower, previous.bearPower),
        downTrend && gt(bullPower, 0) && lt(bullPower, previous.bullPower)
      ),
      rating(ultimate, gt(ultimate, 70), lt(ultimate, 30)),
    ];
    this.previous = {
      rsi,
      stochD,
      cci,
      adx,
      ao,
      ao2: previous.ao,
      momentum,
      wpr,
      bearPower,
      bullPower,
    };

    const movingAverages = average(maRatings);
    const oscillators = average(otherRatings);
    const total =
      movingAverages !== undefined && oscillators !== undefined
        ? (movingAverages + oscillators) / 2
        : (movingAverages ?? oscillators);
    return { total, oscillators, movingAverages };
  }
}

/**
 * `ratingStatus`: strong beyond ±0.5, buy or sell beyond ±0.1, neutral in
 * between; `undefined` (TradingView's "-") without a rating.
 */
export function technicalRatingStatus(
  value: number | undefined
): TechnicalRatingStatus | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (value < -0.5) {
    return "strongSell";
  }
  if (value < -0.1) {
    return "sell";
  }
  if (value > 0.5) {
    return "strongBuy";
  }
  if (value > 0.1) {
    return "buy";
  }
  return "neutral";
}

/**
 * `countRising`: +1 (up to 5) on each bar whose absolute value rises or
 * stays, −1 (down to 1) when it falls, 0 on a zero value. Undefined
 * (Pine `na`) on the first non-zero bar and until the next zero.
 */
export class RisingCount {
  private previous: number | undefined;
  private count: number | undefined = 0;

  next(value: number): number | undefined {
    const absolute = Math.abs(value);
    const previous = this.previous;
    this.previous = absolute;
    const count = this.count;
    if (absolute === 0) {
      this.count = 0;
    } else if (previous === undefined || count === undefined) {
      this.count = undefined;
    } else if (absolute >= previous) {
      this.count = Math.min(5, count + 1);
    } else {
      this.count = Math.max(1, count - 1);
    }
    return this.count;
  }
}
