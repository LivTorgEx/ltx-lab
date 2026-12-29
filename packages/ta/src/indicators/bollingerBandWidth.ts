import { RollingWindow, pushDefined } from "./rollingWindow";

export type BollingerBandWidthOutput = {
  bbw: number | undefined;
  /** Highest BBW of the last `expansionLength` values. */
  highestExpansion: number | undefined;
  /** Lowest BBW of the last `contractionLength` values. */
  lowestContraction: number | undefined;
};

/**
 * Bollinger BandWidth: 100 × (upper − lower) / basis for the bands
 * SMA ± multiplier × stdev, with its highest expansion and lowest
 * contraction.
 */
export class BollingerBandWidth {
  private readonly window: RollingWindow;
  private readonly expansions: RollingWindow;
  private readonly contractions: RollingWindow;
  private readonly multiplier: number;

  constructor(
    length: number,
    multiplier: number,
    expansionLength: number,
    contractionLength: number
  ) {
    this.window = new RollingWindow(length);
    this.expansions = new RollingWindow(expansionLength);
    this.contractions = new RollingWindow(contractionLength);
    this.multiplier = multiplier;
  }

  next(value: number): BollingerBandWidthOutput {
    this.window.push(value);
    const basis = this.window.mean();
    const stdev = this.window.stdev();
    const bbw =
      basis === undefined || stdev === undefined || basis === 0
        ? undefined
        : (100 * 2 * this.multiplier * stdev) / basis;
    pushDefined(this.expansions, bbw);
    pushDefined(this.contractions, bbw);
    return {
      bbw,
      highestExpansion:
        bbw === undefined ? undefined : this.expansions.highest(),
      lowestContraction:
        bbw === undefined ? undefined : this.contractions.lowest(),
    };
  }
}
