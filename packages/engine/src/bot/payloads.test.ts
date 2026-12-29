import test from "node:test";
import assert from "node:assert/strict";

import { Decimal } from "../value/decimal";
import { toJson } from "../value/json";
import {
  actionValuesValue,
  orderUpdateValue,
  positionEventKinds,
  positionEventSnapshot,
  positionEventValue,
  signalValue,
} from "./payloads";
import type { ValueResult } from "../value/result";
import type { Value } from "../value/value";
import type { BotPositionSnapshot } from "./host";
import type { BotOrderUpdate, BotSignal } from "./payloads";

function decimal(text: string): Decimal {
  const parsed = Decimal.parse(text);
  if (!parsed.ok) {
    throw new Error(parsed.message);
  }
  return parsed.value;
}

function valueOf(result: ValueResult<Value>): Value {
  if (!result.ok) {
    throw new Error(result.message);
  }
  return result.value;
}

const SIGNAL: BotSignal = {
  symbolKey: "exchange#base-quote#swap",
  direction: "both",
  code: "test",
  price: 100,
  leverage: 1,
  margin: 100,
  values: { size: 2, label: "entry", "1.50": "1.50" },
};

test("a signal becomes the live signal object", () => {
  assert.deepEqual(toJson(valueOf(signalValue(SIGNAL))), {
    symbol_key: "exchange#base-quote#swap",
    direction: "both",
    code: "test",
    price: 100,
    leverage: 1,
    margin: 100,
    values: { size: 2, label: "entry", "1.50": "1.50" },
    notify_user_ids: [],
  });
  const value = valueOf(signalValue(SIGNAL));
  assert.ok(value.type === "object");
  if (value.type === "object") {
    const values = value.entries.get("values");
    assert.ok(values?.type === "object");
    if (values?.type === "object") {
      assert.deepEqual(values.entries.get("1.50"), {
        type: "string",
        value: "1.50",
      });
    }
  }
});

test("a signal without leverage or margin has None there", () => {
  const value = valueOf(
    signalValue({ ...SIGNAL, leverage: null, margin: null, values: {} })
  );
  assert.deepEqual(toJson(value), {
    symbol_key: "exchange#base-quote#swap",
    direction: "both",
    code: "test",
    price: 100,
    leverage: null,
    margin: null,
    values: {},
    notify_user_ids: [],
  });
});

test("a signal needs finite numbers", () => {
  assert.deepEqual(
    signalValue({ ...SIGNAL, margin: Number.POSITIVE_INFINITY }),
    {
      ok: false,
      message: "external signal margin must be finite",
    }
  );
  assert.deepEqual(signalValue({ ...SIGNAL, price: Number.NaN }), {
    ok: false,
    message: "external signal price must be finite",
  });
});

test("action values are an object or None", () => {
  assert.equal(actionValuesValue(null).type, "null");
  assert.deepEqual(toJson(actionValuesValue({ amount: 25, note: "x" })), {
    amount: 25,
    note: "x",
  });
});

const ORDER: BotOrderUpdate = {
  exchangeOrderId: "sim-7",
  clientOrderId: null,
  symbolKey: "exchange#base-quote#swap",
  side: "buy",
  positionSide: "long",
  orderType: "limit",
  status: "partially_filled",
  quantity: decimal("1.500"),
  filledQuantity: 0.5,
  price: decimal("99.50"),
  triggerPrice: null,
  triggerPriceSource: null,
  averagePrice: 99.5,
  commission: 0.00995,
  realizedProfit: null,
  updatedAt: 1_700_000_000_000,
};

test("an order update has every live field, decimals as strings and no mark", () => {
  assert.deepEqual(toJson(valueOf(orderUpdateValue(ORDER))), {
    exchange_order_id: "sim-7",
    client_order_id: null,
    symbol_key: "exchange#base-quote#swap",
    side: "buy",
    position_side: "long",
    order_type: "limit",
    status: "partially_filled",
    quantity: "1.500",
    filled_quantity: "0.5",
    price: "99.50",
    trigger_price: null,
    trigger_price_source: null,
    average_price: "99.5",
    commission: "0.00995",
    realized_profit: null,
    updated_at: 1_700_000_000_000,
  });
  const value = valueOf(orderUpdateValue(ORDER));
  assert.ok(value.type === "object" && !value.entries.has("mark"));
  assert.deepEqual(
    toJson(
      valueOf(
        orderUpdateValue({
          ...ORDER,
          orderType: "stop_market",
          status: "new",
          price: null,
          triggerPrice: 1e-7,
          triggerPriceSource: "last",
        })
      )
    ),
    {
      exchange_order_id: "sim-7",
      client_order_id: null,
      symbol_key: "exchange#base-quote#swap",
      side: "buy",
      position_side: "long",
      order_type: "stop_market",
      status: "new",
      quantity: "1.500",
      filled_quantity: "0.5",
      price: null,
      trigger_price: "0.0000001",
      trigger_price_source: "last",
      average_price: "99.5",
      commission: "0.00995",
      realized_profit: null,
      updated_at: 1_700_000_000_000,
    }
  );
});

test("an order update with a non-finite number is rejected", () => {
  assert.deepEqual(orderUpdateValue({ ...ORDER, averagePrice: Number.NaN }), {
    ok: false,
    message: "order update average_price must be finite",
  });
});

test("position events: opened or closed first, update always", () => {
  assert.deepEqual(positionEventKinds(0, 2), [
    "position_opened",
    "position_update",
  ]);
  assert.deepEqual(positionEventKinds(2, 0), [
    "position_closed",
    "position_update",
  ]);
  assert.deepEqual(positionEventKinds(2, 3), ["position_update"]);
  assert.deepEqual(positionEventKinds(-2, 0), [
    "position_closed",
    "position_update",
  ]);
});

const OPEN: BotPositionSnapshot = {
  side: "short",
  closed: false,
  quantity: 2,
  entryPrice: 101,
  pnl: null,
  unrealizedPnl: -1.5,
  realizedPnl: 0.25,
  fee: 0.04,
  fundingFee: 0,
  leverage: 5,
  updatedAt: 1_000,
};

test("a closing update keeps the previous size, entry and money fields", () => {
  const closing: BotPositionSnapshot = {
    side: "short",
    closed: false,
    quantity: 0,
    entryPrice: 0,
    pnl: null,
    unrealizedPnl: null,
    realizedPnl: 3,
    fee: null,
    fundingFee: null,
    leverage: null,
    updatedAt: 2_000,
  };
  const snapshot = positionEventSnapshot(closing, OPEN, false);
  assert.deepEqual(snapshot, {
    side: "short",
    closed: true,
    quantity: 2,
    entryPrice: 101,
    pnl: 1.5,
    unrealizedPnl: -1.5,
    realizedPnl: 3,
    fee: 0.04,
    fundingFee: 0,
    leverage: 5,
    updatedAt: 2_000,
  });
  assert.deepEqual(toJson(positionEventValue(snapshot)), {
    side: "short",
    direction: "short",
    closed: true,
    quantity: 2,
    entry_price: 101,
    pnl: 1.5,
    unrealized_pnl: -1.5,
    realized_pnl: 3,
    fee: 0.04,
    funding_fee: 0,
    leverage: 5,
    updated_at: 2_000,
  });
});

test("an opening update without a previous state uses its own fields", () => {
  const snapshot = positionEventSnapshot(
    { ...OPEN, quantity: -2, pnl: 99 },
    null,
    false
  );
  assert.equal(snapshot.quantity, 2);
  assert.equal(snapshot.closed, false);
  assert.equal(snapshot.pnl, -1.25);
  const flat = positionEventSnapshot(
    {
      ...OPEN,
      quantity: 0,
      entryPrice: 0,
      realizedPnl: null,
      unrealizedPnl: null,
    },
    null,
    false
  );
  assert.equal(flat.quantity, 0);
  assert.equal(flat.entryPrice, 0);
  assert.equal(flat.pnl, null);
  assert.equal(flat.closed, true);
});
