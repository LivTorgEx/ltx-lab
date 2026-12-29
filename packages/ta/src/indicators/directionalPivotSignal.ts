import type { TimedBar } from "../candle";

export type PivotPoint = { time: number; price: number };

export type DirectionalPivotValue = {
  /** 1 while pivots run upward, −1 while they run downward. */
  direction: number;
  zee1: PivotPoint;
  zee2: PivotPoint;
  /** Bar index of `zee2`. */
  zee2Index: number;
};

/**
 * Directional pivot signal (zig-zag with depth, deviation and backstep, as in
 * the chart's "DirectionalPivotSignal"). Feed bars in order with their index;
 * `getState` returns the pivots after the last bar.
 */
export class DirectionalPivotSignal {
  private readonly depth: number;
  private readonly deviation: number;
  private readonly backstep: number;
  private readonly mintick: number;

  private initialized = false;

  private readonly lows: number[] = [];
  private readonly highs: number[] = [];

  private zee: PivotPoint = { time: 0, price: 0 };
  private zee1: PivotPoint = { time: 0, price: 0 };
  private zee2: PivotPoint = { time: 0, price: 0 };

  private zeeIdx = 0;
  private zee1Idx = 0;
  private zee2Idx = 0;

  private prevDirection = 1;

  // History arrays for bars-since computations.
  private readonly historyHrCond: boolean[] = [];
  private readonly historyLrCond: boolean[] = [];
  private readonly historyDirCond: boolean[] = [];

  // Previous raw expressions (before the `[1]` shift).
  private prevExprHigh: boolean | null = null;
  private prevExprLow: boolean | null = null;

  constructor(
    depth: number,
    deviation: number,
    backstep: number,
    mintick: number = 0.00001
  ) {
    this.depth = depth;
    this.deviation = deviation;
    this.backstep = backstep;
    this.mintick = mintick;
  }

  private highestIndex(data: number[], depth: number): number {
    if (data.length === 0) return 0;
    const start = Math.max(0, data.length - depth);
    let idx = start;
    let max = -Infinity;

    for (let i = start; i < data.length; i++) {
      const value = data[i];
      if (value !== undefined && value > max) {
        max = value;
        idx = i;
      }
    }
    return idx;
  }

  private lowestIndex(data: number[], depth: number): number {
    if (data.length === 0) return 0;
    const start = Math.max(0, data.length - depth);
    let idx = start;
    let min = Infinity;

    for (let i = start; i < data.length; i++) {
      const value = data[i];
      if (value !== undefined && value < min) {
        min = value;
        idx = i;
      }
    }
    return idx;
  }

  next(input: TimedBar, index: number): void {
    const { timestamp: time, low, high } = input;

    this.lows.push(low);
    this.highs.push(high);

    if (this.lows.length > this.depth + 1) {
      this.lows.shift();
      this.highs.shift();
    } else {
      return;
    }

    if (!this.initialized) {
      this.zee = { time, price: low };
      this.zee1 = { ...this.zee };
      this.zee2 = { time, price: high };
      this.zeeIdx = index;
      this.zee1Idx = index;
      this.zee2Idx = index;
      this.initialized = true;
    }

    const highestVal = this.highs[this.highestIndex(this.highs, this.depth)];
    const lowestVal = this.lows[this.lowestIndex(this.lows, this.depth)];

    const exprHigh =
      (highestVal ?? high) - high > this.deviation * this.mintick;
    const exprLow = low - (lowestVal ?? low) > this.deviation * this.mintick;

    // Seed the previous expressions to honour the `[1]` shift.
    if (this.prevExprHigh === null || this.prevExprLow === null) {
      this.prevExprHigh = exprHigh;
      this.prevExprLow = exprLow;
      return;
    }

    const hrCond = !this.prevExprHigh; // not(exprHigh[1])
    const lrCond = !this.prevExprLow; // not(exprLow[1])

    this.historyHrCond.push(hrCond);
    this.historyLrCond.push(lrCond);

    // Keep the history size bounded.
    const maxHistory = this.depth + this.backstep + 5;
    if (this.historyHrCond.length > maxHistory) {
      this.historyHrCond.shift();
      this.historyLrCond.shift();
      this.historyDirCond.shift();
    }

    const hrSince = this.barSinceTrue(this.historyHrCond);
    const lrSince = this.barSinceTrue(this.historyLrCond);

    const hrGtLr = hrSince > lrSince;

    // Direction condition: not(hr > lr).
    this.historyDirCond.push(!hrGtLr);
    const holdSince = this.barSinceTrue(this.historyDirCond);

    const direction = holdSince >= this.backstep ? -1 : 1;

    if (direction !== this.prevDirection) {
      this.zee1 = { ...this.zee2 };
      this.zee2 = { ...this.zee };
      this.zee1Idx = this.zee2Idx;
      this.zee2Idx = this.zeeIdx;
    }

    if (direction > 0) {
      if (high > this.zee2.price) {
        this.zee2 = { time, price: high };
        this.zee = { time, price: low };
        this.zee2Idx = index;
        this.zeeIdx = index;
      }
      if (low < this.zee.price) {
        this.zee = { time, price: low };
        this.zeeIdx = index;
      }
    } else {
      if (low < this.zee2.price) {
        this.zee2 = { time, price: low };
        this.zee = { time, price: high };
        this.zee2Idx = index;
        this.zeeIdx = index;
      }
      if (high > this.zee.price) {
        this.zee = { time, price: high };
        this.zeeIdx = index;
      }
    }

    this.prevDirection = direction;
    this.prevExprHigh = exprHigh;
    this.prevExprLow = exprLow;
  }

  private barSinceTrue(history: boolean[]): number {
    if (history.length === 0) return 0;
    const last = history.length - 1;
    for (let i = last; i >= 0; i--) {
      if (history[i]) {
        return last - i;
      }
    }
    return last + 1; // never true in history
  }

  getState(): DirectionalPivotValue {
    return {
      direction: this.prevDirection,
      zee1: this.zee1,
      zee2: this.zee2,
      zee2Index: this.zee2Idx,
    };
  }
}
