import assert from "node:assert/strict";
import { test } from "node:test";

import type { BacktestRunPositionSchema } from "../types/backtest/backtestRunPosition";
import type { PositionOrder } from "../types/client/order";
import { backtestRunTrading } from "./backtestRunTrading";

const MINUTE = 60_000;
/** 2026-11-02 10:00:00 UTC. */
const T0 = Date.UTC(2026, 10, 2, 10, 0, 0);
const at = (minutes: number): number => T0 + minutes * MINUTE;
const SYMBOL_KEY = "exchange#base-quote#swap";

function fill(overrides: Partial<PositionOrder> = {}): PositionOrder {
  return {
    id: 10,
    price: 100,
    qty: 2,
    side: "buy",
    order_type: "market",
    stop_price: 0,
    created_at: at(1),
    update_at: at(1),
    fee: 0.2,
    realized_pnl: null,
    note: null,
    mark: "entry",
    ...overrides,
  };
}

function position(
  overrides: Partial<BacktestRunPositionSchema> = {}
): BacktestRunPositionSchema {
  return {
    id: 1,
    side: "long",
    total_profit: 10,
    fee: 0.5,
    orders: [],
    ...overrides,
  };
}

test("every fill is a filled order; a stop fill is at its trigger price", () => {
  const run = backtestRunTrading(
    [
      position({
        orders: [
          fill(),
          fill({
            id: undefined,
            price: 0,
            qty: -2,
            side: "sell",
            order_type: "stop_market",
            stop_price: 94,
            created_at: undefined,
            update_at: at(5),
            fee: null,
            realized_pnl: -12,
            note: "stop loss",
            mark: null,
            client_id: 42,
          }),
          // A fill without a time is not drawn.
          fill({ id: 12, update_at: undefined }),
        ],
        closed_bar_time: at(5),
      }),
    ],
    SYMBOL_KEY
  );

  assert.deepEqual(run.orders, [
    {
      external_order_id: "10",
      client_order_id: null,
      symbol_key: SYMBOL_KEY,
      side: "buy",
      position_side: "long",
      order_type: "market",
      status: "filled",
      quantity: 2,
      filled_quantity: 2,
      price: 100,
      average_price: 100,
      stop_price: null,
      // The fee paid (0.2) as a live commission: negative.
      commission: -0.2,
      realized_profit: null,
      created_at: at(1),
      updated_at: at(1),
      note: null,
      mark: "entry",
    },
    {
      // Without an id: the position and the fill's place.
      external_order_id: "1:1",
      client_order_id: "42",
      symbol_key: SYMBOL_KEY,
      side: "sell",
      position_side: "long",
      order_type: "stop_market",
      status: "filled",
      quantity: 2,
      filled_quantity: 2,
      price: null,
      average_price: 94,
      stop_price: 94,
      commission: null,
      realized_profit: -12,
      created_at: at(5),
      updated_at: at(5),
      note: "stop loss",
      mark: null,
    },
  ]);
});

test("a position with a closing bar is closed: average entry and exit prices, net PnL", () => {
  const run = backtestRunTrading(
    [
      position({
        id: 3,
        side: "short",
        total_profit: 13,
        fee: 1,
        orders: [
          fill({ id: 1, side: "sell", qty: -1, price: 100, update_at: at(1) }),
          fill({ id: 2, side: "sell", qty: -3, price: 104, update_at: at(2) }),
          fill({ id: 3, side: "buy", qty: 2, price: 99, update_at: at(4) }),
          fill({ id: 4, side: "buy", qty: 2, price: 101, update_at: at(6) }),
        ],
        closed_bar_time: at(6),
      }),
    ],
    SYMBOL_KEY
  );

  assert.deepEqual(run.open, []);
  assert.deepEqual(run.closed, [
    {
      position_id: "3",
      symbol_key: SYMBOL_KEY,
      position_side: "short",
      quantity: 4,
      entry_price: 103,
      exit_price: 100,
      open_at: at(1),
      closed_at: at(6),
      exit_type: null,
      fee: 1,
      realized_profit: 12,
      cost: 412,
    },
  ]);
  assert.equal(run.orders.length, 4);
});

test("a position without a closing bar is open: the quantity left at the average entry price", () => {
  const run = backtestRunTrading(
    [
      position({
        id: 4,
        orders: [
          fill({ id: 1, qty: 1, price: 100, update_at: at(1) }),
          fill({ id: 2, qty: 3, price: 96, update_at: at(2) }),
          fill({ id: 3, side: "sell", qty: -1, price: 99, update_at: at(3) }),
        ],
        closed_bar_time: null,
      }),
    ],
    SYMBOL_KEY
  );

  assert.deepEqual(run.closed, []);
  assert.deepEqual(run.open, [
    {
      position_id: "4",
      symbol_key: SYMBOL_KEY,
      position_side: "long",
      quantity: 3,
      entry_price: 97,
      captured_at: at(1),
    },
  ]);
});

test("a server position is closed when its fills are flat or a newer position of its side exists", () => {
  const run = backtestRunTrading(
    [
      // A cut fill list: not flat, but a newer long exists.
      position({ id: 1, orders: [fill({ id: 10 })] }),
      // The newest long, not flat: open.
      position({ id: 2, orders: [fill({ id: 20, update_at: at(8) })] }),
      // The newest short, flat within the quantity tolerance (0.1 + 0.2 > 0.3).
      position({
        id: 3,
        side: "short",
        orders: [
          fill({ id: 30, side: "sell", qty: -0.1, update_at: at(2) }),
          fill({ id: 31, side: "sell", qty: -0.2, update_at: at(3) }),
          fill({ id: 32, side: "buy", qty: 0.3, update_at: at(4) }),
        ],
      }),
    ],
    SYMBOL_KEY
  );

  assert.deepEqual(
    run.closed.map(({ position_id }) => position_id),
    ["1", "3"]
  );
  assert.deepEqual(
    run.open.map(({ position_id, quantity }) => [position_id, quantity]),
    [["2", 2]]
  );
});

test("a server position whose close the server saved is closed, also with a cut fill list", () => {
  // The newest long of a finished run: its fill list was cut before the closing fill, so the
  // listed fills are not flat, but the server saved its close.
  const cut = Array.from({ length: 3 }, (_, index) =>
    fill({
      id: 40 + index,
      qty: 1,
      price: 100 + index,
      update_at: at(index + 1),
    })
  );
  const run = backtestRunTrading(
    [
      position({ id: 4, orders: cut, open_notional: 300 }),
      // The newest short, not flat and not closed by the server: open.
      position({
        id: 5,
        side: "short",
        orders: [fill({ id: 50, side: "sell", qty: -2, update_at: at(6) })],
        open_notional: null,
      }),
    ],
    SYMBOL_KEY
  );

  assert.deepEqual(run.closed, [
    {
      position_id: "4",
      symbol_key: SYMBOL_KEY,
      position_side: "long",
      quantity: 3,
      entry_price: 101,
      // No exit is listed: the closed-position line is not drawn, only the fills are.
      exit_price: 0,
      open_at: at(1),
      closed_at: at(3),
      exit_type: null,
      fee: 0.5,
      realized_profit: 9.5,
      cost: 303,
    },
  ]);
  assert.deepEqual(
    run.open.map(({ position_id, quantity }) => [position_id, quantity]),
    [["5", 2]]
  );
});

test("a position of another side or without fills draws its fills only", () => {
  const run = backtestRunTrading(
    [
      position({
        id: 1,
        side: "both",
        orders: [fill()],
        closed_bar_time: null,
      }),
      position({ id: 2, orders: [], closed_bar_time: null }),
    ],
    SYMBOL_KEY
  );

  assert.equal(run.orders.length, 1);
  assert.equal(run.orders[0]?.position_side, "both");
  assert.deepEqual(run.open, []);
  assert.deepEqual(run.closed, []);
});

test("a seeded position is the bot's position line from its open time, also before a run fill", () => {
  const openedAt = at(-90);
  const run = backtestRunTrading(
    [
      position({
        id: 1,
        side: "short",
        orders: [],
        closed_bar_time: null,
        seed: { opened_at: openedAt, qty: 3, entry_price: 101 },
      }),
    ],
    SYMBOL_KEY
  );

  assert.deepEqual(run.orders, []);
  assert.deepEqual(run.closed, []);
  assert.deepEqual(run.open, [
    {
      position_id: "1",
      symbol_key: SYMBOL_KEY,
      position_side: "short",
      quantity: 3,
      entry_price: 101,
      captured_at: openedAt,
    },
  ]);
});

test("a seeded position's entry adds the run's entry fills to the bot's size and entry price", () => {
  const openedAt = at(-30);
  const seed = { opened_at: openedAt, qty: 4, entry_price: 95 };
  // The run buys 2 at 92 (a Grid level), then sells 1 at 99.
  const fills = [
    fill({ id: 1, qty: 2, price: 92, update_at: at(2) }),
    fill({
      id: 2,
      qty: -1,
      price: 99,
      side: "sell",
      update_at: at(4),
      realized_pnl: 5,
    }),
  ];
  const open = backtestRunTrading(
    [position({ orders: fills, closed_bar_time: null, seed })],
    SYMBOL_KEY
  );
  assert.equal(open.orders.length, 2);
  assert.deepEqual(open.open, [
    {
      position_id: "1",
      symbol_key: SYMBOL_KEY,
      position_side: "long",
      quantity: 5,
      // (4 × 95 + 2 × 92) / 6
      entry_price: 94,
      captured_at: openedAt,
    },
  ]);

  // Closed by the end of the run: opened at the bot's open time.
  const closing = fill({
    id: 3,
    qty: -5,
    price: 100,
    side: "sell",
    update_at: at(9),
    realized_pnl: 30,
  });
  const closed = backtestRunTrading(
    [
      position({
        orders: [...fills, closing],
        closed_bar_time: at(9),
        seed,
        total_profit: 35,
        fee: 1,
      }),
    ],
    SYMBOL_KEY
  );
  assert.deepEqual(closed.open, []);
  assert.deepEqual(closed.closed, [
    {
      position_id: "1",
      symbol_key: SYMBOL_KEY,
      position_side: "long",
      quantity: 6,
      entry_price: 94,
      exit_price: 99.83333333333333,
      open_at: openedAt,
      closed_at: at(9),
      exit_type: null,
      fee: 1,
      realized_profit: 34,
      cost: 564,
    },
  ]);
});
