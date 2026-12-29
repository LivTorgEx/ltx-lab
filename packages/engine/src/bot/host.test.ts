import test from "node:test";
import assert from "node:assert/strict";

import { Decimal } from "../value/decimal";
import { toJson } from "../value/json";
import {
  NO_POSITION_MARGINS,
  applyPositionMargins,
  closeSide,
  openSide,
  pendingEntry,
  positionSnapshotValue,
} from "./host";
import type { BotConfig, BotOrderSnapshot, BotPositionSnapshot } from "./host";

function decimal(text: string): Decimal {
  const parsed = Decimal.parse(text);
  if (!parsed.ok) {
    throw new Error(parsed.message);
  }
  return parsed.value;
}

function position(
  overrides: Partial<BotPositionSnapshot> = {}
): BotPositionSnapshot {
  return {
    side: "long",
    closed: false,
    quantity: 2,
    entryPrice: 100,
    pnl: 5,
    unrealizedPnl: 3,
    realizedPnl: 2,
    fee: -0.1,
    fundingFee: 0,
    leverage: 10,
    updatedAt: 1_700_000_000_000,
    ...overrides,
  };
}

function order(overrides: Partial<BotOrderSnapshot> = {}): BotOrderSnapshot {
  return {
    mark: "entry",
    origin: "position_open",
    positionSide: "long",
    side: "buy",
    orderType: "limit",
    status: "new",
    price: 99,
    quantity: 1,
    filledQuantity: 0,
    reduceOnly: false,
    ...overrides,
  };
}

function config(): BotConfig {
  return {
    direction: "both",
    margin: decimal("2"),
    leverage: 10,
    realizedPnl: Decimal.ZERO,
    positionMargins: NO_POSITION_MARGINS,
  };
}

test("order sides open and close each position side", () => {
  assert.equal(openSide("long"), "buy");
  assert.equal(openSide("short"), "sell");
  assert.equal(closeSide("long"), "sell");
  assert.equal(closeSide("short"), "buy");
});

test("position snapshot exposes the live fields in live order", () => {
  const value = positionSnapshotValue(position({ side: "short" }));
  assert.equal(value.type, "object");
  if (value.type !== "object") {
    return;
  }
  assert.deepEqual(
    [...value.entries.keys()],
    [
      "side",
      "direction",
      "closed",
      "quantity",
      "entry_price",
      "pnl",
      "unrealized_pnl",
      "realized_pnl",
      "fee",
      "funding_fee",
      "leverage",
      "updated_at",
    ]
  );
  assert.deepEqual(toJson(value), {
    side: "short",
    direction: "short",
    closed: false,
    quantity: 2,
    entry_price: 100,
    pnl: 5,
    unrealized_pnl: 3,
    realized_pnl: 2,
    fee: -0.1,
    funding_fee: 0,
    leverage: 10,
    updated_at: 1_700_000_000_000,
  });
});

test("position snapshot uses the absolute quantity and null for missing numbers", () => {
  const value = positionSnapshotValue(
    position({
      closed: true,
      quantity: -3,
      pnl: null,
      unrealizedPnl: Number.NaN,
      fee: Number.POSITIVE_INFINITY,
      updatedAt: null,
    })
  );
  assert.deepEqual(toJson(value), {
    side: "long",
    direction: "long",
    closed: true,
    quantity: 3,
    entry_price: 100,
    pnl: null,
    unrealized_pnl: null,
    realized_pnl: 2,
    fee: null,
    funding_fee: 0,
    leverage: 10,
    updated_at: null,
  });
});

test("kept position margins replace earlier ones per side", () => {
  const base = config();
  assert.equal(applyPositionMargins(base, []), base);
  const updated = applyPositionMargins(base, [
    { side: "short", margin: decimal("0.1") },
    { side: "long", margin: decimal("0.7") },
    { side: "short", margin: decimal("0.4") },
  ]);
  assert.equal(updated.positionMargins.long?.toString(), "0.7");
  assert.equal(updated.positionMargins.short?.toString(), "0.4");
  assert.equal(updated.margin, base.margin);
  assert.equal(base.positionMargins.long, null);
});

test("pending entry requires exactly one position.open entry of the side", () => {
  assert.deepEqual(pendingEntry([], "long", "position.cancel"), {
    ok: false,
    message: "position.cancel found no pending long entry",
  });

  const entry = order();
  const others = [
    order({ origin: "order_place", mark: "placed" }),
    order({ origin: "grid", mark: "grid-1" }),
    order({ positionSide: "short", side: "sell", mark: "short-entry" }),
    order({ side: "sell", mark: "long-exit" }),
  ];
  assert.deepEqual(
    pendingEntry([...others, entry], "long", "position.update_entry_price"),
    { ok: true, value: entry }
  );

  assert.deepEqual(
    pendingEntry(
      [entry, order({ mark: "second", status: "partially_filled" })],
      "long",
      "position.update_entry_price"
    ),
    {
      ok: false,
      message:
        "position.update_entry_price found multiple pending long entries",
    }
  );
  assert.deepEqual(pendingEntry(others, "short", "position.cancel"), {
    ok: true,
    value: others[2],
  });
});
