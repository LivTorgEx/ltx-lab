import { RollingWindow, SeriesEma } from "./rollingWindow";

export type EnvelopeOutput = {
  basis: number | undefined;
  upper: number | undefined;
  lower: number | undefined;
};

/**
 * Envelope: a basis (SMA, or EMA when `exponential`) and bands at
 * basis × (1 ± percent / 100).
 */
export class Envelope {
  private readonly window: RollingWindow;
  private readonly ema: SeriesEma;
  private readonly exponential: boolean;
  private readonly k: number;

  constructor(length: number, percent: number, exponential: boolean) {
    this.window = new RollingWindow(length);
    this.ema = new SeriesEma(length);
    this.exponential = exponential;
    this.k = percent / 100;
  }

  next(value: number): EnvelopeOutput {
    this.window.push(value);
    const ema = this.ema.next(value);
    const basis = this.exponential ? ema : this.window.mean();
    return basis === undefined
      ? { basis, upper: undefined, lower: undefined }
      : { basis, upper: basis * (1 + this.k), lower: basis * (1 - this.k) };
  }
}
