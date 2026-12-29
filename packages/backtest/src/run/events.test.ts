import assert from "node:assert/strict";
import { test } from "node:test";

import { compileBotProgram, formatEngineError } from "@ltx-lab/engine";
import { SimAccount } from "../sim/fills";
import {
  MAX_EVENT_DEPTH,
  RunEventQueue,
  executionOrderUpdate,
  executionPositionEvents,
  handlerLabel,
  restingOrderUpdate,
} from "./events";
import type { BotHandlerTable } from "@ltx-lab/engine";
import type { Execution } from "../sim/fills";
import type { RestingOrder } from "../sim/orders";
import type { QueuedEvent } from "./events";

const SYMBOL = "exchange#base-quote#swap";

function handlers(...source: string[]): BotHandlerTable {
  const compiled = compileBotProgram(
    ["fn main():", "    return None", "", ...source].join("\n")
  );
  if (!compiled.ok) {
    throw new Error(formatEngineError(compiled.error));
  }
  return compiled.program.handlers;
}

const EVERY_EVENT = handlers(
  "@on_order_update()",
  "fn on_order(order):",
  "    return None",
  "",
  "@on_position_opened()",
  "fn on_opened(position):",
  "    return None",
  "",
  "@on_position_closed()",
  "fn on_closed(position):",
  "    return None",
  "",
  "@on_position_update()",
  "fn on_update():",
  "    return None"
);

function account(): SimAccount {
  return new SimAccount({ fees: { market: 0.001, limit: 0 }, leverage: 1 });
}

function marketExecution(
  sim: SimAccount,
  side: "buy" | "sell",
  quantity: number,
  price: number,
  time: number
): Execution {
  const filled = sim.executeMarket(
    {
      positionSide: "long",
      side,
      quantity,
      reduceOnly: side === "sell",
      mark: `m-${time}`,
      note: null,
    },
    price,
    time
  );
  if (!filled.ok || filled.value.kind !== "execution") {
    throw new Error("expected an execution");
  }
  return filled.value;
}

function restingOrder(
  sim: SimAccount,
  orderType: "limit" | "stop_market"
): RestingOrder {
  const placed = sim.orders.place(
    {
      mark: `rest-${orderType}`,
      origin: "order_place",
      positionSide: "long",
      side: "buy",
      orderType,
      price: 95,
      quantity: 2,
      reduceOnly: false,
      note: null,
      fingerprint: null,
    },
    1_000
  );
  if (!placed.ok || placed.value.kind !== "placed") {
    throw new Error("expected a placed order");
  }
  return placed.value.order;
}

function kinds(queue: RunEventQueue): string[] {
  const found: string[] = [];
  for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
    found.push(
      next.input.kind === "order_update"
        ? `order_update:${next.input.order.status}:${next.input.order.exchangeOrderId}`
        : next.input.kind
    );
  }
  return found;
}

test("handler labels name the handler of markers and diagnostics", () => {
  assert.equal(handlerLabel({ kind: "main", functionName: "main" }), "main");
  assert.equal(
    handlerLabel({ kind: "signal", functionName: "on_grid_signal" }),
    "on_signal"
  );
  assert.equal(
    handlerLabel({ kind: "signal", functionName: null }),
    "on_signal"
  );
  assert.equal(
    handlerLabel({ kind: "indicator", functionName: "f", timeframe: 300 }),
    "on_indicator(300)"
  );
  assert.equal(
    handlerLabel({ kind: "event", functionName: "f", event: "order_update" }),
    "on_order_update"
  );
  assert.equal(
    handlerLabel({ kind: "action", functionName: "f", code: "grid" }),
    "on_action(grid)"
  );
});

test("resting order updates carry the limit or the trigger price", () => {
  const sim = account();
  const limit = restingOrder(sim, "limit");
  assert.deepEqual(restingOrderUpdate(limit, "new", SYMBOL, 2_000), {
    exchangeOrderId: String(limit.id),
    clientOrderId: "rest-limit",
    symbolKey: SYMBOL,
    side: "buy",
    positionSide: "long",
    orderType: "limit",
    status: "new",
    quantity: 2,
    filledQuantity: 0,
    price: 95,
    triggerPrice: null,
    triggerPriceSource: null,
    averagePrice: null,
    commission: null,
    realizedProfit: null,
    updatedAt: 2_000,
  });
  const stop = restingOrder(sim, "stop_market");
  const update = restingOrderUpdate(stop, "canceled", SYMBOL, 3_000);
  assert.equal(update.status, "canceled");
  assert.equal(update.price, null);
  assert.equal(update.triggerPrice, 95);
  assert.equal(update.triggerPriceSource, "last");
});

test("a fill update reports the fee as a paid commission and the gross profit", () => {
  const sim = account();
  const entry = marketExecution(sim, "buy", 2, 100, 1_000);
  const opened = executionOrderUpdate(entry, SYMBOL, "market-1");
  assert.equal(opened.status, "filled");
  assert.equal(opened.exchangeOrderId, "market-1");
  assert.equal(opened.clientOrderId, "m-1000");
  assert.equal(opened.filledQuantity, 2);
  assert.equal(opened.averagePrice, 100);
  assert.equal(opened.commission, -0.2);
  assert.equal(opened.realizedProfit, 0);

  const exit = marketExecution(sim, "sell", 2, 110, 2_000);
  const closed = executionOrderUpdate(exit, SYMBOL, "market-2");
  assert.equal(closed.realizedProfit, 20);
  assert.ok(typeof closed.commission === "number" && closed.commission < 0);

  const free = new SimAccount({ fees: { market: 0, limit: 0 }, leverage: 1 });
  const zero = executionOrderUpdate(
    marketExecution(free, "buy", 1, 100, 1_000),
    SYMBOL,
    "market-1"
  );
  assert.ok(Object.is(zero.commission, 0), "a zero fee is never -0");
});

test("position events follow the live order: opened or closed, then update", () => {
  const sim = account();
  const opened = executionPositionEvents(
    marketExecution(sim, "buy", 2, 100, 1)
  );
  assert.deepEqual(
    opened.map((event) => event.kind),
    ["position_opened", "position_update"]
  );
  const added = executionPositionEvents(marketExecution(sim, "buy", 1, 101, 2));
  assert.deepEqual(
    added.map((event) => event.kind),
    ["position_update"]
  );
  const closed = executionPositionEvents(
    marketExecution(sim, "sell", 3, 105, 3)
  );
  assert.deepEqual(
    closed.map((event) => event.kind),
    ["position_closed", "position_update"]
  );
  const [first] = closed;
  assert.ok(first !== undefined && first.kind === "position_closed");
  // The closed position keeps the size and entry it had.
  assert.equal(first.position.closed, true);
  assert.equal(first.position.quantity, 3);
  assert.ok(first.position.entryPrice > 100);
});

test("the queue keeps only events with a handler; market orders get their own ids", () => {
  const sim = account();
  const onlyOrders = new RunEventQueue(
    handlers("@on_order_update()", "fn on_order(order):", "    return None"),
    SYMBOL
  );
  onlyOrders.filled(marketExecution(sim, "buy", 1, 100, 1));
  onlyOrders.filled(marketExecution(sim, "sell", 1, 100, 2));
  assert.deepEqual(kinds(onlyOrders), [
    "order_update:filled:market-1",
    "order_update:filled:market-2",
  ]);

  const none = new RunEventQueue(handlers(), SYMBOL);
  none.filled(marketExecution(sim, "buy", 1, 100, 3));
  assert.equal(none.length, 0);

  // A run without a program has no handlers: nothing is ever queued.
  const noProgram = new RunEventQueue(null, SYMBOL);
  const seeded = account();
  const resting = restingOrder(seeded, "limit");
  noProgram.placed(resting, 3);
  noProgram.cancelled(resting, 3);
  noProgram.filled(marketExecution(seeded, "buy", 1, 100, 3));
  assert.equal(noProgram.length, 0);
  assert.equal(noProgram.dropped, 0);

  const all = new RunEventQueue(EVERY_EVENT, SYMBOL);
  const order = restingOrder(sim, "limit");
  all.placed(order, 4);
  all.cancelled(order, 5);
  all.filled(marketExecution(sim, "sell", 1, 100, 6));
  assert.deepEqual(kinds(all), [
    `order_update:new:${order.id}`,
    `order_update:canceled:${order.id}`,
    "order_update:filled:market-1",
    "position_closed",
    "position_update",
  ]);
});

test("events caused by handlers are one level deeper and cut past the depth limit", () => {
  const sim = account();
  const queue = new RunEventQueue(EVERY_EVENT, SYMBOL);
  const order = restingOrder(sim, "limit");
  queue.placed(order, 1);
  let parent: QueuedEvent | undefined = queue.shift();
  assert.equal(parent?.depth, 0);
  for (let level = 1; level <= MAX_EVENT_DEPTH; level += 1) {
    assert.ok(parent !== undefined);
    queue.withParent(parent, () => queue.cancelled(order, level));
    const next = queue.shift();
    assert.equal(next?.depth, level);
    parent = next;
  }
  assert.ok(parent !== undefined);
  queue.withParent(parent, () => queue.placed(order, 999));
  assert.equal(queue.length, 0);
  assert.equal(queue.dropped, 1);
  // Account events after the handler are back at depth 0.
  queue.placed(order, 1_000);
  assert.equal(queue.shift()?.depth, 0);
  queue.placed(order, 1_001);
  queue.placed(order, 1_002);
  assert.equal(queue.clear(), 2);
});
