import type { VolumeBar } from "../candle";

/**
 * Money flow index over a ring buffer of signed raw money flows
 * (typical price × volume). The first bar returns 50. A window without any
 * money flow gives NaN (0 / 0).
 */
export class MoneyFlowIndex {
  private readonly period: number;
  private readonly deque: number[];
  private index = 0;
  private count = 0;
  private previousTypicalPrice = 0;
  private totalPositiveMoneyFlow = 0;
  private totalNegativeMoneyFlow = 0;

  constructor(period: number) {
    this.period = period;
    this.deque = new Array<number>(period).fill(0);
  }

  next(input: VolumeBar): number {
    const tp = (input.close + input.high + input.low) / 3.0;
    const volume = input.volume ?? 0;

    if (this.index + 1 < this.period) {
      this.index += 1;
    } else {
      this.index = 0;
    }

    if (this.count < this.period) {
      this.count += 1;
      if (this.count === 1) {
        this.previousTypicalPrice = tp;
        return 50.0;
      }
    } else {
      const popped = this.deque[this.index] ?? 0;
      if (popped >= 0) {
        this.totalPositiveMoneyFlow -= popped;
      } else {
        this.totalNegativeMoneyFlow += popped;
      }
    }

    if (tp > this.previousTypicalPrice) {
      const rawMoneyFlow = tp * volume;
      this.totalPositiveMoneyFlow += rawMoneyFlow;
      this.deque[this.index] = rawMoneyFlow;
    } else if (tp < this.previousTypicalPrice) {
      const rawMoneyFlow = tp * volume;
      this.totalNegativeMoneyFlow += rawMoneyFlow;
      this.deque[this.index] = -rawMoneyFlow;
    } else {
      this.deque[this.index] = 0.0;
    }
    this.previousTypicalPrice = tp;

    const mfi =
      (this.totalPositiveMoneyFlow /
        (this.totalPositiveMoneyFlow + this.totalNegativeMoneyFlow)) *
      100.0;

    return mfi;
  }
}
