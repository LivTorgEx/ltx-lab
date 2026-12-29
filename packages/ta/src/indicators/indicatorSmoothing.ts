import { MovingAverageOfType } from "./movingAverageType";
import { RollingWindow } from "./rollingWindow";

/**
 * The "Smoothing" section of TradingView's oscillators (RSI, RCI, Relative
 * volatility index, ...): a moving average of the indicator, optionally with
 * Bollinger Bands around it. Options in input order.
 */
export const SMOOTHING_TYPES = [
  "None",
  "SMA",
  "SMA + Bollinger Bands",
  "EMA",
  "SMMA (RMA)",
  "WMA",
  "VWMA",
] as const;

export type SmoothingType = (typeof SMOOTHING_TYPES)[number];

/** The type at position `index` of `SMOOTHING_TYPES`, else `fallback`. */
export function smoothingTypeAt(
  index: number,
  fallback: SmoothingType
): SmoothingType {
  return SMOOTHING_TYPES[Math.floor(index)] ?? fallback;
}

export type SmoothingOutput = {
  /** The indicator-based moving average; `undefined` for type "None". */
  ma: number | undefined;
  /** Bollinger Bands of "SMA + Bollinger Bands" (ma ± stdev × multiplier). */
  upper: number | undefined;
  lower: number | undefined;
};

/** One indicator's "Smoothing" moving average and bands. */
export class IndicatorSmoothing {
  private readonly average: MovingAverageOfType | undefined;
  private readonly deviation: RollingWindow | undefined;
  private readonly multiplier: number;

  constructor(type: SmoothingType, length: number, bbMultiplier: number) {
    this.multiplier = bbMultiplier;
    this.deviation =
      type === "SMA + Bollinger Bands" ? new RollingWindow(length) : undefined;
    this.average = averageOf(type, length);
  }

  /** `volume` is read by the VWMA type only. */
  next(value: number | undefined, volume: number): SmoothingOutput {
    if (this.average === undefined) {
      return { ma: undefined, upper: undefined, lower: undefined };
    }
    const ma = this.average.next(value, volume);
    if (
      this.deviation === undefined ||
      value === undefined ||
      !Number.isFinite(value)
    ) {
      return { ma, upper: undefined, lower: undefined };
    }
    this.deviation.push(value);
    const stdev = this.deviation.stdev();
    if (ma === undefined || stdev === undefined) {
      return { ma, upper: undefined, lower: undefined };
    }
    const band = stdev * this.multiplier;
    return { ma, upper: ma + band, lower: ma - band };
  }
}

function averageOf(
  type: SmoothingType,
  length: number
): MovingAverageOfType | undefined {
  switch (type) {
    case "None":
      return undefined;
    case "SMA":
    case "SMA + Bollinger Bands":
      return new MovingAverageOfType("SMA", length);
    case "EMA":
    case "SMMA (RMA)":
    case "WMA":
    case "VWMA":
      return new MovingAverageOfType(type, length);
  }
}
