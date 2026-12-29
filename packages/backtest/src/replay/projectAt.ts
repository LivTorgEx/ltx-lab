/**
 * A run result as it stood at a bar (bar replay with no look-ahead).
 *
 * `projectBacktestResultAt(result, cursor)` keeps what the run had produced
 * once the bar that opens at or before `cursor` (ms) closed:
 * - The bars, equity and open-position columns end with that bar.
 * - An order, position, fill or marker appears only when its `bar_time` is at
 *   or before the cursor.
 * - An order that ended (filled or cancelled) in a later bar is still
 *   working: status `new`, nothing filled, no fee and no realized PnL.
 * - A position closed in a later bar is open: its fills end at the cursor and
 *   its figures (profit, fee, extremes, notionals) are those of the cursor
 *   bar's close.
 * - A marker whose repeats go on after the cursor is its first occurrence.
 * - The hourly PnL rows are rebuilt from the equity columns up to the cursor
 *   bar; the summary holds the totals at its close.
 * - `end` is the cursor bar's close; nothing is drawn after it.
 * - Indicators (configurations) and diagnostics (notes of the whole run) stay.
 * With the cursor at or after the last bar the result itself comes back (the
 * end closes included); items that do not change keep their identity.
 *
 * The function is pure; lists are cut by binary search on their `bar_time`
 * order (`result.ts`).
 */
import { qualityTimeframe } from "../protocol";
import { PnlTracker } from "../sim/pnl";
import type {
  BacktestCandles,
  BacktestColumn,
  BacktestEquity,
  BacktestMarker,
  BacktestOpenPositionSeries,
  BacktestOpenPositions,
  BacktestOrder,
  BacktestPnlRow,
  BacktestPosition,
  BacktestResult,
  BacktestSummary,
} from "../result";

/** How many of `items`, ascending by `value`, have a value at or before `limit`. */
function countUpTo<T>(
  items: ArrayLike<T>,
  value: (item: T) => number,
  limit: number
): number {
  let low = 0;
  let high = items.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    const item = items[middle];
    if (item !== undefined && value(item) <= limit) {
      low = middle + 1;
    } else {
      high = middle;
    }
  }
  return low;
}

function barTime(item: { readonly bar_time: number }): number {
  return item.bar_time;
}

/** Entry `index` of `column`; NaN outside it. */
function entry(column: BacktestColumn, index: number): number {
  return column[index] ?? Number.NaN;
}

function cutCandles(candles: BacktestCandles, count: number): BacktestCandles {
  return {
    timestamp: candles.timestamp.subarray(0, count),
    open: candles.open.subarray(0, count),
    high: candles.high.subarray(0, count),
    low: candles.low.subarray(0, count),
    close: candles.close.subarray(0, count),
    volume: candles.volume.subarray(0, count),
    qty_buy: candles.qty_buy.subarray(0, count),
    qty_sell: candles.qty_sell.subarray(0, count),
  };
}

function cutEquity(equity: BacktestEquity, count: number): BacktestEquity {
  return {
    pnl: equity.pnl.subarray(0, count),
    profit: equity.profit.subarray(0, count),
    fee: equity.fee.subarray(0, count),
    volume: equity.volume.subarray(0, count),
    long_pnl: equity.long_pnl.subarray(0, count),
    short_pnl: equity.short_pnl.subarray(0, count),
    min_pnl: equity.min_pnl.subarray(0, count),
    max_pnl: equity.max_pnl.subarray(0, count),
  };
}

function cutSeries(
  series: BacktestOpenPositionSeries,
  count: number
): BacktestOpenPositionSeries {
  return {
    total_profit: series.total_profit.subarray(0, count),
    fee: series.fee.subarray(0, count),
    max_profit: series.max_profit.subarray(0, count),
    max_loss: series.max_loss.subarray(0, count),
    open_notional: series.open_notional.subarray(0, count),
    max_notional: series.max_notional.subarray(0, count),
    min_notional: series.min_notional.subarray(0, count),
  };
}

function cutOpenPositions(
  positions: BacktestOpenPositions,
  count: number
): BacktestOpenPositions {
  return {
    long: cutSeries(positions.long, count),
    short: cutSeries(positions.short, count),
  };
}

/** The order at the cursor: still working when it ended in a later bar. */
function orderAt(order: BacktestOrder, cursor: number): BacktestOrder {
  if (order.ended_bar_time === null || order.ended_bar_time <= cursor) {
    return order;
  }
  return {
    ...order,
    filled_qty: 0,
    ended_at: null,
    status: "new",
    fee: null,
    realized_pnl: null,
    ended_bar_time: null,
  };
}

/**
 * The position at the cursor: as it is when it closed by then, otherwise
 * open with its fills up to the cursor and the figures of bar `index`.
 */
function positionAt(
  position: BacktestPosition,
  cursor: number,
  open: BacktestOpenPositions,
  index: number
): BacktestPosition {
  if (position.closed_bar_time !== null && position.closed_bar_time <= cursor) {
    return position;
  }
  const series = open[position.side];
  return {
    ...position,
    total_profit: entry(series.total_profit, index),
    fee: entry(series.fee, index),
    max_profit: entry(series.max_profit, index),
    max_loss: entry(series.max_loss, index),
    open_notional: entry(series.open_notional, index),
    max_notional: entry(series.max_notional, index),
    min_notional: entry(series.min_notional, index),
    orders: position.orders.slice(
      0,
      countUpTo(position.orders, barTime, cursor)
    ),
    closed_bar_time: null,
  };
}

/** The marker at the cursor: its first occurrence when it repeats later. */
function markerAt(marker: BacktestMarker, cursor: number): BacktestMarker {
  if (marker.last_bar_time <= cursor) {
    return marker;
  }
  return {
    ...marker,
    count: 1,
    last_time: marker.time,
    last_bar_time: marker.bar_time,
  };
}

/** The hourly PnL rows of the first `count` bar closes. */
function pnlRowsUpTo(
  result: BacktestResult,
  count: number,
  duration: number
): BacktestPnlRow[] {
  const { candles, equity } = result;
  const tracker = new PnlTracker();
  for (let index = 0; index < count; index += 1) {
    tracker.sample(entry(candles.timestamp, index) + duration, {
      pnl: entry(equity.pnl, index),
      profit: entry(equity.profit, index),
      fee: entry(equity.fee, index),
      volume: entry(equity.volume, index),
      longPnl: entry(equity.long_pnl, index),
      shortPnl: entry(equity.short_pnl, index),
    });
  }
  return tracker.rows();
}

/** The summary with the totals at the close of bar `index` (none before the first). */
function summaryAt(
  summary: BacktestSummary,
  equity: BacktestEquity,
  index: number
): BacktestSummary {
  if (index < 0) {
    return { ...summary, profit: 0, fee: 0, volume: 0 };
  }
  return {
    ...summary,
    profit: entry(equity.profit, index),
    fee: entry(equity.fee, index),
    volume: entry(equity.volume, index),
  };
}

/** `result` as it stood once the bar at or before `cursor` (ms) closed. */
export function projectBacktestResultAt(
  result: BacktestResult,
  cursor: number
): BacktestResult {
  const count = countUpTo(result.candles.timestamp, (time) => time, cursor);
  if (count === result.candles.timestamp.length) {
    return result;
  }
  const duration = qualityTimeframe(result.quality) * 1000;
  const last = count - 1;
  const openPositions = result.open_positions;
  return {
    ...result,
    end:
      last < 0
        ? result.start
        : Math.min(
            result.end,
            entry(result.candles.timestamp, last) + duration
          ),
    orders: result.orders
      .slice(0, countUpTo(result.orders, barTime, cursor))
      .map((order) => orderAt(order, cursor)),
    positions: result.positions
      .slice(0, countUpTo(result.positions, barTime, cursor))
      .map((position) => positionAt(position, cursor, openPositions, last)),
    pnl: pnlRowsUpTo(result, count, duration),
    markers: result.markers
      .slice(0, countUpTo(result.markers, barTime, cursor))
      .map((marker) => markerAt(marker, cursor)),
    summary: summaryAt(result.summary, result.equity, last),
    candles: cutCandles(result.candles, count),
    equity: cutEquity(result.equity, count),
    open_positions: cutOpenPositions(openPositions, count),
  };
}
