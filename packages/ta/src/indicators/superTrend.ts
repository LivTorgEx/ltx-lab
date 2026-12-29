import type { PriceBar } from "../candle";
import { AverageTrueRange } from "./averageTrueRange";

export type SuperTrendDirection = "long" | "short" | "both";

/** SuperTrend line from the ATR (RMA) bands around the bar midpoint. */
export class SuperTrend {
  private readonly multiplier: number;
  private readonly atr: AverageTrueRange;
  private superTrend: number | undefined;
  private direction: SuperTrendDirection = "both";

  constructor(period: number, multiplier: number) {
    this.multiplier = multiplier;
    this.atr = new AverageTrueRange(period);
  }

  next(input: PriceBar): number {
    const atrValue = this.atr.next(input);

    const midLine = (input.high + input.low) / 2;
    const upperBand = midLine + this.multiplier * atrValue;
    const lowerBand = midLine - this.multiplier * atrValue;

    let superTrend: number;
    if (this.superTrend === undefined) {
      superTrend = lowerBand;
      this.direction = "long";
    } else if (input.close > this.superTrend) {
      if (this.direction === "long") {
        superTrend = Math.max(lowerBand, this.superTrend);
      } else {
        this.direction = "long";
        superTrend = lowerBand;
      }
    } else {
      if (this.direction === "short") {
        superTrend = Math.min(upperBand, this.superTrend);
      } else {
        this.direction = "short";
        superTrend = upperBand;
      }
    }

    this.superTrend = superTrend;
    return superTrend;
  }
}
