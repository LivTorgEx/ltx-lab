import { RollingWindow, pearsonCorrelation } from "./rollingWindow";

/**
 * Correlation coefficient: the Pearson correlation of two series over
 * `length` bars (`ta.correlation`); a bar where the other series has no
 * value gives `undefined`.
 */
export class CorrelationCoefficient {
  private readonly xs: RollingWindow;
  private readonly ys: RollingWindow;

  constructor(length: number) {
    this.xs = new RollingWindow(length);
    this.ys = new RollingWindow(length);
  }

  next(value: number, other: number | undefined): number | undefined {
    if (other === undefined) {
      return undefined;
    }
    this.xs.push(value);
    this.ys.push(other);
    if (!this.xs.full) {
      return undefined;
    }
    return pearsonCorrelation(this.xs.toArray(), this.ys.toArray());
  }
}
