import type { PriceBar } from "../candle";

/** A zig-zag pivot: its price, its bar index and whether it is a high. */
export class ZigZagPoint {
  price: number;
  index: number;
  isHigh: boolean;

  constructor(price: number, index: number, isHigh: boolean) {
    this.price = price;
    this.index = index;
    this.isHigh = isHigh;
  }

  isMorePrice(point: ZigZagPoint, prevPoint: ZigZagPoint): boolean {
    const m = this.isHigh ? 1 : -1;
    return point.price * m > prevPoint.price * m;
  }
}

/**
 * Zig-zag pivots: a high/low pivot is confirmed after `depth / 2` bars, and a
 * new leg needs a move of at least `deviationThreshold` percent.
 */
export class ZigZag {
  private readonly deviationThreshold: number;
  private readonly depth: number;
  private readonly highPrices: number[] = [];
  private readonly lowPrices: number[] = [];
  private index = 0;
  lastPoint: ZigZagPoint | undefined;
  points: ZigZagPoint[] = [];
  endPoint: ZigZagPoint | undefined;

  constructor(deviationThreshold: number, depth: number) {
    this.deviationThreshold = deviationThreshold;
    this.depth = depth;
  }

  private findPivotPoint(
    prices: number[],
    isHigh: boolean
  ): ZigZagPoint | undefined {
    const length = Math.max(2, Math.floor(this.depth / 2));
    const pivotPrice = prices[prices.length - length];
    // Only a depth below 2 can leave the pivot slot outside the history.
    if (pivotPrice === undefined) {
      return undefined;
    }
    // A missing slot never beats the pivot.
    const beats = (price: number | undefined): boolean =>
      price !== undefined && (isHigh ? price > pivotPrice : price < pivotPrice);
    let isFound = true;

    for (let i = 0; i < length - 1; i++) {
      if (beats(prices[prices.length - i])) {
        isFound = false;
        break;
      }
    }

    for (let i = length; i < length * 2; i++) {
      if (beats(prices[prices.length - i])) {
        isFound = false;
        break;
      }
    }

    if (isFound) {
      return new ZigZagPoint(pivotPrice, this.index - length + 1, isHigh);
    }

    return undefined;
  }

  private newPivotPointFound(isHigh: boolean, point: ZigZagPoint): boolean {
    if (!this.lastPoint) {
      this.lastPoint = point;
      return true;
    }

    if (this.lastPoint.isHigh === isHigh) {
      if (this.endPoint && this.lastPoint.isMorePrice(point, this.endPoint)) {
        this.updatePoint(point);
        return false;
      }
    } else {
      const dev = this.calculateDeviation(this.lastPoint.price, point.price);
      if (
        (!this.lastPoint.isHigh && dev >= this.deviationThreshold) ||
        (this.lastPoint.isHigh && dev <= -this.deviationThreshold)
      ) {
        this.points.push(this.lastPoint);
        this.lastPoint = point;
        return true;
      }
    }

    return false;
  }

  private tryFindPivot(prices: number[], isHigh: boolean): boolean {
    const newPoint = this.findPivotPoint(prices, isHigh);

    return newPoint ? this.newPivotPointFound(isHigh, newPoint) : false;
  }

  private calculateDeviation(base: number, value: number): number {
    return (100 * (value - base)) / Math.abs(base);
  }

  private updatePoint(newPoint: ZigZagPoint): void {
    let lastPoint = this.lastPoint ?? newPoint;

    if (lastPoint.isHigh !== newPoint.isHigh) {
      lastPoint = newPoint;
    }

    if (
      (lastPoint.isHigh && lastPoint.price < newPoint.price) ||
      (!lastPoint.isHigh && lastPoint.price > newPoint.price)
    ) {
      lastPoint = newPoint;
    }

    this.lastPoint = lastPoint;
  }

  next(input: PriceBar): ZigZagPoint | undefined {
    this.highPrices.push(input.high);
    this.lowPrices.push(input.low);

    if (this.highPrices.length < this.depth) {
      this.index += 1;
      return undefined;
    }

    const lastPoint = this.lastPoint;
    const somethingChanged =
      this.tryFindPivot(this.highPrices, true) ||
      this.tryFindPivot(this.lowPrices, false);

    // The chart wrote `this.lastPoint?.isHigh || true`, which is always true.
    this.endPoint = new ZigZagPoint(input.close, this.index, true);

    this.index += 1;

    if (somethingChanged && lastPoint) {
      return lastPoint;
    }

    return undefined;
  }

  getPoints(): ZigZagPoint[] {
    return this.points;
  }
}
