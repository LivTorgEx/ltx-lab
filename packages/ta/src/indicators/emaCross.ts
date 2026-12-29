import type { CloseBar } from "../candle";
import { ExponentialMovingAverage } from "./exponentialMovingAverage";

export type EmaCrossDirection = "long" | "short" | "both";

export type EmaCrossOutput = {
  emaFast: number;
  emaSlow: number;
  /** The close of a bar on which the fast/slow order flipped. */
  cross?: number;
};

/**
 * Fast and slow EMA of the close. `cross` marks the bars where the trend
 * flips (fast above or equal → long, below → short); the first bar always
 * counts as a flip.
 */
export class EmaCross {
  private readonly emaFast: ExponentialMovingAverage;
  private readonly emaSlow: ExponentialMovingAverage;
  private direction: EmaCrossDirection = "both";

  constructor(periodFast: number, periodSlow: number) {
    this.emaFast = new ExponentialMovingAverage(periodFast);
    this.emaSlow = new ExponentialMovingAverage(periodSlow);
  }

  /** Bound arrow property, so it can be passed to `Array.map` directly. */
  next = (input: CloseBar): EmaCrossOutput => {
    const emaFast = this.emaFast.next(input.close);
    const emaSlow = this.emaSlow.next(input.close);

    const direction: EmaCrossDirection = emaSlow > emaFast ? "short" : "long";
    let isChanged = false;

    if (this.direction !== direction) {
      this.direction = direction;
      isChanged = true;
    }

    return {
      emaFast,
      emaSlow,
      cross: isChanged ? input.close : undefined,
    };
  };
}
