/**
 * Relative (Wilder) moving average: k = 1 / period, seeded with the first
 * input.
 */
export class RelativeMovingAverage {
  private readonly k: number;
  private current = 0;
  private isNew = true;

  constructor(period: number) {
    this.k = 1 / period;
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
