import assert from "node:assert/strict";
import { test } from "node:test";

import { PositionBook, protectionLevelPrice } from "./positions";
import type { PositionSide, ValueResult } from "@ltx-lab/engine";
import type { BacktestSeedPosition } from "../protocol";
import type {
  AppliedFill,
  PositionFillRequest,
  PositionFillResult,
} from "./positions";

function valueOf<T>(result: ValueResult<T>): T {
  if (!result.ok) {
    throw new Error(`unexpected failure: ${result.message}`);
  }
  return result.value;
}

function messageOf<T>(result: ValueResult<T>): string {
  if (result.ok) {
    throw new Error("unexpected success");
  }
  return result.message;
}

function applied(result: PositionFillResult): AppliedFill {
  if (result.kind !== "applied") {
    throw new Error("expected an applied fill");
  }
  return result;
}

function near(actual: number, expected: number): void {
  assert.ok(
    Math.abs(actual - expected) <= 1e-9 * Math.max(1, Math.abs(expected)),
    `expected ${expected}, got ${actual}`
  );
}

const FEE = 0.001;

function fill(
  side: PositionSide,
  action: "enter" | "reduce",
  quantity: number,
  price: number,
  time = 0
): PositionFillRequest {
  const opening = side === "long" ? "buy" : "sell";
  const closing = side === "long" ? "sell" : "buy";
  return {
    side,
    orderSide: action === "enter" ? opening : closing,
    reduce: action === "reduce",
    quantity,
    price,
    feeRate: FEE,
    orderType: "market",
    stopPrice: 0,
    createdAt: time,
    time,
    note: null,
    mark: `${side}-${action}-${time}`,
  };
}

function apply(book: PositionBook, request: PositionFillRequest): AppliedFill {
  return applied(valueOf(book.apply(request)));
}

test("entries average the entry price by volume and pay a fee on each fill", () => {
  const book = new PositionBook({ leverage: 5 });
  const first = apply(book, fill("long", "enter", 1, 100, 1_000));
  assert.equal(first.opened, true);
  assert.equal(first.previous, null);
  assert.equal(first.positionId, 1);
  const second = apply(book, fill("long", "enter", 3, 104, 2_000));
  assert.equal(second.opened, false);
  assert.equal(second.positionId, 1);
  const position = book.get("long");
  assert.ok(position !== undefined);
  assert.equal(position.quantity, 4);
  assert.equal(position.entryPrice, 103);
  near(position.fee, 0.1 + 0.312);
  assert.equal(position.volume, 412);
  assert.equal(position.openedAt, 1_000);
  assert.equal(position.updatedAt, 2_000);
  near(second.fee, 0.312);
  assert.equal(second.realizedPnl, null);
});

test("long and short positions are independent (hedge mode)", () => {
  const book = new PositionBook({ leverage: null });
  apply(book, fill("long", "enter", 2, 100));
  apply(book, fill("short", "enter", 1, 101));
  assert.equal(book.get("long")?.quantity, 2);
  assert.equal(book.get("short")?.quantity, 1);
  assert.deepEqual(
    book.open().map((position) => [position.id, position.side]),
    [
      [1, "long"],
      [2, "short"],
    ]
  );
  // A sell on the long side reduces the long; it never opens a short.
  apply(book, fill("long", "reduce", 2, 99));
  assert.equal(book.get("long"), undefined);
  assert.equal(book.get("short")?.quantity, 1);
});

test("a reduce realizes gross PnL and keeps the entry price", () => {
  const book = new PositionBook({ leverage: null });
  apply(book, fill("long", "enter", 4, 100));
  const reduced = apply(book, fill("long", "reduce", 1, 110, 5_000));
  assert.equal(reduced.quantity, 1);
  assert.equal(reduced.realizedPnl, 10);
  near(reduced.fee, 0.11);
  assert.equal(reduced.closed, false);
  assert.equal(reduced.closedNetPnl, null);
  const position = book.get("long");
  assert.ok(position !== undefined);
  assert.equal(position.quantity, 3);
  assert.equal(position.entryPrice, 100);
  assert.equal(position.realizedPnl, 10);
  // Extremes follow realized − fees at an exit.
  near(position.maxProfit, 10 - 0.4 - 0.11);
  assert.equal(position.maxLoss, 0);
});

test("a short realizes entry minus exit price", () => {
  const book = new PositionBook({ leverage: null });
  apply(book, fill("short", "enter", 2, 100));
  const closed = apply(book, fill("short", "reduce", 2, 90));
  assert.equal(closed.realizedPnl, 20);
  assert.equal(closed.closed, true);
  near(closed.closedNetPnl ?? Number.NaN, 20 - 0.2 - 0.18);
});

test("a reduce larger than the position closes exactly the position", () => {
  const book = new PositionBook({ leverage: null });
  apply(book, fill("long", "enter", 2, 100));
  const closed = apply(book, fill("long", "reduce", 5, 105));
  assert.equal(closed.quantity, 2);
  assert.equal(closed.realizedPnl, 10);
  assert.equal(closed.closed, true);
  assert.equal(book.get("long"), undefined);
});

test("float residue never leaves dust: a reduce within 1e-9 of the size closes it", () => {
  const book = new PositionBook({ leverage: null });
  apply(book, fill("long", "enter", 0.1, 100));
  apply(book, fill("long", "enter", 0.2, 100));
  assert.equal(book.get("long")?.quantity, 0.30000000000000004);
  const closed = apply(book, fill("long", "reduce", 0.3, 100));
  assert.equal(closed.closed, true);
  assert.equal(closed.quantity, 0.30000000000000004);

  // Large sizes leave residue far above f64::EPSILON; the relative rule
  // still closes them.
  apply(book, fill("short", "enter", 1_234_567.1, 0.01));
  apply(book, fill("short", "enter", 0.2, 0.01));
  const big = book.get("short")?.quantity ?? 0;
  const requested = 1_234_567.3 - 1e-6;
  assert.ok(big - requested > Number.EPSILON);
  assert.equal(
    apply(book, fill("short", "reduce", requested, 0.01)).closed,
    true
  );
});

test("a genuine partial reduce keeps the remainder open", () => {
  const book = new PositionBook({ leverage: null });
  apply(book, fill("long", "enter", 1, 100));
  const reduced = apply(book, fill("long", "reduce", 0.999, 100));
  assert.equal(reduced.closed, false);
  near(book.get("long")?.quantity ?? 0, 0.001);
});

test("a reduce without a position of its side changes nothing", () => {
  const book = new PositionBook({ leverage: null });
  apply(book, fill("short", "enter", 1, 100));
  assert.deepEqual(valueOf(book.apply(fill("long", "reduce", 1, 100))), {
    kind: "no_position",
  });
  assert.equal(book.records().length, 1);
});

test("invalid fills are refused", () => {
  const book = new PositionBook({ leverage: null });
  assert.equal(
    messageOf(book.apply(fill("long", "enter", 1, 0))),
    "fill price must be finite and positive"
  );
  assert.equal(
    messageOf(book.apply(fill("long", "enter", -1, 100))),
    "fill quantity must be finite and positive"
  );
  assert.equal(
    messageOf(book.apply({ ...fill("long", "enter", 1, 100), feeRate: -1 })),
    "fee rate must be finite and not negative"
  );
});

test("program snapshots carry the fee as a negative cash flow and pnl as realized plus unrealized", () => {
  const book = new PositionBook({ leverage: 10 });
  const opened = apply(book, fill("long", "enter", 2, 100, 7_000));
  assert.deepEqual(opened.position, {
    side: "long",
    closed: false,
    quantity: 2,
    entryPrice: 100,
    pnl: 0,
    unrealizedPnl: 0,
    realizedPnl: 0,
    fee: -0.2,
    fundingFee: 0,
    leverage: 10,
    updatedAt: 7_000,
  });
  apply(book, fill("long", "reduce", 1, 110, 8_000));
  const snapshot = book.snapshot("long", 120);
  assert.ok(snapshot !== null);
  assert.equal(snapshot.realizedPnl, 10);
  assert.equal(snapshot.unrealizedPnl, 20);
  assert.equal(snapshot.pnl, 30);
  near(snapshot.fee ?? 0, -0.31);
  assert.equal(book.snapshot("short", 120), null);
  const unpriced = book.snapshots(null)[0];
  assert.equal(unpriced?.unrealizedPnl, null);
  assert.equal(unpriced?.pnl, 10);

  const closed = apply(book, fill("long", "reduce", 1, 90, 9_000));
  assert.equal(closed.previous?.quantity, 1);
  assert.equal(closed.position.closed, true);
  assert.equal(closed.position.quantity, 0);
  assert.equal(closed.position.entryPrice, 100);
  assert.equal(closed.position.realizedPnl, 0);
  assert.equal(closed.position.unrealizedPnl, 0);
  assert.equal(closed.position.updatedAt, 9_000);
  // Zero fees are 0, not -0.
  const free = new PositionBook({ leverage: null });
  const noFee = apply(free, { ...fill("long", "enter", 1, 100), feeRate: 0 });
  assert.ok(Object.is(noFee.position.fee, 0));
});

test("fills record signed quantities, notionals and unique ids across positions", () => {
  const book = new PositionBook({ leverage: null });
  apply(book, fill("long", "enter", 2, 100, 1_000));
  apply(book, fill("long", "reduce", 1, 120, 2_000));
  apply(book, fill("long", "reduce", 1, 80, 3_000));
  apply(book, fill("short", "enter", 1, 50, 4_000));
  const [long, short] = book.records();
  assert.ok(long !== undefined && short !== undefined);
  assert.deepEqual(
    long.orders.map((order) => [order.id, order.qty, order.side]),
    [
      [1, 2, "buy"],
      [2, -1, "sell"],
      [3, -1, "sell"],
    ]
  );
  assert.deepEqual(
    short.orders.map((order) => [order.id, order.qty, order.side]),
    [[4, -1, "sell"]]
  );
  assert.deepEqual(long.orders[1], {
    id: 2,
    price: 120,
    qty: -1,
    side: "sell",
    order_type: "market",
    amount: 120,
    fee: 0.12,
    realized_pnl: 20,
    stop_price: 0,
    created_at: 2_000,
    update_at: 2_000,
    note: null,
    mark: "long-reduce-2000",
    bar_time: 2_000,
  });
  assert.equal(long.total_profit, 0);
  // Notional at the fills: 200 at entry, 240 before the first exit, 120
  // after it, 80 before the last exit.
  assert.equal(long.open_notional, 200);
  assert.equal(long.max_notional, 240);
  assert.equal(long.min_notional, 80);
});

test("the fill history of a position keeps every fill, past 1,000 fills", () => {
  const book = new PositionBook({ leverage: null });
  for (let index = 0; index < 1500; index += 1) {
    apply(book, fill("long", "enter", 1, 100));
  }
  const closed = apply(book, fill("long", "reduce", 1500, 110));
  assert.equal(closed.closed, true);
  assert.equal(closed.orderId, 1501);
  assert.equal(closed.realizedPnl, 15000);
  const orders = book.records()[0]?.orders ?? [];
  assert.equal(orders.length, 1501);
  assert.deepEqual(
    orders.slice(-2).map((order) => [order.id, order.qty]),
    [
      [1500, 1],
      [1501, -1500],
    ]
  );
  // The next position's fills go on with the next id.
  assert.equal(apply(book, fill("long", "enter", 1, 100)).orderId, 1502);
});

test("bar-close extremes include unrealized PnL", () => {
  const book = new PositionBook({ leverage: null });
  apply(book, fill("long", "enter", 1, 100));
  book.updateExtrema(90);
  book.updateExtrema(130);
  const position = book.get("long");
  assert.ok(position !== undefined);
  near(position.maxLoss, -10 - 0.1);
  near(position.maxProfit, 30 - 0.1);
  assert.equal(position.maxNotional, 130);
  assert.equal(position.minNotional, 90);
});

test("totals add closed results to open positions valued at the price", () => {
  const book = new PositionBook({ leverage: null });
  apply(book, fill("long", "enter", 1, 100));
  apply(book, fill("long", "reduce", 1, 110));
  apply(book, fill("short", "enter", 2, 50));
  const totals = book.totals(45);
  const closedLong = 10 - 0.1 - 0.11;
  const openShort = 10 - 0.1;
  near(totals.pnl, closedLong + openShort);
  near(totals.fee, 0.1 + 0.11 + 0.1);
  assert.equal(totals.volume, 100 + 110 + 100);
  near(totals.longPnl, closedLong);
  near(totals.shortPnl, openShort);
  const run = book.runTotals();
  assert.equal(run.profit, 10);
  near(run.fee, 0.31);
  assert.equal(run.volume, 310);
});

test("protection levels persist per side and percents follow the entry price", () => {
  const book = new PositionBook({ leverage: null });
  assert.deepEqual(book.protectionPrices("long"), {
    takeProfit: null,
    stopLoss: null,
  });
  valueOf(
    book.setProtection("long", {
      takeProfit: { kind: "percent", percent: 10 },
      stopLoss: { kind: "price", price: 90 },
    })
  );
  // Levels act only while a position is open.
  assert.deepEqual(book.protectionPrices("long"), {
    takeProfit: null,
    stopLoss: null,
  });
  apply(book, fill("long", "enter", 1, 100));
  near(book.protectionPrices("long").takeProfit ?? 0, 110);
  assert.equal(book.protectionPrices("long").stopLoss, 90);
  apply(book, fill("long", "enter", 1, 120));
  near(book.protectionPrices("long").takeProfit ?? 0, 121);
  // Replacing one leg keeps the other.
  valueOf(
    book.setProtection("long", { stopLoss: { kind: "percent", percent: 5 } })
  );
  near(book.protectionPrices("long").stopLoss ?? 0, 104.5);
  near(book.protectionPrices("long").takeProfit ?? 0, 121);
  // The levels survive the close and apply to the next position.
  apply(book, fill("long", "reduce", 2, 115));
  apply(book, fill("long", "enter", 1, 200));
  near(book.protectionPrices("long").takeProfit ?? 0, 220);
  near(book.protectionPrices("long").stopLoss ?? 0, 190);
  assert.deepEqual(book.protection("short"), {
    takeProfit: null,
    stopLoss: null,
  });
});

test("short percent levels mirror the long ones", () => {
  assert.equal(
    protectionLevelPrice("short", 200, { kind: "percent", percent: 10 }, true),
    180
  );
  near(
    protectionLevelPrice(
      "short",
      200,
      { kind: "percent", percent: 10 },
      false
    ) ?? 0,
    220
  );
  assert.equal(
    protectionLevelPrice("long", 0, { kind: "percent", percent: 10 }, true),
    null
  );
});

test("invalid protection levels are refused and keep the current levels", () => {
  const book = new PositionBook({ leverage: null });
  assert.equal(
    messageOf(
      book.setProtection("long", { takeProfit: { kind: "price", price: 0 } })
    ),
    "take-profit price must be positive"
  );
  assert.equal(
    messageOf(
      book.setProtection("long", {
        stopLoss: { kind: "percent", percent: 100 },
      })
    ),
    "stop-loss percentage must be greater than zero and less than 100"
  );
  assert.deepEqual(book.protection("long"), {
    takeProfit: null,
    stopLoss: null,
  });
});

test("the position ordinal counts the closed positions of each side", () => {
  const book = new PositionBook({ leverage: 1 });
  assert.equal(book.ordinal("long"), 0);
  apply(book, fill("long", "enter", 1, 100));
  assert.equal(book.ordinal("long"), 0);
  apply(book, fill("long", "reduce", 1, 101));
  // Flat: what happens now belongs to the next long position.
  assert.equal(book.ordinal("long"), 1);
  assert.equal(book.ordinal("short"), 0);
  apply(book, fill("long", "enter", 1, 100));
  assert.equal(book.ordinal("long"), 1);
});

test("a restored bot position opens without a fill at its own size, entry and open time, in the bar it is restored in", () => {
  const book = new PositionBook({ leverage: 5 });
  const restored = valueOf(
    book.restore(
      { side: "long", qty: 2, entryPrice: 95, openedAt: 1_000 },
      60_000
    )
  );
  assert.equal(restored.quantity, 2);
  assert.equal(restored.entryPrice, 95);
  assert.equal(restored.openedAt, 1_000);
  // The run's figures start at zero; the PnL counts from the bot's entry.
  assert.deepEqual(book.runTotals(), { profit: 0, fee: 0, volume: 0 });
  near(book.totals(100).pnl, 10);
  const [record] = book.records();
  assert.ok(record !== undefined);
  assert.deepEqual(record.orders, []);
  assert.equal(record.bar_time, 60_000);
  assert.equal(record.closed_bar_time, null);
  assert.deepEqual(record.seed, { opened_at: 1_000, qty: 2, entry_price: 95 });

  // A later entry averages with the bot's quantity; a reduce realizes
  // against that entry and closing it ends the bot's position.
  apply(book, fill("long", "enter", 2, 105, 120_000));
  near(book.get("long")?.entryPrice ?? 0, 100);
  const exit = apply(book, fill("long", "reduce", 4, 110, 180_000));
  assert.equal(exit.closed, true);
  near(exit.realizedPnl ?? 0, 40);
  assert.equal(book.get("long"), undefined);
});

test("a position the run opens has no seed", () => {
  const book = new PositionBook({ leverage: 1 });
  apply(book, fill("short", "enter", 1, 100, 1_000));
  assert.equal(book.records()[0]?.seed, null);
});

test("a second bot position of a side or unusable seed numbers are refused", () => {
  const book = new PositionBook({ leverage: 1 });
  const seed: BacktestSeedPosition = {
    side: "short",
    qty: 1,
    entryPrice: 100,
    openedAt: 0,
  };
  valueOf(book.restore(seed, 0));
  assert.match(messageOf(book.restore(seed, 0)), /more than one short/);
  const empty = new PositionBook({ leverage: 1 });
  assert.match(
    messageOf(empty.restore({ ...seed, qty: 0 }, 0)),
    /quantity must be finite and positive/
  );
  assert.match(
    messageOf(empty.restore({ ...seed, entryPrice: Number.NaN }, 0)),
    /entry price must be finite and positive/
  );
  assert.match(
    messageOf(empty.restore({ ...seed, openedAt: 1.5 }, 0)),
    /open time must be whole milliseconds/
  );
  assert.deepEqual(empty.records(), []);
});
