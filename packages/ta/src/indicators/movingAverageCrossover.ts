import { WindowMean } from "./rollingWindow";

export type MovingAverageCrossoverOutput = {
  short: number | undefined;
  long: number | undefined;
  /** The short average on a bar where the averages cross. */
  cross: number | undefined;
};

/**
 * Moving average crossover: SMA(short) and SMA(long) of the close, and a mark
 * at the short average where they cross (`ta.cross`).
 */
export class MovingAverageCrossover {
  private readonly short: WindowMean;
  private readonly long: WindowMean;
  private previous: { short: number; long: number } | undefined;

  constructor(shortLength: number, longLength: number) {
    this.short = new WindowMean(shortLength);
    this.long = new WindowMean(longLength);
  }

  next(close: number): MovingAverageCrossoverOutput {
    const short = this.short.next(close);
    const long = this.long.next(close);
    let cross: number | undefined;
    if (short !== undefined && long !== undefined) {
      const previous = this.previous;
      if (
        previous !== undefined &&
        ((short > long && previous.short <= previous.long) ||
          (short < long && previous.short >= previous.long))
      ) {
        cross = short;
      }
      this.previous = { short, long };
    }
    return { short, long, cross };
  }
}
