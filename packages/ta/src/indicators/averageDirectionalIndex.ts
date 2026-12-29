import type { PriceBar } from "../candle";
import { SeriesRma } from "./rollingWindow";

/** +DI, −DI and ADX of one bar (`ta.dmi`). */
export type DirectionalMovementOutput = {
  plus: number | undefined;
  minus: number | undefined;
  adx: number | undefined;
};

/**
 * Average directional index: 100 × RMA(|+DI − −DI| / (+DI + −DI)) over the
 * ADX smoothing, where ±DI = 100 × RMA(±DM) / RMA(true range) over the DI
 * length. The first bar has no previous bar and gives no movement; a DI
 * without a range keeps its last value.
 */
export class AverageDirectionalIndex {
  private readonly trueRange: SeriesRma;
  private readonly plusMovement: SeriesRma;
  private readonly minusMovement: SeriesRma;
  private readonly adx: SeriesRma;
  private previous: PriceBar | undefined;
  private plus: number | undefined;
  private minus: number | undefined;

  constructor(adxLength: number, diLength: number) {
    this.trueRange = new SeriesRma(diLength);
    this.plusMovement = new SeriesRma(diLength);
    this.minusMovement = new SeriesRma(diLength);
    this.adx = new SeriesRma(adxLength);
  }

  next(bar: PriceBar): number | undefined {
    return this.nextDirectional(bar).adx;
  }

  /** `ta.dmi(diLength, adxLength)`: +DI, −DI and the ADX of the bar. */
  nextDirectional(bar: PriceBar): DirectionalMovementOutput {
    const previous = this.previous;
    this.previous = bar;
    if (previous === undefined) {
      return { plus: undefined, minus: undefined, adx: undefined };
    }
    const up = bar.high - previous.high;
    const down = previous.low - bar.low;
    const trueRange = Math.max(
      bar.high - bar.low,
      Math.abs(bar.high - previous.close),
      Math.abs(bar.low - previous.close)
    );
    const range = this.trueRange.next(trueRange);
    const plusDm = this.plusMovement.next(up > down && up > 0 ? up : 0);
    const minusDm = this.minusMovement.next(down > up && down > 0 ? down : 0);
    if (
      range !== undefined &&
      range !== 0 &&
      plusDm !== undefined &&
      minusDm !== undefined
    ) {
      this.plus = (100 * plusDm) / range;
      this.minus = (100 * minusDm) / range;
    }
    const plus = this.plus;
    const minus = this.minus;
    if (plus === undefined || minus === undefined) {
      return { plus, minus, adx: undefined };
    }
    const sum = plus + minus;
    const adx = this.adx.next(Math.abs(plus - minus) / (sum === 0 ? 1 : sum));
    return { plus, minus, adx: adx === undefined ? undefined : 100 * adx };
  }
}
