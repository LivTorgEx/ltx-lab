import type { HighBar, LowBar } from "../candle";

export type PivotPointsHighLowOutput = {
  /** A pivot high confirmed on this bar: its value and bars back to it. */
  high: { value: number; barsBack: number } | undefined;
  low: { value: number; barsBack: number } | undefined;
};

/**
 * `ta.pivothigh(left, right)` / `ta.pivotlow(left, right)`: a bar whose
 * high (low) is strictly above (below) the `left` bars before it and the
 * `right` bars after it, reported `right` bars later.
 */
export class PivotPointsHighLow {
  private readonly highLeft: number;
  private readonly highRight: number;
  private readonly lowLeft: number;
  private readonly lowRight: number;
  private readonly highs: number[] = [];
  private readonly lows: number[] = [];

  constructor(
    highLeft: number,
    highRight: number,
    lowLeft: number,
    lowRight: number
  ) {
    this.highLeft = highLeft;
    this.highRight = highRight;
    this.lowLeft = lowLeft;
    this.lowRight = lowRight;
  }

  next(bar: HighBar & LowBar): PivotPointsHighLowOutput {
    this.highs.unshift(bar.high);
    this.lows.unshift(bar.low);
    const keep = Math.max(
      this.highLeft + this.highRight,
      this.lowLeft + this.lowRight
    );
    this.highs.length = Math.min(this.highs.length, keep + 1);
    this.lows.length = Math.min(this.lows.length, keep + 1);
    return {
      high: pivot(this.highs, this.highLeft, this.highRight, 1),
      low: pivot(this.lows, this.lowLeft, this.lowRight, -1),
    };
  }
}

function pivot(
  newestFirst: readonly number[],
  left: number,
  right: number,
  direction: 1 | -1
): { value: number; barsBack: number } | undefined {
  const candidate = newestFirst[right];
  if (candidate === undefined || newestFirst.length < left + right + 1) {
    return undefined;
  }
  for (let offset = 0; offset <= left + right; offset += 1) {
    const value = newestFirst[offset];
    if (
      offset !== right &&
      (value === undefined || direction * (value - candidate) >= 0)
    ) {
      return undefined;
    }
  }
  return { value: candidate, barsBack: right };
}
