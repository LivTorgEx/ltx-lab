import type { LowBar } from "../candle";

/** Lowest value of the last `period` inputs (a bar contributes its low). */
export class Minimum {
  private readonly period: number;
  private readonly deque: number[] = [];
  private minIndex = 0;
  private curIndex = 0;

  constructor(period: number) {
    this.period = period;
  }

  private findMinIndex(): number {
    let min = Infinity;
    let index = 0;

    this.deque.forEach((val, idx) => {
      if (val < min) {
        min = val;
        index = idx;
      }
    });

    return index;
  }

  next(input: number | LowBar): number {
    const value = typeof input === "number" ? input : input.low;
    this.deque[this.curIndex] = value;

    const currentMin = this.deque[this.minIndex];
    if (currentMin !== undefined && value < currentMin) {
      this.minIndex = this.curIndex;
    } else if (this.minIndex === this.curIndex) {
      this.minIndex = this.findMinIndex();
    }

    this.curIndex = this.curIndex + 1 < this.period ? this.curIndex + 1 : 0;

    return this.deque[this.minIndex] ?? value;
  }
}
