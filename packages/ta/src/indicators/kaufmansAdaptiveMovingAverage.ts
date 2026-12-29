import { RollingWindow, WindowSum } from "./rollingWindow";

/**
 * Kaufman's adaptive moving average. Efficiency ratio ER = |x − x[erLength]|
 * / Σ|Δx| over erLength bars (0 when the sum is 0); alpha = (ER × (2 / (fast
 * + 1) − 2 / (slow + 1)) + 2 / (slow + 1))²; KAMA = alpha × x + (1 − alpha) ×
 * KAMA[1], starting from x on the first bar with an ER.
 */
export class KaufmansAdaptiveMovingAverage {
  private readonly values: RollingWindow;
  private readonly changes: WindowSum;
  private readonly alphaFast: number;
  private readonly alphaSlow: number;
  private current: number | undefined;

  constructor(erLength: number, fastLength: number, slowLength: number) {
    this.values = new RollingWindow(erLength + 1);
    this.changes = new WindowSum(erLength);
    this.alphaFast = 2 / (fastLength + 1);
    this.alphaSlow = 2 / (slowLength + 1);
  }

  next(value: number): number | undefined {
    const previous = this.values.at(0);
    this.values.push(value);
    const sumChanges = this.changes.next(
      previous === undefined ? undefined : Math.abs(value - previous)
    );
    const oldest = this.values.at(this.values.length - 1);
    if (!this.values.full || sumChanges === undefined || oldest === undefined) {
      return undefined;
    }
    const er = sumChanges === 0 ? 0 : Math.abs(value - oldest) / sumChanges;
    const alpha = Math.pow(
      er * (this.alphaFast - this.alphaSlow) + this.alphaSlow,
      2
    );
    const base = this.current ?? value;
    this.current = alpha * value + (1 - alpha) * base;
    return this.current;
  }
}
