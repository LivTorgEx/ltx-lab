import assert from "node:assert/strict";
import { test } from "node:test";

import {
  positionOrderFromTradeOrder,
  type TradeOrderFill,
} from "./tradeOrderFill";

const T0 = Date.UTC(2026, 10, 2, 10, 0, 0);

function order(overrides: Partial<TradeOrderFill> = {}): TradeOrderFill {
  return {
    external_order_id: "ord-1",
    client_order_id: "cl-1",
    symbol_key: "exchange#base-quote#swap",
    side: "sell",
    position_side: "short",
    order_type: "limit",
    status: "filled",
    quantity: 3,
    filled_quantity: 3,
    price: 101,
    average_price: 100.5,
    stop_price: null,
    commission: 0.3,
    realized_profit: null,
    created_at: T0,
    updated_at: T0 + 60_000,
    ...overrides,
  };
}

test("a history order is the popover's order: signed quantity at its average price", () => {
  assert.deepEqual(
    positionOrderFromTradeOrder(order({ note: "grid", mark: "g-1" })),
    {
      id: "ord-1",
      original_id: "ord-1",
      price: 100.5,
      qty: -3,
      side: "sell",
      created_at: T0,
      order_type: "limit",
      stop_price: undefined,
      update_at: T0 + 60_000,
      client_id: "cl-1",
      note: "grid",
      mark: "g-1",
      status: "filled",
      qty_filled: 3,
      position_side: "short",
      realized_pnl: null,
      fee: 0.3,
    }
  );
});

test("a buy without an average price shows its price, its trigger and no note", () => {
  const info = positionOrderFromTradeOrder(
    order({
      side: "buy",
      position_side: null,
      average_price: null,
      price: null,
      stop_price: 94,
      client_order_id: null,
      updated_at: 0,
      realized_profit: 12,
    })
  );
  assert.equal(info.qty, 3);
  assert.equal(info.price, 0);
  assert.equal(info.stop_price, 94);
  assert.equal(info.update_at, T0);
  assert.equal(info.client_id, undefined);
  assert.equal(info.position_side, undefined);
  assert.equal(info.realized_pnl, 12);
  assert.equal(info.note, null);
  assert.equal(info.mark, null);
});
