import type { CloseBar } from "../candle";
import { SeriesEma } from "./rollingWindow";

export type VolumeIndexOutput = {
  /** The index × 1000. */
  index: number;
  ema: number | undefined;
};

/**
 * `ta.nvi` / `ta.pvi` × 1000 with its EMA: the index starts at 1 and moves
 * by the close's rate of change on bars whose volume fell (negative) or rose
 * (positive) against the previous bar, and stays otherwise.
 */
export class VolumeIndex {
  private readonly rising: boolean;
  private readonly ema: SeriesEma;
  private value = 1;
  private previous: { close: number; volume: number } | undefined;

  constructor(kind: "negative" | "positive", emaLength: number) {
    this.rising = kind === "positive";
    this.ema = new SeriesEma(emaLength);
  }

  next(bar: CloseBar & { volume?: number }): VolumeIndexOutput {
    const volume = bar.volume ?? 0;
    const previous = this.previous;
    this.previous = { close: bar.close, volume };
    if (previous !== undefined && bar.close !== 0 && previous.close !== 0) {
      const moved = this.rising
        ? volume > previous.volume
        : volume < previous.volume;
      if (moved) {
        this.value +=
          ((bar.close - previous.close) / previous.close) * this.value;
      }
    }
    const index = this.value * 1000;
    return { index, ema: this.ema.next(index) };
  }
}
