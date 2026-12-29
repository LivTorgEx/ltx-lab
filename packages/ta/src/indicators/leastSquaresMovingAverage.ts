import type { CloseBar } from "../candle";
import { LinearRegression } from "./linearRegression";

/** Least squares moving average of the close (linear regression end point). */
export class LeastSquaresMovingAverage {
  private readonly regression: LinearRegression;

  constructor(period: number) {
    this.regression = new LinearRegression(period);
  }

  next(input: number | CloseBar): number | undefined {
    const value = typeof input === "number" ? input : input.close;

    return this.regression.next(value);
  }
}
