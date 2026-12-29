/**
 * The filled orders of a browser result: one row per fill of every position,
 * oldest first (fill time, then fill id). Each row names the position it
 * belongs to by the position id, the number of that position in the list of
 * positions (`backtestTrades`). A browser result keeps every fill, so the list
 * is complete.
 */
import type { OrderSide, PositionSide } from "@ltx-lab/engine";

import type { BacktestPosition } from "../result";
import { isEntry } from "./trades";

export type BacktestFill = {
  /** Unique within the run. */
  id: number;
  /** Milliseconds of the fill. */
  time: number;
  side: OrderSide;
  /** `entry` opens or adds to the position; `exit` reduces or closes it. */
  kind: "entry" | "exit";
  price: number;
  /** Base quantity, unsigned. */
  qty: number;
  fee: number | null;
  /** The position id (its number in the list of positions). */
  position: number;
  positionSide: PositionSide;
};

/** Every fill of the result, oldest first. */
export function backtestFills(result: {
  readonly positions: readonly BacktestPosition[];
}): BacktestFill[] {
  const fills: BacktestFill[] = [];
  for (const position of result.positions) {
    for (const order of position.orders) {
      fills.push({
        id: order.id,
        time: order.update_at,
        side: order.side,
        kind: isEntry(order) ? "entry" : "exit",
        price: order.price,
        qty: Math.abs(order.qty),
        fee: order.fee,
        position: position.id,
        positionSide: position.side,
      });
    }
  }
  return fills.sort(
    (left, right) => left.time - right.time || left.id - right.id
  );
}
