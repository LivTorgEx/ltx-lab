import type { SourceBar } from "./priceSource";
import { RollingWindow, WindowSum } from "./rollingWindow";

export type RelativeVigorIndexOutput = {
  rvgi: number | undefined;
  signal: number | undefined;
};

/** `ta.swma`: x[3] / 6 + x[2] × 2 / 6 + x[1] × 2 / 6 + x / 6. */
class SymmetricWeightedAverage {
  private readonly window = new RollingWindow(4);

  next(value: number | undefined): number | undefined {
    if (value === undefined) {
      return undefined;
    }
    this.window.push(value);
    const [x0, x1, x2, x3] = this.window.toArray();
    if (
      x0 === undefined ||
      x1 === undefined ||
      x2 === undefined ||
      x3 === undefined
    ) {
      return undefined;
    }
    return (x3 + 2 * x2 + 2 * x1 + x0) / 6;
  }
}

/**
 * Relative vigor index: Σ swma(close − open) / Σ swma(high − low) over
 * `length` bars, and swma(rvgi) as the signal.
 */
export class RelativeVigorIndex {
  private readonly bodySwma = new SymmetricWeightedAverage();
  private readonly rangeSwma = new SymmetricWeightedAverage();
  private readonly signalSwma = new SymmetricWeightedAverage();
  private readonly bodies: WindowSum;
  private readonly ranges: WindowSum;

  constructor(length: number) {
    this.bodies = new WindowSum(length);
    this.ranges = new WindowSum(length);
  }

  next(bar: SourceBar): RelativeVigorIndexOutput {
    const bodies = this.bodies.next(this.bodySwma.next(bar.close - bar.open));
    const ranges = this.ranges.next(this.rangeSwma.next(bar.high - bar.low));
    const rvgi =
      bodies === undefined || ranges === undefined || ranges === 0
        ? undefined
        : bodies / ranges;
    return { rvgi, signal: this.signalSwma.next(rvgi) };
  }
}
