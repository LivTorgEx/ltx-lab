import { RollingWindow } from "./rollingWindow";

export type FisherTransformOutput = {
  fisher: number | undefined;
  /** The previous bar's Fisher value. */
  trigger: number | undefined;
};

const clamp = (value: number) =>
  value > 0.99 ? 0.999 : value < -0.99 ? -0.999 : value;

/**
 * Fisher transform of hl2 over `length` bars:
 *
 * value = clamp(0.66 × ((hl2 − lowest) / (highest − lowest) − 0.5) + 0.67 × value[1])
 * fisher = 0.5 × ln((1 + value) / (1 − value)) + 0.5 × fisher[1]
 *
 * where clamp keeps the value inside ±0.999 and a missing previous value
 * counts as 0.
 */
export class FisherTransform {
  private readonly window: RollingWindow;
  private value: number | undefined;
  private fisher: number | undefined;

  constructor(length: number) {
    this.window = new RollingWindow(length);
  }

  next(hl2: number): FisherTransformOutput {
    this.window.push(hl2);
    const highest = this.window.highest();
    const lowest = this.window.lowest();
    const trigger = this.fisher;
    if (highest === undefined || lowest === undefined || highest === lowest) {
      this.value = undefined;
      this.fisher = undefined;
      return { fisher: undefined, trigger };
    }
    const value = clamp(
      0.66 * ((hl2 - lowest) / (highest - lowest) - 0.5) +
        0.67 * (this.value ?? 0)
    );
    const fisher =
      0.5 * Math.log((1 + value) / (1 - value)) + 0.5 * (this.fisher ?? 0);
    this.value = value;
    this.fisher = fisher;
    return { fisher, trigger };
  }
}
