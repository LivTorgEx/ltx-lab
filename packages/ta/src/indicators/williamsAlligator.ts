import { SeriesRma } from "./rollingWindow";

export type WilliamsAlligatorOutput = {
  jaw: number | undefined;
  teeth: number | undefined;
  lips: number | undefined;
};

/**
 * Williams alligator: smoothed moving averages (SMA seed, then RMA) of hl2
 * over the jaw, teeth and lips lengths; the chart draws each its offset bars
 * to the right.
 */
export class WilliamsAlligator {
  private readonly jaw: SeriesRma;
  private readonly teeth: SeriesRma;
  private readonly lips: SeriesRma;

  constructor(jawLength: number, teethLength: number, lipsLength: number) {
    this.jaw = new SeriesRma(jawLength);
    this.teeth = new SeriesRma(teethLength);
    this.lips = new SeriesRma(lipsLength);
  }

  next(hl2: number): WilliamsAlligatorOutput {
    return {
      jaw: this.jaw.next(hl2),
      teeth: this.teeth.next(hl2),
      lips: this.lips.next(hl2),
    };
  }
}
