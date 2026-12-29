import assert from "node:assert/strict";
import { test } from "node:test";

import { assertNever } from "../assertNever";
import {
  END_OF_RUN_NOTE,
  REDUCE_ONLY_NOTE,
  STOP_LOSS_NOTE,
  SimAccount,
  TAKE_PROFIT_NOTE,
  barProtectionExit,
  pathVertices,
  priceProtectionExit,
} from "./fills";
import type { ValueResult } from "@ltx-lab/engine";
import type {
  BarStep,
  Execution,
  FillOutcome,
  MarketOrderRequest,
} from "./fills";
import type { RestingOrder, RestingOrderRequest } from "./orders";
import type { ProtectionPatch } from "./positions";
import type { SimBar } from "./pricePath";

const FEES = { market: 0.001, limit: 0.0005 };
const MINUTE = 60_000;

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

function near(actual: number, expected: number): void {
  assert.ok(
    Math.abs(actual - expected) <= 1e-9 * Math.max(1, Math.abs(expected)),
    `expected ${expected}, got ${actual}`
  );
}

function newAccount(): SimAccount {
  return new SimAccount({ fees: FEES, leverage: 10 });
}

function bar(
  timestamp: number,
  open: number,
  high: number,
  low: number,
  close: number
): SimBar {
  return { timestamp, open, high, low, close };
}

function rest(
  account: SimAccount,
  overrides: Partial<RestingOrderRequest>,
  time = 0
): RestingOrder {
  const request: RestingOrderRequest = {
    mark: "order",
    origin: "order_place",
    positionSide: "long",
    side: "buy",
    orderType: "limit",
    price: 95,
    quantity: 1,
    reduceOnly: false,
    note: null,
    fingerprint: null,
    ...overrides,
  };
  const outcome = valueOf(account.orders.place(request, time));
  return outcome.order;
}

function market(
  account: SimAccount,
  overrides: Partial<MarketOrderRequest>,
  price: number,
  time = 0
): FillOutcome {
  const request: MarketOrderRequest = {
    positionSide: "long",
    side: "buy",
    quantity: 1,
    reduceOnly: false,
    mark: "open-1",
    note: null,
    ...overrides,
  };
  return valueOf(account.executeMarket(request, price, time));
}

function execution(outcome: FillOutcome | undefined): Execution {
  if (outcome === undefined || outcome.kind !== "execution") {
    throw new Error("expected an execution");
  }
  return outcome;
}

function protect(
  account: SimAccount,
  side: "long" | "short",
  patch: ProtectionPatch
): void {
  valueOf(account.positions.setProtection(side, patch));
}

test("a buy limit fills at its price when the bar trades down to it, with the limit fee", () => {
  const account = newAccount();
  const order = rest(account, { mark: "buy-95", quantity: 2 }, 1_000);
  const [fill, ...others] = account.processBar(bar(MINUTE, 100, 101, 94, 99));
  assert.deepEqual(others, []);
  const filled = execution(fill);
  assert.equal(filled.cause, "resting");
  assert.deepEqual(filled.order, order);
  assert.equal(filled.price, 95);
  assert.equal(filled.quantity, 2);
  assert.equal(filled.orderType, "limit");
  assert.equal(filled.triggerPrice, null);
  near(filled.fee, 2 * 95 * FEES.limit);
  assert.equal(filled.time, MINUTE);
  assert.equal(filled.opened, true);
  assert.equal(filled.position.quantity, 2);
  assert.equal(filled.position.entryPrice, 95);
  assert.deepEqual(account.orders.active(), []);
  const [record] = account.result().orders;
  assert.equal(record?.status, "filled");
  assert.equal(record?.filled_qty, 2);
  near(record?.fee ?? 0, 0.095);
  assert.equal(record?.ended_at, MINUTE);
  const [fillRecord] = account.result().positions[0]?.orders ?? [];
  assert.equal(fillRecord?.created_at, 1_000);
  assert.equal(fillRecord?.update_at, MINUTE);
  assert.equal(fillRecord?.mark, "buy-95");
});

test("a limit order the bar opens through fills at the open (gap rule)", () => {
  const account = newAccount();
  rest(account, { mark: "buy", price: 95 });
  rest(account, {
    mark: "sell",
    positionSide: "short",
    side: "sell",
    price: 105,
  });
  const gapDown = account.processBar(bar(MINUTE, 93, 96, 92, 95));
  assert.deepEqual(
    gapDown.map((outcome) => [outcome.mark, outcome.price]),
    [["buy", 93]]
  );
  const gapUp = account.processBar(bar(2 * MINUTE, 107, 108, 104, 106));
  assert.deepEqual(
    gapUp.map((outcome) => [outcome.mark, outcome.price]),
    [["sell", 107]]
  );
});

test("a sell limit fills at its price when the bar trades up to it", () => {
  const account = newAccount();
  rest(account, {
    mark: "short-entry",
    positionSide: "short",
    side: "sell",
    price: 105,
  });
  assert.deepEqual(account.processBar(bar(MINUTE, 100, 104.99, 99, 104)), []);
  const filled = execution(
    account.processBar(bar(2 * MINUTE, 100, 106, 99, 104))[0]
  );
  assert.equal(filled.price, 105);
  assert.equal(filled.position.side, "short");
});

test("stop-market orders trigger through their price and fill at max/min(open, trigger) with the market fee", () => {
  const account = newAccount();
  rest(account, {
    mark: "buy-stop",
    orderType: "stop_market",
    price: 105,
    quantity: 2,
  });
  rest(account, {
    mark: "sell-stop",
    positionSide: "short",
    side: "sell",
    orderType: "stop_market",
    price: 95,
  });
  // Neither trigger is reached.
  assert.deepEqual(account.processBar(bar(MINUTE, 100, 104, 96, 101)), []);
  const [buy, sell] = account.processBar(bar(2 * MINUTE, 100, 106, 94, 99));
  const buyStop = execution(buy);
  const sellStop = execution(sell);
  // Down bar 100 → 106 → 94 → 99: the buy stop triggers on the first leg.
  assert.equal(buyStop.mark, "buy-stop");
  assert.equal(buyStop.price, 105);
  assert.equal(buyStop.orderType, "stop_market");
  assert.equal(buyStop.triggerPrice, 105);
  near(buyStop.fee, 2 * 105 * FEES.market);
  assert.equal(sellStop.mark, "sell-stop");
  assert.equal(sellStop.price, 95);
  const [long, short] = account.result().positions;
  assert.equal(long?.orders[0]?.order_type, "stop_market");
  assert.equal(long?.orders[0]?.stop_price, 105);
  assert.equal(short?.orders[0]?.stop_price, 95);
});

test("a stop-market order the bar opens through fills at the open", () => {
  const account = newAccount();
  rest(account, { mark: "buy-stop", orderType: "stop_market", price: 105 });
  rest(account, {
    mark: "sell-stop",
    positionSide: "short",
    side: "sell",
    orderType: "stop_market",
    price: 95,
  });
  const gapUp = execution(
    account.processBar(bar(MINUTE, 107, 108, 106, 107))[0]
  );
  assert.equal(gapUp.price, 107);
  const gapDown = execution(
    account.processBar(bar(2 * MINUTE, 93, 94, 92, 93))[0]
  );
  assert.equal(gapDown.price, 93);
  // A buy stop placed below the market triggers at the next open.
  rest(account, {
    mark: "late-stop",
    positionSide: "long",
    orderType: "stop_market",
    price: 90,
  });
  const late = execution(
    account.processBar(bar(3 * MINUTE, 100, 101, 99, 100))[0]
  );
  assert.equal(late.price, 100);
});

test("orders fill in price-path order: an up bar visits the low first, a down bar the high", () => {
  const up = newAccount();
  rest(up, {
    mark: "sell-105",
    positionSide: "short",
    side: "sell",
    price: 105,
  });
  rest(up, { mark: "buy-95", price: 95 });
  assert.deepEqual(
    up.processBar(bar(MINUTE, 100, 110, 90, 105)).map((fill) => fill.mark),
    ["buy-95", "sell-105"]
  );

  const down = newAccount();
  rest(down, { mark: "buy-95", price: 95 });
  rest(down, {
    mark: "sell-105",
    positionSide: "short",
    side: "sell",
    price: 105,
  });
  assert.deepEqual(
    down.processBar(bar(MINUTE, 100, 110, 90, 95)).map((fill) => fill.mark),
    ["sell-105", "buy-95"]
  );
});

test("on one leg the level reached first fills first", () => {
  const account = newAccount();
  rest(account, { mark: "buy-92", price: 92 });
  rest(account, { mark: "buy-98", price: 98 });
  assert.deepEqual(
    account
      .processBar(bar(MINUTE, 100, 110, 90, 105))
      .map((fill) => [fill.mark, fill.price]),
    [
      ["buy-98", 98],
      ["buy-92", 92],
    ]
  );
});

test("ties at the open: buys by higher price, sells by lower price, then by mark", () => {
  const account = newAccount();
  rest(account, { mark: "buy-101", price: 101 });
  rest(account, { mark: "buy-103", price: 103 });
  rest(account, {
    mark: "sell-99",
    positionSide: "short",
    side: "sell",
    price: 99,
  });
  rest(account, {
    mark: "sell-97",
    positionSide: "short",
    side: "sell",
    price: 97,
  });
  rest(account, { mark: "b-101", price: 101 });
  assert.deepEqual(
    account
      .processBar(bar(MINUTE, 100, 100.5, 99.5, 100))
      .map((fill) => [fill.mark, fill.price]),
    [
      ["buy-103", 100],
      ["b-101", 100],
      ["buy-101", 100],
      ["sell-97", 100],
      ["sell-99", 100],
    ]
  );
});

test("fills apply before they are yielded; orders cancelled meanwhile skip and orders placed meanwhile wait a bar", () => {
  const account = newAccount();
  rest(account, { mark: "first", price: 98 });
  rest(account, { mark: "second", price: 92 });
  const fills = account.barFills(bar(MINUTE, 100, 110, 90, 105));
  const step = fills.next();
  const first = execution(step.done === true ? undefined : step.value);
  assert.equal(first.mark, "first");
  // The fill is already applied when the runner sees it.
  assert.equal(account.positions.get("long")?.quantity, 1);
  // A handler reacts: cancels `second` and places `late`, which this bar
  // would reach.
  account.orders.cancelMark("second", MINUTE);
  rest(account, { mark: "late", price: 91 }, MINUTE);
  const remaining: string[] = [];
  for (const outcome of fills) {
    remaining.push(outcome.mark);
  }
  assert.deepEqual(remaining, []);
  assert.deepEqual(
    account
      .processBar(bar(2 * MINUTE, 100, 101, 90, 95))
      .map((fill) => fill.mark),
    ["late"]
  );
});

test("orders placed after a protection exit of the bar wait for the next bar", () => {
  const account = newAccount();
  market(account, {}, 100);
  protect(account, "long", { stopLoss: { kind: "price", price: 95 } });
  const fills = account.barFills(bar(MINUTE, 100, 101, 90, 100));
  const step = fills.next();
  assert.equal(
    execution(step.done === true ? undefined : step.value).cause,
    "stop_loss"
  );
  // A handler re-enters below the stop; this bar reaches 92 but the order
  // was placed during the bar.
  rest(account, { mark: "re-entry", price: 92 }, MINUTE);
  assert.deepEqual(Array.from(fills), []);
  assert.deepEqual(
    account
      .processBar(bar(2 * MINUTE, 100, 101, 91, 95))
      .map((fill) => fill.mark),
    ["re-entry", "stop-loss-2"]
  );
});

test("the stop-loss closes the whole position at the level, or at the open after a gap", () => {
  const account = newAccount();
  market(account, { quantity: 2 }, 100);
  protect(account, "long", { stopLoss: { kind: "price", price: 95 } });
  const stop = execution(account.processBar(bar(MINUTE, 100, 101, 94, 99))[0]);
  assert.equal(stop.cause, "stop_loss");
  assert.equal(stop.price, 95);
  assert.equal(stop.quantity, 2);
  assert.equal(stop.side, "sell");
  assert.equal(stop.orderType, "market");
  assert.equal(stop.triggerPrice, 95);
  assert.equal(stop.note, STOP_LOSS_NOTE);
  assert.equal(stop.mark, "stop-loss-1");
  near(stop.fee, 2 * 95 * FEES.market);
  assert.equal(stop.closed, true);
  assert.equal(stop.realizedPnl, -10);
  assert.equal(account.positions.get("long"), undefined);
  const exitRecord = account.result().positions[0]?.orders[1];
  assert.equal(exitRecord?.stop_price, 95);
  assert.equal(exitRecord?.qty, -2);

  market(account, { mark: "open-2" }, 100, MINUTE);
  const gap = execution(account.processBar(bar(2 * MINUTE, 93, 96, 92, 95))[0]);
  assert.equal(gap.price, 93);
});

test("the take-profit closes at the level, or at the open after a gap", () => {
  const account = newAccount();
  market(account, {}, 100);
  protect(account, "long", { takeProfit: { kind: "percent", percent: 5 } });
  const take = execution(account.processBar(bar(MINUTE, 100, 106, 99, 104))[0]);
  assert.equal(take.cause, "take_profit");
  near(take.price, 105);
  assert.equal(take.note, TAKE_PROFIT_NOTE);
  assert.equal(take.mark, "take-profit-1");
  market(account, { mark: "open-2" }, 100, MINUTE);
  const gap = execution(
    account.processBar(bar(2 * MINUTE, 107, 108, 106, 107))[0]
  );
  assert.equal(gap.price, 107);
});

test("when a bar reaches both levels the one its path reaches first wins", () => {
  const account = newAccount();
  market(account, {}, 100);
  protect(account, "long", {
    stopLoss: { kind: "price", price: 95 },
    takeProfit: { kind: "price", price: 105 },
  });
  // Up bar 100 → 94 → 106 → 105: the low comes first.
  const [exit, ...others] = account.processBar(bar(MINUTE, 100, 106, 94, 105));
  assert.deepEqual(others, []);
  assert.equal(execution(exit).cause, "stop_loss");
  assert.equal(execution(exit).price, 95);

  // Down bar 100 → 106 → 94 → 96: the high comes first.
  market(account, { mark: "open-2" }, 100, MINUTE);
  const [take, ...afterTake] = account.processBar(
    bar(2 * MINUTE, 100, 106, 94, 96)
  );
  assert.deepEqual(afterTake, []);
  assert.equal(execution(take).cause, "take_profit");
  assert.equal(execution(take).price, 105);
  assert.equal(execution(take).realizedPnl, 5);
});

test("at the same path point the stop-loss wins", () => {
  const account = newAccount();
  market(account, {}, 100);
  // Both levels are through at the open of the next bar.
  protect(account, "long", {
    stopLoss: { kind: "price", price: 99 },
    takeProfit: { kind: "price", price: 98 },
  });
  const [exit] = account.processBar(bar(MINUTE, 98.5, 99, 98, 98.5));
  assert.equal(execution(exit).cause, "stop_loss");
  assert.equal(execution(exit).price, 98.5);
});

test("a protection exit and a resting order fill in path order (take-profit order before the stop-loss)", () => {
  // Long from 100 with a stop-loss at 95 and a reduce-only sell at 105.
  // Down bar 100 → 106 → 94 → 96: the path reaches 105 before 94.
  const account = newAccount();
  market(account, {}, 100);
  protect(account, "long", { stopLoss: { kind: "price", price: 95 } });
  rest(account, {
    mark: "take",
    side: "sell",
    price: 105,
    reduceOnly: true,
  });
  const outcomes = account.processBar(bar(MINUTE, 100, 106, 94, 96));
  assert.deepEqual(
    outcomes.map((outcome) => [outcome.kind, outcome.cause, outcome.price]),
    [["execution", "resting", 105]]
  );
  const take = execution(outcomes[0]);
  assert.equal(take.realizedPnl, 5);
  assert.equal(take.closed, true);
  assert.equal(account.result().orders[0]?.status, "filled");
});

test("a position opened partway through a bar sees only the rest of the path", () => {
  // Take-profit 104, buy limit 98. Down bar 100 → 106 → 97 → 99: the high
  // comes before the entry at 98 and the rest of the path never reaches 104.
  const account = newAccount();
  protect(account, "long", { takeProfit: { kind: "price", price: 104 } });
  rest(account, { mark: "entry", price: 98 });
  const outcomes = account.processBar(bar(MINUTE, 100, 106, 97, 99));
  assert.deepEqual(
    outcomes.map((outcome) => [outcome.cause, outcome.price]),
    [["resting", 98]]
  );
  assert.equal(account.positions.get("long")?.quantity, 1);
  // The next bar reaches the level.
  const [exit] = account.processBar(bar(2 * MINUTE, 99, 105, 98.5, 104.5));
  assert.equal(execution(exit).cause, "take_profit");
  assert.equal(execution(exit).price, 104);
  assert.equal(execution(exit).realizedPnl, 6);
});

test("a level set by a handler between fills applies from that path point on", () => {
  const account = newAccount();
  rest(account, { mark: "entry", price: 98 });
  // Down bar 100 → 106 → 97 → 99: the entry fills on the way down.
  const fills = account.barFills(bar(MINUTE, 100, 106, 97, 99));
  const step = fills.next();
  assert.equal(
    execution(step.done === true ? undefined : step.value).mark,
    "entry"
  );
  // The handler sets a take-profit the bar's high passed before the entry,
  // and a stop-loss the rest of the path reaches.
  protect(account, "long", {
    takeProfit: { kind: "price", price: 103 },
    stopLoss: { kind: "price", price: 97.5 },
  });
  const remaining = Array.from(fills);
  assert.deepEqual(
    remaining.map((outcome) => [outcome.cause, outcome.price]),
    [["stop_loss", 97.5]]
  );
});

test("short protections mirror the long ones", () => {
  const account = newAccount();
  market(account, { positionSide: "short", side: "sell" }, 100);
  protect(account, "short", {
    stopLoss: { kind: "price", price: 105 },
    takeProfit: { kind: "price", price: 95 },
  });
  const stop = execution(account.processBar(bar(MINUTE, 100, 106, 99, 101))[0]);
  assert.equal(stop.cause, "stop_loss");
  assert.equal(stop.price, 105);
  assert.equal(stop.side, "buy");
  assert.equal(stop.realizedPnl, -5);
  market(
    account,
    { positionSide: "short", side: "sell", mark: "open-2" },
    100,
    MINUTE
  );
  const take = execution(
    account.processBar(bar(2 * MINUTE, 100, 101, 94, 99))[0]
  );
  assert.equal(take.cause, "take_profit");
  assert.equal(take.price, 95);
  assert.equal(take.realizedPnl, 5);
  market(
    account,
    { positionSide: "short", side: "sell", mark: "open-3" },
    100,
    MINUTE
  );
  const gap = execution(
    account.processBar(bar(3 * MINUTE, 108, 109, 107, 108))[0]
  );
  assert.equal(gap.price, 108);
});

test("both sides are checked, long first", () => {
  const account = newAccount();
  market(account, {}, 100);
  market(account, { positionSide: "short", side: "sell", mark: "open-2" }, 100);
  protect(account, "long", { stopLoss: { kind: "price", price: 95 } });
  protect(account, "short", { stopLoss: { kind: "price", price: 105 } });
  assert.deepEqual(
    account
      .processBar(bar(MINUTE, 100, 106, 94, 100))
      .map((fill) => [fill.positionSide, fill.price]),
    [
      ["long", 95],
      ["short", 105],
    ]
  );
});

test("a position opened in a bar can be stopped out later on the same bar's path", () => {
  const account = newAccount();
  protect(account, "long", { stopLoss: { kind: "price", price: 92 } });
  rest(account, { mark: "entry", price: 95 });
  const outcomes = account.processBar(bar(MINUTE, 100, 101, 90, 100));
  assert.deepEqual(
    outcomes.map((outcome) => [outcome.cause, outcome.price]),
    [
      ["resting", 95],
      ["stop_loss", 92],
    ]
  );
});

test("a reduce-only order without a position is consumed without a fill", () => {
  const account = newAccount();
  rest(account, {
    mark: "take",
    side: "sell",
    price: 105,
    reduceOnly: true,
  });
  const [outcome] = account.processBar(bar(MINUTE, 100, 106, 99, 104));
  assert.equal(outcome?.kind, "no_position");
  assert.equal(outcome?.price, 105);
  assert.deepEqual(account.orders.active(), []);
  const [record] = account.result().orders;
  assert.equal(record?.status, "canceled");
  assert.equal(record?.filled_qty, 0);
  assert.equal(record?.ended_at, MINUTE);
  assert.deepEqual(account.result().positions, []);
});

test("a reduce order larger than the position fills only the position", () => {
  const account = newAccount();
  market(account, {}, 100);
  rest(account, {
    mark: "take",
    side: "sell",
    price: 105,
    quantity: 3,
    reduceOnly: true,
  });
  const filled = execution(
    account.processBar(bar(MINUTE, 100, 106, 99, 104))[0]
  );
  assert.equal(filled.requestedQuantity, 3);
  assert.equal(filled.quantity, 1);
  assert.equal(filled.realizedPnl, 5);
  assert.equal(filled.note, REDUCE_ONLY_NOTE);
  assert.equal(filled.closed, true);
  near(filled.closedNetPnl ?? Number.NaN, 5 - 0.1 - 105 * FEES.limit);
  const record = account.result().orders[0];
  assert.equal(record?.status, "filled");
  assert.equal(record?.filled_qty, 1);
  assert.equal(record?.realized_pnl, 5);
});

test("market orders execute at once with the market fee", () => {
  const account = newAccount();
  const opened = execution(
    market(account, { quantity: 2, note: "signal" }, 100, 5_000)
  );
  assert.equal(opened.cause, "market");
  assert.equal(opened.orderType, "market");
  assert.equal(opened.note, "signal");
  near(opened.fee, 2 * 100 * FEES.market);
  assert.equal(opened.time, 5_000);
  assert.equal(
    market(
      account,
      { positionSide: "short", side: "buy", mark: "close-x" },
      100
    ).kind,
    "no_position"
  );
  assert.equal(
    messageOf(
      account.executeMarket(
        {
          positionSide: "long",
          side: "buy",
          quantity: 1,
          reduceOnly: false,
          mark: "",
          note: null,
        },
        100,
        0
      )
    ),
    "order mark must not be empty"
  );
  assert.equal(
    messageOf(
      account.executeMarket(
        {
          positionSide: "long",
          side: "buy",
          quantity: 1,
          reduceOnly: false,
          mark: "m",
          note: null,
        },
        Number.POSITIVE_INFINITY,
        0
      )
    ),
    "fill price must be finite and positive"
  );
  const closed = valueOf(
    account.closePosition("long", 110, 6_000, "exit", "close-1")
  );
  assert.equal(closed?.quantity, 2);
  assert.equal(closed?.realizedPnl, 20);
  assert.equal(closed?.note, "exit");
  assert.equal(closed?.closed, true);
  assert.equal(
    valueOf(account.closePosition("long", 110, 6_000, "exit", "close-2")),
    null
  );
});

test("the price protection check closes at the given price", () => {
  const account = newAccount();
  market(account, {}, 100);
  market(account, { positionSide: "short", side: "sell", mark: "open-2" }, 100);
  protect(account, "long", { stopLoss: { kind: "price", price: 95 } });
  protect(account, "short", { takeProfit: { kind: "price", price: 96 } });
  assert.deepEqual(account.protectionExitsAtPrice(97, MINUTE), []);
  const exits = account.protectionExitsAtPrice(94, MINUTE);
  assert.deepEqual(
    exits.map((exit) => [exit.positionSide, exit.cause, exit.price]),
    [
      ["long", "stop_loss", 94],
      ["short", "take_profit", 94],
    ]
  );
  assert.deepEqual(account.positions.open(), []);
});

test("protection exit rules as pure functions", () => {
  const prices = { takeProfit: 110, stopLoss: 90 };
  assert.equal(
    barProtectionExit("long", prices, bar(0, 100, 105, 95, 100)),
    null
  );
  // Up bar 100 → 89 → 111 → 100: the stop-loss comes first.
  assert.deepEqual(
    barProtectionExit("long", prices, bar(0, 100, 111, 89, 100)),
    {
      side: "long",
      cause: "stop_loss",
      level: 90,
      price: 90,
      point: { segment: 1, progress: 10 / 11 },
    }
  );
  // A level the price is already through at the start point exits there,
  // at that price.
  assert.deepEqual(
    barProtectionExit("long", prices, bar(0, 100, 111, 89, 100), {
      point: { segment: 1, progress: 1 },
      price: 89,
    }),
    {
      side: "long",
      cause: "stop_loss",
      level: 90,
      price: 89,
      point: { segment: 1, progress: 1 },
    }
  );
  // Past the low only the take-profit is left on the path.
  assert.deepEqual(
    barProtectionExit("long", prices, bar(0, 100, 111, 89, 100), {
      point: { segment: 2, progress: 0.5 },
      price: 100,
    }),
    {
      side: "long",
      cause: "take_profit",
      level: 110,
      price: 110,
      point: { segment: 2, progress: 21 / 22 },
    }
  );
  assert.deepEqual(priceProtectionExit("long", prices, 110), {
    side: "long",
    cause: "take_profit",
    level: 110,
    price: 110,
  });
  assert.equal(
    priceProtectionExit("short", { takeProfit: null, stopLoss: 105 }, 104.9),
    null
  );
});

test("bar completion and the end of the run: extremes, hourly rows, closes at the last close", () => {
  const account = newAccount();
  market(account, {}, 100);
  rest(account, { mark: "never", price: 50 });
  account.processBar(bar(0, 100, 111, 99, 110));
  const row = account.completeBar(MINUTE, 110);
  near(row.pnl, 10 - 0.1);
  near(account.positions.get("long")?.maxProfit ?? 0, 9.9);
  const [closed, ...others] = account.finish(2 * MINUTE, 120);
  assert.deepEqual(others, []);
  const end = execution(closed);
  assert.equal(end.note, END_OF_RUN_NOTE);
  assert.equal(end.mark, "backtest-end-1");
  assert.equal(end.price, 120);
  assert.equal(end.time, 2 * MINUTE);
  near(end.fee, 120 * FEES.market);
  const result = account.result();
  assert.equal(result.pnl.length, 1);
  near(result.pnl[0]?.pnl ?? 0, 20 - 0.1 - 0.12);
  near(result.pnl[0]?.min_pnl ?? 0, 9.9);
  near(result.pnl[0]?.max_pnl ?? 0, 19.78);
  assert.equal(result.positions.length, 1);
  assert.equal(result.positions[0]?.total_profit, 20);
  near(result.positions[0]?.max_profit ?? 0, 19.78);
  assert.deepEqual(
    result.orders.map((order) => [order.mark, order.status]),
    [["never", "new"]]
  );
  assert.equal(result.totals.profit, 20);
  near(result.totals.fee, 0.22);
  assert.equal(result.totals.volume, 220);
});

test("a bar's PnL range is the account at each price of its path; the hourly rows keep the closes", () => {
  const account = newAccount();
  market(account, {}, 100);
  // An up bar: open 100, low 99, high 111, close 110.
  account.processBar(bar(0, 100, 111, 99, 110));
  account.completeBar(MINUTE, 110);
  const { equity, pnl } = account.result();
  near(equity.pnl[0] ?? Number.NaN, 10 - 0.1);
  near(equity.min_pnl[0] ?? Number.NaN, -1 - 0.1);
  near(equity.max_pnl[0] ?? Number.NaN, 11 - 0.1);
  near(equity.long_pnl[0] ?? Number.NaN, 10 - 0.1);
  assert.equal(equity.short_pnl[0], 0);
  // The hourly row's extremes stay those of the bar closes.
  near(pnl[0]?.min_pnl ?? Number.NaN, 9.9);
  near(pnl[0]?.max_pnl ?? Number.NaN, 9.9);
});

test("a bar's PnL range has the account at a fill before and after it; the next bar starts anew", () => {
  const account = newAccount();
  market(account, {}, 100);
  rest(account, {
    mark: "exit",
    side: "sell",
    price: 105,
    reduceOnly: true,
  });
  // Open 100, low 98, then up to 110 through the exit at 105, close 108.
  account.processBar(bar(0, 100, 110, 98, 108));
  account.completeBar(MINUTE, 108);
  const exitFee = 105 * FEES.limit;
  // Flat after the exit: the rest of the bar leaves the PnL where the exit put it.
  account.processBar(bar(MINUTE, 108, 120, 90, 95));
  account.completeBar(2 * MINUTE, 95);
  const { equity } = account.result();
  near(equity.min_pnl[0] ?? Number.NaN, -2 - 0.1);
  // At 105 just before the exit, without its fee.
  near(equity.max_pnl[0] ?? Number.NaN, 5 - 0.1);
  near(equity.pnl[0] ?? Number.NaN, 5 - 0.1 - exitFee);
  near(equity.min_pnl[1] ?? Number.NaN, 5 - 0.1 - exitFee);
  near(equity.max_pnl[1] ?? Number.NaN, 5 - 0.1 - exitFee);
});

test("a bar's PnL range has the account after the handler actions at a vertex", () => {
  const account = newAccount();
  // A down bar: open 100, high 103, low 95, close 96.
  for (const step of account.barSteps(bar(0, 100, 103, 95, 96))) {
    // At the low a handler opens a long at market.
    if (step.kind === "vertex" && step.price === 95) {
      market(account, {}, 95);
    }
  }
  account.completeBar(MINUTE, 96);
  const entryFee = 95 * FEES.market;
  const { equity } = account.result();
  // Right after the entry, before the price moves on.
  near(equity.min_pnl[0] ?? Number.NaN, -entryFee);
  near(equity.max_pnl[0] ?? Number.NaN, 1 - entryFee);
  near(equity.pnl[0] ?? Number.NaN, 1 - entryFee);
});

test("the engine host views: open positions long first and active orders", () => {
  const account = newAccount();
  market(account, { positionSide: "short", side: "sell", mark: "s" }, 100);
  market(account, { mark: "l" }, 100);
  rest(account, { mark: "entry", origin: "position_open", price: 90 });
  assert.deepEqual(
    account
      .positionSnapshots(110)
      .map((snapshot) => [
        snapshot.side,
        snapshot.unrealizedPnl,
        snapshot.leverage,
      ]),
    [
      ["long", 10, 10],
      ["short", -10, 10],
    ]
  );
  assert.deepEqual(
    account.orderSnapshots().map((order) => [order.mark, order.origin]),
    [["entry", "position_open"]]
  );
});

test("every resting order and every fill of a position is listed", () => {
  const account = new SimAccount({ fees: FEES, leverage: 10 });
  rest(account, { mark: "a", price: 95 });
  rest(account, { mark: "b", price: 94 });
  rest(account, { mark: "c", price: 93 });
  account.processBar(bar(MINUTE, 100, 101, 92, 100));
  assert.equal(account.positions.get("long")?.quantity, 3);
  valueOf(account.closePosition("long", 100, 2 * MINUTE, "exit", "close-1"));
  rest(account, { mark: "d", price: 90 }, 2 * MINUTE);
  const result = account.result();
  assert.deepEqual(
    result.orders.map((order) => [order.mark, order.status]),
    [
      ["a", "filled"],
      ["b", "filled"],
      ["c", "filled"],
      ["d", "new"],
    ]
  );
  assert.deepEqual(
    result.positions[0]?.orders.map((order) => [order.mark, order.qty]),
    [
      ["a", 1],
      ["b", 1],
      ["c", 1],
      ["close-1", -3],
    ]
  );
});

/** A step as `vertex@price` or `mark@price`. */
function stepLabel(step: BarStep): string {
  switch (step.kind) {
    case "vertex":
      return `vertex@${step.price}`;
    case "execution":
    case "no_position":
      return `${step.mark}@${step.price}`;
    default:
      return assertNever(step);
  }
}

test("path vertices are the open, both extremes and the close in path order", () => {
  assert.deepEqual(pathVertices(bar(MINUTE, 100, 101, 94, 99)), [
    { kind: "vertex", point: { segment: 0, progress: 0 }, price: 100 },
    { kind: "vertex", point: { segment: 1, progress: 1 }, price: 101 },
    { kind: "vertex", point: { segment: 2, progress: 1 }, price: 94 },
    { kind: "vertex", point: { segment: 3, progress: 1 }, price: 99 },
  ]);
  assert.deepEqual(
    pathVertices(bar(MINUTE, 100, 106, 98, 104)).map((vertex) => vertex.price),
    [100, 98, 106, 104]
  );
});

test("bar steps put each vertex after the fills at or before it", () => {
  const account = newAccount();
  // Opened through at the open, exactly at the low, and between.
  rest(account, { mark: "gap", price: 102 });
  rest(account, { mark: "at-low", price: 94 });
  rest(account, { mark: "between", price: 97 });
  const steps = Array.from(account.barSteps(bar(MINUTE, 100, 101, 94, 99)));
  assert.deepEqual(steps.map(stepLabel), [
    "gap@100",
    "vertex@100",
    "vertex@101",
    "between@97",
    "at-low@94",
    "vertex@94",
    "vertex@99",
  ]);
  // `barFills` is the same walk without the vertices.
  const again = newAccount();
  rest(again, { mark: "between", price: 97 });
  assert.deepEqual(
    again.processBar(bar(MINUTE, 100, 101, 94, 99)).map((fill) => fill.mark),
    ["between"]
  );
});

test("a protection exit set at a vertex applies from that vertex on", () => {
  const account = newAccount();
  market(account, {}, 100);
  const steps = account.barSteps(bar(MINUTE, 100, 103, 95, 96));
  const labels: string[] = [];
  for (const step of steps) {
    labels.push(stepLabel(step));
    // At the high a handler sets a stop-loss; the fall after the high
    // reaches it.
    if (step.kind === "vertex" && step.price === 103) {
      protect(account, "long", { stopLoss: { kind: "price", price: 97 } });
    }
  }
  assert.deepEqual(labels, [
    "vertex@100",
    "vertex@103",
    "stop-loss-1@97",
    "vertex@95",
    "vertex@96",
  ]);
});
