import { RollingWindow } from "./rollingWindow";

/**
 * Arnaud Legoux moving average (`ta.alma`): a Gaussian-weighted average of
 * `length` values. The weight peak sits at m = offset × (length − 1) (counted
 * from the oldest value), its width is s = length / sigma.
 */
export class ArnaudLegouxMovingAverage {
  private readonly window: RollingWindow;
  private readonly weights: number[];
  private readonly norm: number;

  constructor(length: number, offset: number, sigma: number) {
    this.window = new RollingWindow(length);
    const size = this.window.length;
    const m = offset * (size - 1);
    const s = size / sigma;
    this.weights = [];
    for (let i = 0; i < size; i += 1) {
      this.weights.push(Math.exp(-((i - m) * (i - m)) / (2 * s * s)));
    }
    this.norm = this.weights.reduce((sum, weight) => sum + weight, 0);
  }

  next(value: number): number | undefined {
    this.window.push(value);
    if (!this.window.full) {
      return undefined;
    }
    const size = this.window.length;
    let total = 0;
    this.weights.forEach((weight, i) => {
      total += (this.window.at(size - 1 - i) ?? 0) * weight;
    });
    return total / this.norm;
  }
}
