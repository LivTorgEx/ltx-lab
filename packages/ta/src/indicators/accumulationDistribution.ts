import type { VolumeBar } from "../candle";

/**
 * Money flow volume of `ta.accdist`: ((2 × close − low − high) /
 * (high − low)) × volume, 0 on a bar without range.
 */
export function moneyFlowVolume(bar: VolumeBar): number {
  if (bar.high === bar.low) {
    return 0;
  }
  return (
    ((2 * bar.close - bar.low - bar.high) / (bar.high - bar.low)) *
    (bar.volume ?? 0)
  );
}

/** Accumulation/distribution: the running sum of the money flow volume. */
export class AccumulationDistribution {
  private total = 0;

  next(bar: VolumeBar): number {
    this.total += moneyFlowVolume(bar);
    return this.total;
  }
}
