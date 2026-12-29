/**
 * The simulated bars as result columns (`BacktestResult.candles`): the bars
 * the run used, oldest first, so a chart can replay them.
 */
import type { BacktestCandles } from "../result";
import type { ScheduledBar } from "./schedule";

/** The candles of `bars` as columns; a missing taker split is NaN. */
export function candleColumns(bars: readonly ScheduledBar[]): BacktestCandles {
  const count = bars.length;
  const columns: BacktestCandles = {
    timestamp: new Float64Array(count),
    open: new Float64Array(count),
    high: new Float64Array(count),
    low: new Float64Array(count),
    close: new Float64Array(count),
    volume: new Float64Array(count),
    qty_buy: new Float64Array(count),
    qty_sell: new Float64Array(count),
  };
  for (const [index, { candle }] of bars.entries()) {
    columns.timestamp[index] = candle.timestamp;
    columns.open[index] = candle.open;
    columns.high[index] = candle.high;
    columns.low[index] = candle.low;
    columns.close[index] = candle.close;
    columns.volume[index] = candle.volume;
    columns.qty_buy[index] = candle.qty_buy ?? Number.NaN;
    columns.qty_sell[index] = candle.qty_sell ?? Number.NaN;
  }
  return columns;
}
