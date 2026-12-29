/** Last `period` inputs, newest first. */
export class Stack {
  private readonly period: number;
  private readonly deque: number[] = [];

  constructor(period: number) {
    this.period = period;
  }

  get(idx: number): number | undefined {
    return this.deque[idx];
  }

  /** Value at `idx`, or `defaultValue`, or 0 (any falsy value falls through). */
  nz(idx: number, defaultValue?: number): number {
    return this.deque[idx] || defaultValue || 0;
  }

  next(input: number): void {
    this.deque.unshift(input);

    if (this.deque.length > this.period) {
      this.deque.pop();
    }
  }
}
