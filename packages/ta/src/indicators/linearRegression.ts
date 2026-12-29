/**
 * Least-squares line over the last `period` values, evaluated at the newest
 * point. `undefined` until the window is full.
 */
export class LinearRegression {
  private readonly period: number;
  private readonly window: number[] = [];

  constructor(period: number) {
    this.period = period;
  }

  calculate(): number {
    const n = this.window.length;
    const meanX = (n - 1.0) / 2.0;
    const meanY = this.window.reduce((a, b) => a + b, 0) / n;

    let numerator = 0.0;
    let denominator = 0.0;

    this.window.forEach((y, x) => {
      numerator += (x - meanX) * (y - meanY);
      denominator += Math.pow(x - meanX, 2);
    });

    const slope = numerator / denominator;
    const intercept = meanY - slope * meanX;
    const lastX = n - 1.0;

    return intercept + slope * lastX;
  }

  next(value: number): number | undefined {
    if (this.window.length === this.period) {
      this.window.shift();
    }
    this.window.push(value);

    if (this.window.length === this.period) {
      return this.calculate();
    }
    return undefined;
  }
}
