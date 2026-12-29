/**
 * Max run-up and max drawdown on the close-to-close equity of a browser
 * result: 0 at the run start, the net PnL at every bar close (`equity.pnl`,
 * open positions valued at the close), then the run's net PnL after the end
 * closes (`summary.profit − summary.fee`). Intrabar extremes are not in the
 * result, so these are TradingView's "(close-to-close)" figures.
 */
import type { BacktestResult } from "../result";
import { capitalShare } from "./trades";

/** A run-up or drawdown: its size and its share of the initial capital. */
export type BacktestEquityExtreme = {
  /** Quote currency, never negative. */
  amount: number;
  /** `amount / initial capital`; null without capital. */
  capitalFraction: number | null;
};

/** The close-to-close equity points of `result` (net PnL, not capital). */
export function closeToCloseEquity(
  result: Pick<BacktestResult, "equity" | "summary">
): number[] {
  return [
    0,
    ...Array.from(result.equity.pnl),
    result.summary.profit - result.summary.fee,
  ];
}

/** The largest rise from a low and the largest fall from a high, both close-to-close. */
export function closeToCloseExtremes(
  result: Pick<BacktestResult, "equity" | "summary">
): { maxRunUp: BacktestEquityExtreme; maxDrawdown: BacktestEquityExtreme } {
  let low = Number.POSITIVE_INFINITY;
  let high = Number.NEGATIVE_INFINITY;
  let runUp = 0;
  let drawdown = 0;
  for (const point of closeToCloseEquity(result)) {
    if (Number.isNaN(point)) {
      continue;
    }
    low = Math.min(low, point);
    high = Math.max(high, point);
    runUp = Math.max(runUp, point - low);
    drawdown = Math.max(drawdown, high - point);
  }
  const capital = result.summary.margin;
  return {
    maxRunUp: { amount: runUp, capitalFraction: capitalShare(runUp, capital) },
    maxDrawdown: {
      amount: drawdown,
      capitalFraction: capitalShare(drawdown, capital),
    },
  };
}
