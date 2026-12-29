/**
 * How the distance of the bands from the VWAP is measured.
 *
 * - `standardDeviation`: multiplier × the volume-weighted standard deviation
 *   of the source around the VWAP.
 * - `percentage`: multiplier × 1 % of the VWAP (a multiplier of 1 means 1 %).
 */
export type AnchoredVwapBandsMode = "standardDeviation" | "percentage";

export type AnchoredVwapOptions = {
  bandsMode: AnchoredVwapBandsMode;
  /** One band per multiplier, in this order. */
  multipliers: readonly number[];
};

export type AnchoredVwapBand = {
  /** VWAP + multiplier × band distance. */
  upper: number;
  /** VWAP − multiplier × band distance. */
  lower: number;
};

export type AnchoredVwapOutput = {
  /** Σ(source × volume) / Σ(volume) since the anchor. */
  vwap: number;
  /** √(Σ(volume × source²) / Σ(volume) − VWAP²), never negative. */
  deviation: number;
  /** The bands of the multipliers, in the order of the options. */
  bands: AnchoredVwapBand[];
};

/** Percent of the VWAP per multiplier unit in the `percentage` mode. */
const PERCENT = 0.01;

/**
 * Volume-weighted average price from the anchor bar on, with bands.
 *
 * Feed the source value (for example hlc3) and the volume of every bar from
 * the anchor bar to the last bar, in time order. While no volume has been
 * seen the VWAP is undefined.
 *
 * The deviation is the population standard deviation of the source weighted
 * by volume, the bands' measure of TradingView's VWAP. It is updated with
 * West's weighted incremental algorithm, which gives the same value as
 * Σ(volume × source²) / Σ(volume) − VWAP² without that formula's loss of
 * precision on large prices.
 */
export class AnchoredVwap {
  private readonly bandsMode: AnchoredVwapBandsMode;
  private readonly multipliers: readonly number[];
  private sumVolume = 0;
  private sumSourceVolume = 0;
  private mean = 0;
  /** Σ volume × (source − mean)², updated incrementally. */
  private weightedSquares = 0;

  constructor(options: AnchoredVwapOptions) {
    this.bandsMode = options.bandsMode;
    this.multipliers = options.multipliers;
  }

  next(source: number, volume: number): AnchoredVwapOutput | undefined {
    if (volume > 0) {
      this.sumVolume += volume;
      this.sumSourceVolume += source * volume;
      const previousMean = this.mean;
      this.mean += (volume / this.sumVolume) * (source - previousMean);
      this.weightedSquares +=
        volume * (source - previousMean) * (source - this.mean);
    }
    if (this.sumVolume <= 0) {
      return undefined;
    }

    const vwap = this.sumSourceVolume / this.sumVolume;
    const variance = this.weightedSquares / this.sumVolume;
    const deviation = variance > 0 ? Math.sqrt(variance) : 0;
    const distance = this.bandDistance(vwap, deviation);

    return {
      vwap,
      deviation,
      bands: this.multipliers.map((multiplier) => ({
        upper: vwap + distance * multiplier,
        lower: vwap - distance * multiplier,
      })),
    };
  }

  private bandDistance(vwap: number, deviation: number): number {
    switch (this.bandsMode) {
      case "standardDeviation":
        return deviation;
      case "percentage":
        return vwap * PERCENT;
      default: {
        const unhandled: never = this.bandsMode;
        throw new Error(`Unhandled bands mode: ${String(unhandled)}`);
      }
    }
  }
}
