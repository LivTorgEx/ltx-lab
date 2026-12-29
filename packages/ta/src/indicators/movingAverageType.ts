import { RollingWindow, SeriesEma, SeriesRma } from "./rollingWindow";
import { VolumeWeightedMovingAverage } from "./volumeWeightedMovingAverage";
import { WeightedMovingAverage } from "./weightedMovingAverage";

/** The moving averages a "MA type" input offers, in input order. */
export const MOVING_AVERAGE_TYPES = [
  "SMA",
  "EMA",
  "SMMA (RMA)",
  "WMA",
  "VWMA",
] as const;

export type MovingAverageType = (typeof MOVING_AVERAGE_TYPES)[number];

/** The type at position `index` of `MOVING_AVERAGE_TYPES`, else `fallback`. */
export function movingAverageTypeAt(
  index: number,
  fallback: MovingAverageType
): MovingAverageType {
  return MOVING_AVERAGE_TYPES[Math.floor(index)] ?? fallback;
}

/** A moving average chosen by a "MA type" input. */
export class MovingAverageOfType {
  private readonly type: MovingAverageType;
  private readonly window: RollingWindow;
  private readonly ema: SeriesEma;
  private readonly rma: SeriesRma;
  private readonly wma: WeightedMovingAverage;
  private readonly vwma: VolumeWeightedMovingAverage;

  constructor(type: MovingAverageType, length: number) {
    this.type = type;
    this.window = new RollingWindow(length);
    this.ema = new SeriesEma(length);
    this.rma = new SeriesRma(length);
    this.wma = new WeightedMovingAverage(length);
    this.vwma = new VolumeWeightedMovingAverage(length);
  }

  /** `volume` is read by VWMA only. */
  next(value: number | undefined, volume: number): number | undefined {
    if (value === undefined || !Number.isFinite(value)) {
      return undefined;
    }
    switch (this.type) {
      case "SMA":
        this.window.push(value);
        return this.window.mean();
      case "EMA":
        return this.ema.next(value);
      case "SMMA (RMA)":
        return this.rma.next(value);
      case "WMA":
        return this.wma.next(value);
      case "VWMA":
        return this.vwma.next(value, volume);
    }
  }
}
