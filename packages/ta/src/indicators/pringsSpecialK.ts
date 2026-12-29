import { SeriesRoc, WindowMean } from "./rollingWindow";

export type PringsSpecialKOutput = {
  specialK: number | undefined;
  signal: number | undefined;
};

/** [ROC length, SMA length, weight] of each Special K term (ta library `specialK`). */
const TERMS: readonly (readonly [number, number, number])[] = [
  [10, 10, 1],
  [40, 50, 1],
  [195, 130, 1],
  [15, 10, 2],
  [65, 65, 2],
  [265, 130, 2],
  [20, 10, 3],
  [75, 75, 3],
  [390, 130, 3],
  [30, 15, 4],
  [100, 100, 4],
  [530, 195, 4],
];

/**
 * Pring's special K: the weighted sum of twelve SMAs of rates of change, and
 * SMA(SMA(specialK, signalLength1), signalLength2) as the signal.
 */
export class PringsSpecialK {
  private readonly terms = TERMS.map(([rocLength, smaLength, weight]) => ({
    roc: new SeriesRoc(rocLength),
    sma: new WindowMean(smaLength),
    weight,
  }));
  private readonly signal1: WindowMean;
  private readonly signal2: WindowMean;

  constructor(signalLength1: number, signalLength2: number) {
    this.signal1 = new WindowMean(signalLength1);
    this.signal2 = new WindowMean(signalLength2);
  }

  next(value: number): PringsSpecialKOutput {
    let specialK: number | undefined = 0;
    for (const term of this.terms) {
      const sma = term.sma.next(term.roc.next(value));
      specialK =
        specialK === undefined || sma === undefined
          ? undefined
          : specialK + term.weight * sma;
    }
    return {
      specialK,
      signal: this.signal2.next(this.signal1.next(specialK)),
    };
  }
}
