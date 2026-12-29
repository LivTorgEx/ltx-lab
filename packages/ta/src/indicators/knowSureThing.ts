import { SeriesRoc, WindowMean } from "./rollingWindow";

export type KnowSureThingOutput = {
  kst: number | undefined;
  signal: number | undefined;
};

/**
 * Know sure thing: SMA(ROC1) + 2 × SMA(ROC2) + 3 × SMA(ROC3) + 4 × SMA(ROC4)
 * of the close, and its SMA as the signal.
 */
export class KnowSureThing {
  private readonly parts: { roc: SeriesRoc; sma: WindowMean }[];
  private readonly signal: WindowMean;

  constructor(
    rocLengths: readonly [number, number, number, number],
    smaLengths: readonly [number, number, number, number],
    signalLength: number
  ) {
    this.parts = rocLengths.map((rocLength, index) => ({
      roc: new SeriesRoc(rocLength),
      sma: new WindowMean(smaLengths[index] ?? 1),
    }));
    this.signal = new WindowMean(signalLength);
  }

  next(close: number): KnowSureThingOutput {
    let kst: number | undefined = 0;
    for (const [index, part] of this.parts.entries()) {
      const sma = part.sma.next(part.roc.next(close));
      kst =
        kst === undefined || sma === undefined
          ? undefined
          : kst + (index + 1) * sma;
    }
    return { kst, signal: this.signal.next(kst) };
  }
}
