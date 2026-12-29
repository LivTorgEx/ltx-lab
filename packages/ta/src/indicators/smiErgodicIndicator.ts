import { SeriesChange, SeriesEma } from "./rollingWindow";

export type SmiErgodicOutput = {
  smi: number | undefined;
  signal: number | undefined;
  /** smi − signal (the SMI ergodic oscillator). */
  oscillator: number | undefined;
};

/**
 * SMI ergodic indicator: `ta.tsi(close, short, long)` =
 * EMA(EMA(change, long), short) / EMA(EMA(|change|, long), short), and its
 * EMA over `signalLength` as the signal.
 */
export class SmiErgodicIndicator {
  private readonly change = new SeriesChange(1);
  private readonly longChange: SeriesEma;
  private readonly shortChange: SeriesEma;
  private readonly longAbsolute: SeriesEma;
  private readonly shortAbsolute: SeriesEma;
  private readonly signal: SeriesEma;

  constructor(longLength: number, shortLength: number, signalLength: number) {
    this.longChange = new SeriesEma(longLength);
    this.shortChange = new SeriesEma(shortLength);
    this.longAbsolute = new SeriesEma(longLength);
    this.shortAbsolute = new SeriesEma(shortLength);
    this.signal = new SeriesEma(signalLength);
  }

  next(close: number): SmiErgodicOutput {
    const change = this.change.next(close);
    const numerator = this.shortChange.next(this.longChange.next(change));
    const denominator = this.shortAbsolute.next(
      this.longAbsolute.next(
        change === undefined ? undefined : Math.abs(change)
      )
    );
    const smi =
      numerator === undefined || denominator === undefined || denominator === 0
        ? undefined
        : numerator / denominator;
    const signal = this.signal.next(smi);
    return {
      smi,
      signal,
      oscillator:
        smi === undefined || signal === undefined ? undefined : smi - signal,
    };
  }
}
