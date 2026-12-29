/**
 * The memory the bars of a browser result hold: the per-bar series
 * (`candles`, `equity` and `open_positions`) are typed-array columns with one
 * entry per simulated bar, so their byte length is exact. The lists of the
 * result (positions with their fills, markers, PnL rows, diagnostics) are not
 * bars and are not counted.
 */
import type { BacktestColumn, BacktestResult } from "../result";

/** The simulated bars of a result and the bytes their columns hold. */
export type BacktestBarMemory = {
  readonly bars: number;
  readonly bytes: number;
};

function columnBytes(
  columns: Readonly<Record<string, BacktestColumn>>
): number {
  let bytes = 0;
  for (const column of Object.values(columns)) {
    bytes += column.byteLength;
  }
  return bytes;
}

/** The bars of `result` and the bytes of every per-bar column. */
export function backtestBarMemory(
  result: Pick<BacktestResult, "candles" | "equity" | "open_positions">
): BacktestBarMemory {
  const { candles, equity, open_positions: open } = result;
  return {
    bars: candles.timestamp.length,
    bytes:
      columnBytes(candles) +
      columnBytes(equity) +
      columnBytes(open.long) +
      columnBytes(open.short),
  };
}
