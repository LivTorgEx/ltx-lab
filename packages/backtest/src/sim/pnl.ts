/**
 * Run PnL over time and run totals (server backtest `trade.rs`
 * `push_chart_row`, `update_hourly_pnl_extrema` and `finish_backtest_run`).
 *
 * - One row per UTC hour. A sample at time `t` belongs to the hour
 *   `floor(t / 1h) · 1h`; the runner samples at every bar close, so a bar
 *   that closes exactly on the hour starts the next row.
 * - A row holds cumulative values at its last sample: `pnl` is the net PnL
 *   (realized gross PnL − fees, plus the unrealized PnL of open positions at
 *   the sample price), `fee` and `volume` include open positions, and
 *   `long_pnl` / `short_pnl` split `pnl` by side.
 * - `min_pnl` / `max_pnl` are the extremes of the samples of that hour only.
 * - Funding is not modelled: `funding_fee` is always 0.
 */
import type { BacktestPnlRow, BacktestSummary } from "../result";

/** One UTC hour in milliseconds. */
export const PNL_BUCKET_MS = 3_600_000;

/** The UTC hour a time belongs to (Euclidean floor, also before 1970). */
export function pnlBucket(time: number): number {
  return Math.floor(time / PNL_BUCKET_MS) * PNL_BUCKET_MS;
}

/** Cumulative account values at one price (closed plus open positions). */
export type AccountTotals = {
  /** Net PnL: realized gross − fees + unrealized. */
  readonly pnl: number;
  /** Gross realized PnL of every position, open or closed. */
  readonly profit: number;
  /** Fees paid. */
  readonly fee: number;
  /** Traded notional of entries and exits. */
  readonly volume: number;
  readonly longPnl: number;
  readonly shortPnl: number;
};

/** The lowest and highest net PnL over a stretch of the run (one bar). */
export type PnlRange = {
  min: number;
  max: number;
};

/** Widens `range` to `pnl`; without a range, the range of `pnl` alone. */
export function widenPnlRange(range: PnlRange | null, pnl: number): PnlRange {
  if (range === null) {
    return { min: pnl, max: pnl };
  }
  range.min = Math.min(range.min, pnl);
  range.max = Math.max(range.max, pnl);
  return range;
}

/** Realized totals of all positions (server `backtest_run` columns). */
export type RunTotals = {
  /** Gross realized PnL. */
  readonly profit: number;
  readonly fee: number;
  readonly volume: number;
};

/**
 * The hour extremes after a sample of `pnl` (server
 * `update_hourly_pnl_extrema`): kept from `previous` when it is the same
 * hour, reset to `pnl` otherwise.
 */
export function hourlyExtrema(
  previous: Pick<BacktestPnlRow, "time" | "min_pnl" | "max_pnl"> | undefined,
  hour: number,
  pnl: number
): { readonly min: number; readonly max: number } {
  if (previous === undefined || previous.time !== hour) {
    return { min: pnl, max: pnl };
  }
  return {
    min: Math.min(previous.min_pnl, pnl),
    max: Math.max(previous.max_pnl, pnl),
  };
}

/** The hourly PnL rows of a run. */
export class PnlTracker {
  private readonly hourly: BacktestPnlRow[] = [];

  /**
   * Records the account at `time`: replaces the row of that hour when it is
   * the latest row, and starts a new row otherwise.
   */
  sample(time: number, totals: AccountTotals): BacktestPnlRow {
    const hour = pnlBucket(time);
    const last = this.hourly[this.hourly.length - 1];
    const { min, max } = hourlyExtrema(last, hour, totals.pnl);
    const row: BacktestPnlRow = {
      time: hour,
      pnl: totals.pnl,
      min_pnl: min,
      max_pnl: max,
      fee: totals.fee,
      funding_fee: 0,
      volume: totals.volume,
      long_pnl: totals.longPnl,
      short_pnl: totals.shortPnl,
    };
    if (last !== undefined && last.time === hour) {
      this.hourly[this.hourly.length - 1] = row;
    } else {
      this.hourly.push(row);
    }
    return row;
  }

  /** Copies of the rows in time order. */
  rows(): BacktestPnlRow[] {
    return this.hourly.map((row) => ({ ...row }));
  }
}

/**
 * The result summary. `profit` is gross; the net result is
 * `profit - fee`, as in the server run views.
 */
export function runSummary(
  margin: number,
  leverage: number,
  totals: RunTotals
): BacktestSummary {
  return {
    margin,
    margin_leverage: leverage,
    profit: totals.profit,
    fee: totals.fee,
    volume: totals.volume,
  };
}
