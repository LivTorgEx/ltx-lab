import assert from "node:assert/strict";
import { test } from "node:test";

import { Decimal, orderFingerprint, pendingEntry } from "@ltx-lab/engine";
import { OrderBook, reducesPosition, triggerDirection } from "./orders";
import type { BotPlaceOrderAction, ValueResult } from "@ltx-lab/engine";
import type { PlaceOutcome, RestingOrder, RestingOrderRequest } from "./orders";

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

function decimal(text: string): Decimal {
  return valueOf(Decimal.parse(text));
}

function request(
  overrides: Partial<RestingOrderRequest> = {}
): RestingOrderRequest {
  return {
    mark: "entry",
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
}

function placed(outcome: PlaceOutcome): RestingOrder {
  assert.equal(outcome.kind, "placed");
  return outcome.order;
}

function placeAction(price: string): BotPlaceOrderAction {
  return {
    type: "order.place",
    side: "long",
    orderSide: "buy",
    quantity: decimal("1"),
    price: decimal(price),
    mark: "ladder-1",
    reduceOnly: false,
    note: null,
  };
}

test("orders get increasing ids and a new record", () => {
  const book = new OrderBook();
  const first = placed(valueOf(book.place(request({ mark: "a" }), 1_000)));
  const second = placed(valueOf(book.place(request({ mark: "b" }), 2_000)));
  assert.equal(first.id, 1);
  assert.equal(second.id, 2);
  assert.equal(book.nextId, 3);
  assert.deepEqual(
    book.active().map((order) => order.mark),
    ["a", "b"]
  );
  assert.deepEqual(book.records()[0], {
    id: 1,
    mark: "a",
    position_side: "long",
    side: "buy",
    order_type: "limit",
    price: 95,
    qty: 1,
    filled_qty: 0,
    reduce_only: false,
    placed_at: 1_000,
    ended_at: null,
    status: "new",
    fee: null,
    realized_pnl: null,
    // A book on its own has no bars: a record's bar is its time.
    bar_time: 1_000,
    ended_bar_time: null,
  });
});

test("order.place with the fingerprint of the active order of its mark is a no-op", () => {
  const book = new OrderBook();
  const fingerprint = orderFingerprint(placeAction("95"));
  const first = placed(
    valueOf(book.place(request({ mark: "ladder-1", fingerprint }), 1_000))
  );
  const again = valueOf(
    book.place(request({ mark: "ladder-1", fingerprint }), 2_000)
  );
  assert.deepEqual(again, { kind: "unchanged", order: first });
  assert.equal(book.records().length, 1);
  assert.equal(book.nextId, 2);
});

test("order.place with a changed fingerprint cancels and re-places the order of its mark", () => {
  const book = new OrderBook();
  const before = orderFingerprint(placeAction("95"));
  const after = orderFingerprint(placeAction("94"));
  assert.notEqual(before, after);
  const first = placed(
    valueOf(
      book.place(
        request({ mark: "ladder-1", fingerprint: before, price: 95 }),
        1_000
      )
    )
  );
  const outcome = valueOf(
    book.place(
      request({ mark: "ladder-1", fingerprint: after, price: 94 }),
      2_000
    )
  );
  assert.equal(outcome.kind, "placed");
  if (outcome.kind !== "placed") {
    return;
  }
  assert.deepEqual(outcome.replaced, first);
  assert.equal(outcome.order.id, 2);
  assert.deepEqual(book.active(), [outcome.order]);
  const [old, current] = book.records();
  assert.equal(old?.status, "canceled");
  assert.equal(old?.ended_at, 2_000);
  assert.equal(current?.status, "new");
  assert.equal(current?.price, 94);
});

test("a request without a fingerprint always replaces the active order of its mark", () => {
  const book = new OrderBook();
  placed(valueOf(book.place(request({ mark: "m" }), 1_000)));
  const outcome = valueOf(book.place(request({ mark: "m" }), 2_000));
  assert.equal(outcome.kind, "placed");
  assert.equal(book.active().length, 1);
  assert.equal(book.records().length, 2);
});

test("a filled order frees its mark, so the same request places a new order", () => {
  const book = new OrderBook();
  const fingerprint = orderFingerprint(placeAction("95"));
  const first = placed(
    valueOf(book.place(request({ mark: "ladder-1", fingerprint }), 1_000))
  );
  book.fill(first.id, {
    quantity: 1,
    fee: 0.05,
    realizedPnl: null,
    time: 5_000,
  });
  assert.equal(book.byMark("ladder-1"), undefined);
  const again = valueOf(
    book.place(request({ mark: "ladder-1", fingerprint }), 6_000)
  );
  assert.equal(again.kind, "placed");
  assert.deepEqual(book.records()[0], {
    ...book.records()[0],
    status: "filled",
    filled_qty: 1,
    fee: 0.05,
    realized_pnl: null,
    ended_at: 5_000,
  });
});

test("invalid orders are refused", () => {
  const book = new OrderBook();
  assert.equal(
    messageOf(book.place(request({ mark: "" }), 0)),
    "order mark must not be empty"
  );
  assert.equal(
    messageOf(book.place(request({ price: 0 }), 0)),
    "order entry price must be finite and positive"
  );
  assert.equal(
    messageOf(book.place(request({ quantity: Number.NaN }), 0)),
    "order entry quantity must be finite and positive"
  );
  assert.equal(book.nextId, 1);
});

test("orders are cancelled by id, by mark or all at once", () => {
  const book = new OrderBook();
  const a = placed(valueOf(book.place(request({ mark: "a" }), 0)));
  placed(valueOf(book.place(request({ mark: "b", origin: "grid" }), 0)));
  placed(valueOf(book.place(request({ mark: "c" }), 0)));
  assert.deepEqual(book.cancel(a.id, 10), a);
  assert.equal(book.cancel(a.id, 11), null);
  assert.equal(book.cancelMark("b", 12)?.mark, "b");
  assert.equal(book.cancelMark("missing", 12), null);
  placed(valueOf(book.place(request({ mark: "d", origin: "grid" }), 13)));
  const grid = book.cancelAll(14, (order) => order.origin === "grid");
  assert.deepEqual(
    grid.map((order) => order.mark),
    ["d"]
  );
  assert.deepEqual(
    book.cancelAll(15).map((order) => order.mark),
    ["c"]
  );
  assert.deepEqual(book.active(), []);
  assert.deepEqual(
    book.records().map((record) => [record.mark, record.ended_at]),
    [
      ["a", 10],
      ["b", 12],
      ["c", 15],
      ["d", 14],
    ]
  );
});

test("amending the price re-places the order under its mark with a new id", () => {
  const book = new OrderBook();
  const fingerprint = orderFingerprint(placeAction("95"));
  const first = placed(
    valueOf(
      book.place(
        request({ mark: "ladder-1", origin: "position_open", fingerprint }),
        1_000
      )
    )
  );
  const amended = valueOf(book.amendPrice(first.id, 93, 2_000));
  assert.equal(amended.id, 2);
  assert.equal(amended.mark, "ladder-1");
  assert.equal(amended.origin, "position_open");
  assert.equal(amended.price, 93);
  assert.equal(amended.fingerprint, null);
  assert.equal(amended.placedAt, 2_000);
  assert.deepEqual(book.active(), [amended]);
  assert.equal(book.records()[0]?.status, "canceled");
  assert.equal(
    messageOf(book.amendPrice(first.id, 92, 3_000)),
    "order 1 is not active"
  );
  // The dropped fingerprint makes the next identical order.place re-place it.
  const outcome = valueOf(
    book.place(request({ mark: "ladder-1", fingerprint }), 4_000)
  );
  assert.equal(outcome.kind, "placed");
});

test("snapshots feed the engine's pending-entry rule", () => {
  const book = new OrderBook();
  placed(
    valueOf(
      book.place(
        request({ mark: "open-1", origin: "position_open", price: 95 }),
        0
      )
    )
  );
  placed(
    valueOf(
      book.place(
        request({
          mark: "tp",
          origin: "order_place",
          side: "sell",
          price: 110,
        }),
        0
      )
    )
  );
  const snapshots = book.snapshots();
  assert.deepEqual(snapshots[0], {
    mark: "open-1",
    origin: "position_open",
    positionSide: "long",
    side: "buy",
    orderType: "limit",
    status: "new",
    price: 95,
    quantity: 1,
    filledQuantity: 0,
    reduceOnly: false,
  });
  assert.equal(
    valueOf(pendingEntry(snapshots, "long", "position.cancel")).mark,
    "open-1"
  );
  assert.equal(
    messageOf(pendingEntry(snapshots, "short", "position.cancel")),
    "position.cancel found no pending short entry"
  );
});

test("trigger directions and reducing sides", () => {
  assert.equal(triggerDirection({ side: "buy", orderType: "limit" }), "down");
  assert.equal(triggerDirection({ side: "sell", orderType: "limit" }), "up");
  assert.equal(
    triggerDirection({ side: "buy", orderType: "stop_market" }),
    "up"
  );
  assert.equal(
    triggerDirection({ side: "sell", orderType: "stop_market" }),
    "down"
  );
  assert.equal(
    reducesPosition({ positionSide: "long", side: "buy", reduceOnly: false }),
    false
  );
  assert.equal(
    reducesPosition({ positionSide: "long", side: "sell", reduceOnly: false }),
    true
  );
  assert.equal(
    reducesPosition({ positionSide: "short", side: "sell", reduceOnly: true }),
    true
  );
  assert.equal(
    reducesPosition({ positionSide: "short", side: "buy", reduceOnly: false }),
    true
  );
});
