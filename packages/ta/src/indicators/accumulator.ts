/** Rolling sum of the last `period` inputs. */
export class Accumulator {
  private readonly period: number;
  private readonly deque: number[];
  private index = 0;
  private acc = 0;

  constructor(period: number) {
    this.period = period;
    this.deque = new Array<number>(period).fill(0);
  }

  next(input: number): number {
    this.acc += input;

    const popped = this.deque[this.index] ?? 0;
    this.acc -= popped;

    this.deque[this.index] = input;
    this.index = this.index + 1 < this.period ? this.index + 1 : 0;

    return this.acc;
  }
}
