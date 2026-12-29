import { SeriesRoc } from "./rollingWindow";
import { WeightedMovingAverage } from "./weightedMovingAverage";

/** Coppock curve: WMA(ROC(long) + ROC(short), wmaLength). */
export class CoppockCurve {
  private readonly long: SeriesRoc;
  private readonly short: SeriesRoc;
  private readonly wma: WeightedMovingAverage;

  constructor(
    wmaLength: number,
    longRocLength: number,
    shortRocLength: number
  ) {
    this.long = new SeriesRoc(longRocLength);
    this.short = new SeriesRoc(shortRocLength);
    this.wma = new WeightedMovingAverage(wmaLength);
  }

  next(value: number): number | undefined {
    const long = this.long.next(value);
    const short = this.short.next(value);
    return this.wma.next(
      long === undefined || short === undefined ? undefined : long + short
    );
  }
}
