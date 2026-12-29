import { SeriesRsi, SeriesStoch, WindowMean } from "./rollingWindow";

export type StochasticRsiOutput = {
  k: number | undefined;
  d: number | undefined;
};

/**
 * Stochastic RSI: K = SMA(stoch(RSI, RSI, RSI, stochLength), smoothK) and
 * D = SMA(K, smoothD).
 */
export class StochasticRsi {
  private readonly rsi: SeriesRsi;
  private readonly stoch: SeriesStoch;
  private readonly k: WindowMean;
  private readonly d: WindowMean;

  constructor(
    smoothK: number,
    smoothD: number,
    rsiLength: number,
    stochLength: number
  ) {
    this.rsi = new SeriesRsi(rsiLength);
    this.stoch = new SeriesStoch(stochLength);
    this.k = new WindowMean(smoothK);
    this.d = new WindowMean(smoothD);
  }

  next(value: number): StochasticRsiOutput {
    const rsi = this.rsi.next(value);
    const k = this.k.next(this.stoch.next(rsi, rsi, rsi));
    return { k, d: this.d.next(k) };
  }
}
