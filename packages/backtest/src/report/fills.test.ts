// The filled orders of a browser result: every fill of every position, oldest first.
import assert from "node:assert/strict";
import { test } from "node:test";

import type { OrderSide, PositionSide } from "@ltx-lab/engine";

import type { BacktestPosition, BacktestPositionOrder } from "../result";
import { backtestFills } from "./fills";

const MINUTE = 60_000;
const START = Date.UTC(2025, 8, 30);

function at(minute: number): number {
  return START + minute * MINUTE;
}

function fill(
  id: number,
  side: OrderSide,
  quantity: number,
  price: number,
  minute: number,
  realized: number | null,
  fee: number | null = 0.1
): BacktestPositionOrder {
  return {
    id,
    price,
    qty: side === "buy" ? quantity : -quantity,
    side,
    order_type: "limit",
    amount: quantity * price,
    fee,
    realized_pnl: realized,
    stop_price: 0,
    created_at: at(0),
    update_at: at(minute),
    note: null,
    mark: null,
    bar_time: at(minute),
  };
}

function position(
  id: number,
  side: PositionSide,
  orders: BacktestPositionOrder[]
): BacktestPosition {
  return {
    id,
    side,
    total_profit: 0,
    fee: 0,
    max_profit: 0,
    max_loss: 0,
    open_notional: null,
    max_notional: null,
    min_notional: null,
    orders,
    bar_time: orders[0]?.bar_time ?? START,
    closed_bar_time: orders[orders.length - 1]?.bar_time ?? null,
  };
}

test("lists the fills of overlapping positions by fill time, each with its position", () => {
  const long = position(1, "long", [
    fill(1, "buy", 2, 100, 1, null),
    fill(3, "buy", 1, 98, 3, null),
    fill(5, "sell", 3, 103, 5, 11),
  ]);
  const short = position(2, "short", [
    fill(2, "sell", 4, 101, 2, null),
    fill(4, "buy", 4, 99, 4, 8, null),
  ]);

  const fills = backtestFills({ positions: [long, short] });

  assert.deepEqual(
    fills.map(({ id, time, side, kind, price, qty, fee, position }) => ({
      id,
      minute: (time - START) / MINUTE,
      side,
      kind,
      price,
      qty,
      fee,
      position,
    })),
    [
      {
        id: 1,
        minute: 1,
        side: "buy",
        kind: "entry",
        price: 100,
        qty: 2,
        fee: 0.1,
        position: 1,
      },
      {
        id: 2,
        minute: 2,
        side: "sell",
        kind: "entry",
        price: 101,
        qty: 4,
        fee: 0.1,
        position: 2,
      },
      {
        id: 3,
        minute: 3,
        side: "buy",
        kind: "entry",
        price: 98,
        qty: 1,
        fee: 0.1,
        position: 1,
      },
      {
        id: 4,
        minute: 4,
        side: "buy",
        kind: "exit",
        price: 99,
        qty: 4,
        fee: null,
        position: 2,
      },
      {
        id: 5,
        minute: 5,
        side: "sell",
        kind: "exit",
        price: 103,
        qty: 3,
        fee: 0.1,
        position: 1,
      },
    ]
  );
  assert.deepEqual(
    fills.map((row) => row.positionSide),
    ["long", "short", "long", "short", "long"]
  );
});

test("fills at the same time keep the order they were filled in", () => {
  // A later position listed first: its fills at the shared minute still follow
  // the earlier fill ids.
  const closing = position(1, "long", [
    fill(1, "buy", 1, 100, 0, null),
    fill(3, "sell", 1, 102, 6, 2),
  ]);
  const opening = position(4, "short", [
    fill(4, "sell", 1, 102, 6, null),
    fill(5, "buy", 1, 101, 7, 1),
  ]);
  const other = position(2, "short", [fill(2, "sell", 1, 102, 6, null)]);

  const fills = backtestFills({ positions: [opening, other, closing] });

  assert.deepEqual(
    fills.map(({ id, position }) => [id, position]),
    [
      [1, 1],
      [2, 2],
      [3, 1],
      [4, 4],
      [5, 4],
    ]
  );
});
