import type { SourceBar } from "./priceSource";

/** Balance of power: (close − open) / (high − low); a bar without range gives `undefined`. */
export class BalanceOfPower {
  next(bar: SourceBar): number | undefined {
    const range = bar.high - bar.low;
    return range === 0 ? undefined : (bar.close - bar.open) / range;
  }
}
