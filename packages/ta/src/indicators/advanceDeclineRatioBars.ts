import type { SourceBar } from "./priceSource";
import { WindowSum } from "./rollingWindow";

/**
 * Advance-decline ratio (bars): up bars / down bars over `length` bars,
 * where a bar with close − open ≥ 0 is up; without down bars the ratio is
 * the up-bar count.
 */
export class AdvanceDeclineRatioBars {
  private readonly ups: WindowSum;
  private readonly downs: WindowSum;

  constructor(length: number) {
    this.ups = new WindowSum(length);
    this.downs = new WindowSum(length);
  }

  next(bar: SourceBar): number | undefined {
    const up = bar.close - bar.open >= 0;
    const ups = this.ups.next(up ? 1 : 0);
    const downs = this.downs.next(up ? 0 : 1);
    if (ups === undefined || downs === undefined) {
      return undefined;
    }
    return downs === 0 ? ups : ups / downs;
  }
}
