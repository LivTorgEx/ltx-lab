import { SeriesChange, WindowSum } from "./rollingWindow";

/**
 * Chande momentum oscillator: 100 × (gains − losses) / (gains + losses),
 * the sums of the bar changes over `length` bars.
 */
export class ChandeMomentumOscillator {
  private readonly change = new SeriesChange(1);
  private readonly gains: WindowSum;
  private readonly losses: WindowSum;

  constructor(length: number) {
    this.gains = new WindowSum(length);
    this.losses = new WindowSum(length);
  }

  next(value: number): number | undefined {
    const change = this.change.next(value);
    const gains = this.gains.next(
      change === undefined ? undefined : Math.max(change, 0)
    );
    const losses = this.losses.next(
      change === undefined ? undefined : Math.max(-change, 0)
    );
    if (gains === undefined || losses === undefined || gains + losses === 0) {
      return undefined;
    }
    return (100 * (gains - losses)) / (gains + losses);
  }
}
