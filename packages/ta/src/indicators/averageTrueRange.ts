import type { PriceBar } from "../candle";
import { RelativeMovingAverage } from "./relativeMovingAverage";
import { TrueRange } from "./trueRange";

/** Average true range: RMA(period) of the true range. */
export class AverageTrueRange {
  private readonly trueRange: TrueRange;
  private readonly rma: RelativeMovingAverage;

  constructor(period: number) {
    this.trueRange = new TrueRange();
    this.rma = new RelativeMovingAverage(period);
  }

  next(input: number | PriceBar): number {
    return this.rma.next(this.trueRange.next(input));
  }
}
