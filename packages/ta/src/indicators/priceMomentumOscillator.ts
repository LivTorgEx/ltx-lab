import { SeriesEwma, SeriesRoc } from "./rollingWindow";

export type PriceMomentumOscillatorOutput = {
  pmo: number | undefined;
  signal: number | undefined;
};

/**
 * Price momentum oscillator: ewma(10 × ewma(ROC(1), 2 / length1),
 * 2 / length2), with an EMA of `signalLength` as the signal (TradingView's
 * ta library `pmo`).
 */
export class PriceMomentumOscillator {
  private readonly roc = new SeriesRoc(1);
  private readonly first: SeriesEwma;
  private readonly second: SeriesEwma;
  private readonly signal: SeriesEwma;

  constructor(length1: number, length2: number, signalLength: number) {
    this.first = new SeriesEwma(2 / length1);
    this.second = new SeriesEwma(2 / length2);
    this.signal = new SeriesEwma(2 / (Math.max(1, signalLength) + 1));
  }

  next(value: number): PriceMomentumOscillatorOutput {
    const first = this.first.next(this.roc.next(value));
    const pmo = this.second.next(first === undefined ? undefined : 10 * first);
    return { pmo, signal: this.signal.next(pmo) };
  }
}
