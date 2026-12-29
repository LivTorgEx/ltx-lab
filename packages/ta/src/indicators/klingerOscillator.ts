import type { VolumeBar } from "../candle";
import { SeriesEma } from "./rollingWindow";

export type KlingerOscillatorOutput = {
  kvo: number | undefined;
  signal: number | undefined;
};

/**
 * Klinger oscillator: EMA(sv, fast) − EMA(sv, slow) with an EMA signal,
 * where sv is the volume when hlc3 did not fall against the previous bar and
 * −volume otherwise (the first bar, without a previous hlc3, counts −volume).
 */
export class KlingerOscillator {
  private readonly fast: SeriesEma;
  private readonly slow: SeriesEma;
  private readonly signal: SeriesEma;
  private previousHlc3: number | undefined;

  constructor(fastLength: number, slowLength: number, signalLength: number) {
    this.fast = new SeriesEma(fastLength);
    this.slow = new SeriesEma(slowLength);
    this.signal = new SeriesEma(signalLength);
  }

  next(bar: VolumeBar): KlingerOscillatorOutput {
    const hlc3 = (bar.high + bar.low + bar.close) / 3;
    const previous = this.previousHlc3;
    this.previousHlc3 = hlc3;
    const volume = bar.volume ?? 0;
    const sv =
      previous !== undefined && hlc3 - previous >= 0 ? volume : -volume;
    const fast = this.fast.next(sv);
    const slow = this.slow.next(sv);
    const kvo =
      fast === undefined || slow === undefined ? undefined : fast - slow;
    return { kvo, signal: this.signal.next(kvo) };
  }
}
