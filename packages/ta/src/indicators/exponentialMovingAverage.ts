/**
 * Exponential moving average: k = 2 / (period + 1), seeded with the first
 * input.
 */
export class ExponentialMovingAverage {
  private readonly k: number;
  private current = 0;
  private isNew = true;

  constructor(period: number) {
    this.k = 2.0 / (period + 1);
  }

  next(input: number): number {
    if (this.isNew) {
      this.isNew = false;
      this.current = input;
    } else {
      this.current = this.k * input + (1.0 - this.k) * this.current;
    }
    return this.current;
  }
}
