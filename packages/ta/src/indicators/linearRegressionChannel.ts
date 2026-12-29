export type LinearRegressionChannelBand = {
  /** Use multiplier × standard deviation; else the largest high / low excursion. */
  useDeviation: boolean;
  multiplier: number;
};

export type LinearRegressionChannelInput = {
  /** Source, high and low of the last bars, newest first. */
  source: readonly number[];
  high: readonly number[];
  low: readonly number[];
  length: number;
  upper: LinearRegressionChannelBand;
  lower: LinearRegressionChannelBand;
};

export type LinearRegressionChannelOutput = {
  /** Regression line at the oldest and at the newest bar of the window. */
  startPrice: number;
  endPrice: number;
  upperStartPrice: number;
  upperEndPrice: number;
  lowerStartPrice: number;
  lowerEndPrice: number;
  pearsonR: number;
};

/**
 * Linear regression channel over the last `length` bars (TradingView's
 * `calcSlope` / `calcDev`): the least-squares line of the source, bands at
 * ± multiplier × the standard deviation of the residuals (or at the largest
 * high / low excursion from the line) and Pearson's R. Fewer bars than
 * `length`, or a length of 1, give `undefined`.
 */
export function linearRegressionChannel(
  input: LinearRegressionChannelInput
): LinearRegressionChannelOutput | undefined {
  const { source, high, low, length } = input;
  if (length <= 1 || source.length < length) {
    return undefined;
  }
  let sumX = 0;
  let sumY = 0;
  let sumXSqr = 0;
  let sumXY = 0;
  for (let i = 0; i < length; i += 1) {
    const value = source[i] ?? 0;
    const per = i + 1;
    sumX += per;
    sumY += value;
    sumXSqr += per * per;
    sumXY += value * per;
  }
  const slope =
    (length * sumXY - sumX * sumY) / (length * sumXSqr - sumX * sumX);
  const average = sumY / length;
  const intercept = average - (slope * sumX) / length + slope;
  const periods = length - 1;
  const middle = intercept + (slope * periods) / 2;
  let upDev = 0;
  let downDev = 0;
  let squares = 0;
  let dsxx = 0;
  let dsyy = 0;
  let dsxy = 0;
  let line = intercept;
  for (let j = 0; j <= periods; j += 1) {
    upDev = Math.max(upDev, (high[j] ?? line) - line);
    downDev = Math.max(downDev, line - (low[j] ?? line));
    const value = source[j] ?? line;
    const dxt = value - average;
    const dyt = line - middle;
    squares += (value - line) * (value - line);
    dsxx += dxt * dxt;
    dsyy += dyt * dyt;
    dsxy += dxt * dyt;
    line += slope;
  }
  const stdDev = Math.sqrt(squares / (periods === 0 ? 1 : periods));
  const pearsonR = dsxx === 0 || dsyy === 0 ? 0 : dsxy / Math.sqrt(dsxx * dsyy);
  const startPrice = intercept + slope * periods;
  const endPrice = intercept;
  const upperShift = input.upper.useDeviation
    ? input.upper.multiplier * stdDev
    : upDev;
  const lowerShift = input.lower.useDeviation
    ? input.lower.multiplier * stdDev
    : downDev;
  return {
    startPrice,
    endPrice,
    upperStartPrice: startPrice + upperShift,
    upperEndPrice: endPrice + upperShift,
    lowerStartPrice: startPrice - lowerShift,
    lowerEndPrice: endPrice - lowerShift,
    pearsonR,
  };
}
