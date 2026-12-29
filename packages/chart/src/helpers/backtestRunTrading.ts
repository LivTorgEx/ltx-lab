/**
 * A backtest run's positions and fills in the live trading shapes, so a backtest chart
 * draws them with the live trading layers (`KLineChartTradingOrders`,
 * `KLineChartTradingPositions`): each fill as a filled history order, each position as an
 * open position or a closed one. A position a seeded run started with (`seed`, the bot's
 * position at the run start) enters with the bot's size and entry price at the bot's open
 * time, so it is drawn as the bot's position line even before the run's first fill.
 */
import { QUANTITY_TOLERANCE } from "@ltx-lab/backtest";

import type { BacktestRunPositionSchema } from "../types/backtest/backtestRunPosition";
import {
  OrderSide,
  PositionDirection,
  normalizePositionDirection,
} from "../types/client/direction";
import type { PositionOrder } from "../types/client/order";
import type {
  TradePosition,
  TradePositionHistory,
} from "../types/client/trade";
import type { TradeOrderFill } from "../utils/tradeOrderFill";

export type BacktestRunTrading = {
  /** Every fill with a time, as a filled order, in the run's order. */
  readonly orders: TradeOrderFill[];
  /** The positions still open (at the replay cursor). */
  readonly open: TradePosition[];
  readonly closed: TradePositionHistory[];
};

/** Quantity and amount (quantity × price) of fills, summed while the fills are read. */
type FillTotals = { quantity: number; amount: number };

/** A fill of `position` as a filled order; `null` without a fill time. */
function tradeOrderFill(
  position: BacktestRunPositionSchema,
  fill: PositionOrder,
  index: number,
  symbolKey: string
): TradeOrderFill | null {
  const time = fill.update_at;
  if (time === undefined) {
    return null;
  }
  const price = fill.price > 0 ? fill.price : null;
  const stopPrice =
    fill.stop_price !== undefined && fill.stop_price > 0
      ? fill.stop_price
      : null;
  const quantity = Math.abs(fill.qty);
  return {
    external_order_id: String(fill.id ?? `${position.id}:${index}`),
    client_order_id:
      fill.client_id !== undefined ? String(fill.client_id) : null,
    symbol_key: symbolKey,
    side: fill.side,
    position_side: normalizePositionDirection(position.side) ?? null,
    order_type: fill.order_type ?? "market",
    status: "filled",
    quantity,
    filled_quantity: quantity,
    price,
    average_price: price ?? stopPrice,
    stop_price: stopPrice,
    // A run's fill fee is the fee paid, positive; a live commission is a cash flow, negative
    // when paid (`0 -`: no fee stays 0, not -0).
    commission:
      fill.fee === undefined || fill.fee === null ? null : 0 - fill.fee,
    realized_profit: fill.realized_pnl ?? null,
    created_at: fill.created_at ?? time,
    updated_at: time,
    note: fill.note ?? null,
    mark: fill.mark ?? null,
  };
}

/** Adds `fill` to `totals`. */
function addFill(totals: FillTotals, fill: TradeOrderFill): void {
  totals.quantity += fill.quantity;
  totals.amount += fill.quantity * (fill.average_price ?? 0);
}

function averagePrice({ quantity, amount }: FillTotals): number {
  return quantity > 0 ? amount / quantity : 0;
}

/** The id of the newest position of each side. */
function newestPositionIds(
  positions: readonly BacktestRunPositionSchema[]
): ReadonlyMap<string, number> {
  const newest = new Map<string, number>();
  positions.forEach(({ id, side }) => {
    newest.set(
      side,
      Math.max(id, newest.get(side) ?? Number.NEGATIVE_INFINITY)
    );
  });
  return newest;
}

/**
 * The positions and fills of a run (or of a replay frame) in the live trading shapes, for
 * the chart's symbol. A long position's buy fills and a short position's sell fills are
 * its entries; the others are its exits. A position is closed by its closing bar
 * (`closed_bar_time`); without one (a server run), when the server saved its close
 * (`open_notional` set), its listed fills are flat or a newer position of its side exists.
 * A closed position whose fill list was cut ends at its last listed fill. A closed
 * position's PnL is net of its fee. A seeded position opens at the bot's open time, its
 * entry includes the bot's quantity at the bot's entry price, and it is drawn without a
 * run fill too (open, as the bot's position line).
 */
export function backtestRunTrading(
  positions: readonly BacktestRunPositionSchema[],
  symbolKey: string
): BacktestRunTrading {
  const newest = newestPositionIds(positions);
  const orders: TradeOrderFill[] = [];
  const open: TradePosition[] = [];
  const closed: TradePositionHistory[] = [];
  positions.forEach((position) => {
    const side = normalizePositionDirection(position.side);
    const entrySide =
      side === PositionDirection.LONG ? OrderSide.BUY : OrderSide.SELL;
    // One pass over the position's fills: each one becomes a filled order and is summed into
    // the entries or the exits at once, so a run with many fills builds no list per position.
    const entries: FillTotals = { quantity: 0, amount: 0 };
    const exits: FillTotals = { quantity: 0, amount: 0 };
    let first: TradeOrderFill | undefined;
    let last: TradeOrderFill | undefined;
    let index = 0;
    for (const fill of position.orders) {
      const order = tradeOrderFill(position, fill, index, symbolKey);
      index += 1;
      if (order === null) {
        continue;
      }
      orders.push(order);
      first = first ?? order;
      last = order;
      addFill(order.side === entrySide ? entries : exits, order);
    }

    const openedAt = position.seed?.opened_at ?? first?.updated_at;
    if (
      (side !== PositionDirection.LONG && side !== PositionDirection.SHORT) ||
      openedAt === undefined
    ) {
      return;
    }
    // The bot's seeded quantity counts after the entry fills.
    const seed = position.seed ?? null;
    if (seed !== null) {
      entries.quantity += seed.qty;
      entries.amount += seed.qty * seed.entry_price;
    }
    if (entries.quantity <= 0) {
      return;
    }
    const remaining = entries.quantity - exits.quantity;
    const isClosed =
      position.closed_bar_time !== undefined
        ? position.closed_bar_time !== null
        : (position.open_notional !== undefined &&
            position.open_notional !== null) ||
          newest.get(position.side) !== position.id ||
          remaining <= entries.quantity * QUANTITY_TOLERANCE;
    if (isClosed) {
      if (last === undefined) {
        return;
      }
      closed.push({
        position_id: String(position.id),
        symbol_key: symbolKey,
        position_side: side,
        quantity: entries.quantity,
        entry_price: averagePrice(entries),
        exit_price: averagePrice(exits),
        open_at: openedAt,
        closed_at: last.updated_at,
        exit_type: null,
        fee: position.fee,
        realized_profit: position.total_profit - position.fee,
        cost: entries.amount,
      });
    } else {
      open.push({
        position_id: String(position.id),
        symbol_key: symbolKey,
        position_side: side,
        quantity: remaining,
        entry_price: averagePrice(entries),
        captured_at: openedAt,
      });
    }
  });
  return { orders, open, closed };
}
