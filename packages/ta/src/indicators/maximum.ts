import type { HighBar } from "../candle";

/** Highest value of the last `period` inputs (a bar contributes its high). */
export class Maximum {
  private readonly period: number;
  private readonly deque: number[] = [];
  private maxIndex = 0;
  private curIndex = 0;

  constructor(period: number) {
    this.period = period;
  }

  private findMaxIndex(): number {
    let max = -Infinity;
    let index = 0;

    this.deque.forEach((val, idx) => {
      if (val > max) {
        max = val;
        index = idx;
      }
    });

    return index;
  }

  next(input: number | HighBar): number {
    const value = typeof input === "number" ? input : input.high;
    this.deque[this.curIndex] = value;

    const currentMax = this.deque[this.maxIndex];
    if (currentMax !== undefined && value > currentMax) {
      this.maxIndex = this.curIndex;
    } else if (this.maxIndex === this.curIndex) {
      this.maxIndex = this.findMaxIndex();
    }

    this.curIndex = this.curIndex + 1 < this.period ? this.curIndex + 1 : 0;

    return this.deque[this.maxIndex] ?? value;
  }
}
