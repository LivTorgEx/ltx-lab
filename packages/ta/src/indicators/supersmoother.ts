import { Stack } from "./stack";

/**
 * Ehlers 2-pole super smoother. While the smoother history is empty (or 0)
 * it falls back to the previous source values, then to 0.
 */
export class Supersmoother {
  private readonly srcStack: Stack;
  private readonly ssStack: Stack;
  private readonly c1: number;
  private readonly c2: number;
  private readonly c3: number;

  constructor(period: number) {
    this.srcStack = new Stack(2);
    this.ssStack = new Stack(2);

    const a1 = Math.exp((-Math.sqrt(2) * Math.PI) / period);
    const b1 = 2 * a1 * Math.cos((Math.sqrt(2) * Math.PI) / period);
    this.c3 = -Math.pow(a1, 2);
    this.c2 = b1;
    this.c1 = 1 - this.c2 - this.c3;
  }

  next(src: number): number {
    const ss =
      this.c1 * src +
      this.c2 * this.ssStack.nz(0, this.srcStack.get(0)) +
      this.c3 * this.ssStack.nz(1, this.srcStack.get(1));

    this.srcStack.next(src);
    this.ssStack.next(ss);

    return ss;
  }
}
