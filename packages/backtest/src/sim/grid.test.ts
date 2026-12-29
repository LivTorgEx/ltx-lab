import assert from "node:assert/strict";
import { test } from "node:test";

import { Decimal } from "@ltx-lab/engine";
import { SimAccount } from "./fills";
import {
  GRID_ENTRY_NOTE,
  GRID_LEVEL_NOTE,
  GRID_REBALANCE_NOTE,
  GRID_SEED_MISMATCH_NOTE,
  GRID_VISIBLE_LEVELS,
  GridRuntime,
  gridDesiredLevels,
  gridEntryMark,
  gridLevelMark,
  gridLevelOrderPlan,
  gridLevelsToPlace,
  gridPriceIndexIsAnomaly,
  gridVisibleLevels,
  parseGridLevelMark,
} from "./grid";
import type {
  BotDirection,
  GridAction,
  GridUpdateAction,
  ValueResult,
} from "@ltx-lab/engine";
import type { BacktestMarginMode, BacktestSeedGrid } from "../protocol";
import type { Execution, FillOutcome } from "./fills";
import type {
  GridFill,
  GridOrderWindow,
  GridRebalance,
  GridRuntimeSymbol,
  GridStartOutcome,
} from "./grid";
import type { RestingOrder } from "./orders";
import type { SimBar } from "./pricePath";

const FEES = { market: 0.001, limit: 0.0005 };
const MINUTE = 60_000;

function decimal(text: string): Decimal {
  const parsed = Decimal.parse(text);
  if (!parsed.ok) {
    throw new Error(parsed.message);
  }
  return parsed.value;
}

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

function symbol(overrides: Partial<GridRuntimeSymbol> = {}): GridRuntimeSymbol {
  return {
    priceTickSize: decimal("0.1"),
    qtyStepSize: decimal("0.001"),
    minOrderQty: null,
    maxOrderQty: null,
    minNotional: null,
    ...overrides,
  };
}

/** Levels 90, 95, 100, 105, 110; 1000 / 500 = 2 per level. */
function action(overrides: Partial<GridAction> = {}): GridAction {
  return {
    side: "long",
    lower: 90,
    upper: 110,
    count: 4,
    spacing: "arithmetic",
    amount: decimal("1000"),
    ...overrides,
  };
}

/** Levels 90, 91, …, 110 (21); 2100 / 2100 = 1 per level. */
function wide(overrides: Partial<GridAction> = {}): GridAction {
  return action({ count: 20, amount: decimal("2100"), ...overrides });
}

type Setup = { readonly account: SimAccount; readonly grid: GridRuntime };

function setup(
  options: {
    readonly direction?: BotDirection;
    readonly symbol?: Partial<GridRuntimeSymbol>;
    readonly marginMode?: BacktestMarginMode;
  } = {}
): Setup {
  const account = new SimAccount({ fees: FEES, leverage: 10 });
  const grid = new GridRuntime({
    account,
    symbol: symbol(options.symbol),
    direction: options.direction ?? "both",
    marginMode: options.marginMode ?? null,
  });
  return { account, grid };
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

type Started = Extract<GridStartOutcome, { kind: "started" }>;
type Rebuilt = Extract<GridStartOutcome, { kind: "rebuilt" }>;

function started(result: ValueResult<GridStartOutcome>): Started {
  const outcome = valueOf(result);
  if (outcome.kind !== "started") {
    throw new Error(`expected a started grid, got ${outcome.kind}`);
  }
  return outcome;
}

function rebuilt(result: ValueResult<GridStartOutcome>): Rebuilt {
  const outcome = valueOf(result);
  if (outcome.kind !== "rebuilt") {
    throw new Error(`expected a rebuilt grid, got ${outcome.kind}`);
  }
  return outcome;
}

function execution(outcome: FillOutcome | null | undefined): Execution {
  if (outcome === null || outcome === undefined) {
    throw new Error("expected a fill outcome");
  }
  if (outcome.kind !== "execution") {
    throw new Error("expected an execution");
  }
  return outcome;
}

function only<T>(items: readonly T[]): T {
  const [item, ...rest] = items;
  if (item === undefined || rest.length > 0) {
    throw new Error(`expected one item, got ${items.length}`);
  }
  return item;
}

/** Active orders as `mark side price xqty [reduce]`, in placement order. */
function book(account: SimAccount): string[] {
  return account.orders
    .active()
    .map(
      (order) =>
        `${order.mark} ${order.side} ${order.price} x${order.quantity}${
          order.reduceOnly ? " reduce" : ""
        }`
    );
}

function marks(orders: readonly RestingOrder[]): string[] {
  return orders.map((order) => order.mark);
}

function sortedMarks(orders: readonly RestingOrder[]): string[] {
  return marks(orders).sort();
}

function orderOf(account: SimAccount, mark: string): RestingOrder {
  const order = account.orders.byMark(mark);
  if (order === undefined) {
    throw new Error(`no active order ${mark}`);
  }
  return order;
}

/** A market fill of the program on the long side, booked as the runner does. */
function programFill(
  { account, grid }: Setup,
  side: "buy" | "sell",
  quantity: number,
  price: number,
  time: number
): Execution {
  const outcome = execution(
    valueOf(
      account.executeMarket(
        {
          positionSide: "long",
          side,
          quantity,
          reduceOnly: side === "sell",
          mark: `program-${side}`,
          note: null,
        },
        price,
        time
      )
    )
  );
  grid.onFill(outcome, time);
  return outcome;
}

type BarRun = {
  readonly fills: FillOutcome[];
  readonly grids: GridFill[];
  readonly rebalances: GridRebalance[];
};

/**
 * Runs one bar as the runner does: `onFill` after every fill, the rebalance
 * at every path vertex (its fills booked through `onFill` too).
 */
function runBar({ account, grid }: Setup, candle: SimBar): BarRun {
  const fills: FillOutcome[] = [];
  const grids: GridFill[] = [];
  const rebalances: GridRebalance[] = [];
  for (const step of account.barSteps(candle)) {
    if (step.kind === "vertex") {
      for (const rebalance of grid.rebalanceAt(step.price, candle.timestamp)) {
        rebalances.push(rebalance);
        grid.onFill(rebalance.execution, candle.timestamp);
      }
      continue;
    }
    fills.push(step);
    const fill = grid.onFill(step, candle.timestamp);
    if (fill !== null) {
      grids.push(fill);
    }
  }
  return { fills, grids, rebalances };
}

function update(
  side: GridUpdateAction["side"],
  change: GridUpdateAction["update"],
  raiseIfMissing = false
): GridUpdateAction {
  return { side, update: change, raiseIfMissing };
}

function window(overrides: Partial<GridOrderWindow> = {}): GridOrderWindow {
  return {
    side: "long",
    gridLength: 11,
    currentIndex: 5,
    entryFilled: true,
    hasOpenPosition: true,
    ...overrides,
  };
}

function plan(order: GridOrderWindow, index: number): string {
  const level = gridLevelOrderPlan(order, index);
  return level === null
    ? "none"
    : `${level.side}${level.reduceOnly ? " reduce" : ""}`;
}

// ---------------------------------------------------------------------------
// Live rules as pure functions

test("the window spans four levels below the cursor and three above it", () => {
  assert.equal(GRID_VISIBLE_LEVELS, 4);
  assert.deepEqual(gridVisibleLevels(5, 11), { start: 1, end: 9 });
  assert.deepEqual(gridVisibleLevels(0, 11), { start: 0, end: 4 });
  assert.deepEqual(gridVisibleLevels(10, 11), { start: 6, end: 11 });
  assert.deepEqual(gridVisibleLevels(2, 5), { start: 0, end: 5 });
});

test("a price index is an anomaly only outside the window", () => {
  assert.equal(gridPriceIndexIsAnomaly(5, 0, 11), true);
  assert.equal(gridPriceIndexIsAnomaly(5, 1, 11), false);
  assert.equal(gridPriceIndexIsAnomaly(5, 8, 11), false);
  assert.equal(gridPriceIndexIsAnomaly(5, 9, 11), true);
  assert.equal(gridPriceIndexIsAnomaly(0, 0, 0), false);
  assert.equal(gridPriceIndexIsAnomaly(11, 0, 11), false);
  assert.equal(gridPriceIndexIsAnomaly(5, 11, 11), false);
});

test("level orders: above sells, below buys, the closing side needs a position", () => {
  assert.deepEqual(
    [4, 5, 6].map((index) => plan(window(), index)),
    ["buy", "none", "sell reduce"]
  );
  assert.deepEqual(
    [4, 6].map((index) => plan(window({ hasOpenPosition: false }), index)),
    ["buy", "none"]
  );
  assert.deepEqual(
    [4, 6].map((index) => plan(window({ side: "short" }), index)),
    ["buy reduce", "sell"]
  );
  assert.deepEqual(
    [4, 6].map((index) =>
      plan(window({ side: "short", hasOpenPosition: false }), index)
    ),
    ["none", "sell"]
  );
  assert.deepEqual(gridDesiredLevels(window()), [1, 2, 3, 4, 6, 7, 8]);
  assert.deepEqual(
    gridDesiredLevels(window({ hasOpenPosition: false })),
    [1, 2, 3, 4]
  );
});

test("the cursor level holds only the range entry at the boundary before the entry fills", () => {
  const flat = { gridLength: 5, entryFilled: false, hasOpenPosition: false };
  assert.equal(plan(window({ ...flat, currentIndex: 4 }), 4), "buy");
  assert.equal(plan(window({ ...flat, currentIndex: 2 }), 2), "none");
  assert.equal(
    plan(window({ ...flat, side: "short", currentIndex: 0 }), 0),
    "sell"
  );
  assert.equal(
    plan(window({ ...flat, side: "short", currentIndex: 4 }), 4),
    "none"
  );
  // Filled or holding a position: never an order at the cursor.
  assert.equal(
    plan(window({ ...flat, currentIndex: 4, entryFilled: true }), 4),
    "none"
  );
  assert.equal(
    plan(window({ ...flat, currentIndex: 4, hasOpenPosition: true }), 4),
    "none"
  );
});

test("reduce levels are placed nearest first while the position still covers them", () => {
  const missing = [1, 2, 3, 4, 6, 7, 8];
  assert.deepEqual(
    gridLevelsToPlace(window(), missing, 2.5, 1),
    [1, 2, 3, 4, 6, 7]
  );
  assert.deepEqual(gridLevelsToPlace(window(), missing, 0, 1), [1, 2, 3, 4]);
  assert.deepEqual(gridLevelsToPlace(window(), missing, 3, 1), missing);
  // Levels without an order (the cursor, closing levels when flat) are not
  // placed.
  assert.deepEqual(
    gridLevelsToPlace(window({ hasOpenPosition: false }), [5, 6, 7], 3, 1),
    []
  );
});

// ---------------------------------------------------------------------------
// Start

test("a long grid buys its entry levels at the reference price and rests the window", () => {
  const fixture = setup();
  const outcome = started(fixture.grid.start(action(), 100, MINUTE));

  assert.equal(outcome.session.id, 1);
  assert.equal(outcome.session.side, "long");
  assert.deepEqual(outcome.session.prices, [90, 95, 100, 105, 110]);
  assert.equal(outcome.session.currentIndex, 2);
  assert.equal(outcome.session.quantityPerLevel, 2);
  assert.equal(outcome.session.entryFilled, true);
  assert.equal(outcome.session.startedAt, MINUTE);
  assert.equal(outcome.notModelled, null);

  const entry = execution(outcome.entry);
  assert.equal(entry.mark, gridEntryMark(1));
  assert.equal(entry.note, GRID_ENTRY_NOTE);
  assert.equal(entry.cause, "market");
  assert.equal(entry.side, "buy");
  assert.equal(entry.quantity, 4);
  assert.equal(entry.price, 100);
  near(entry.fee, 4 * 100 * FEES.market);

  assert.deepEqual(book(fixture.account), [
    "grid-1-0 buy 90 x2",
    "grid-1-1 buy 95 x2",
    "grid-1-3 sell 105 x2 reduce",
    "grid-1-4 sell 110 x2 reduce",
  ]);
  assert.deepEqual(marks(outcome.orders.placed), [
    "grid-1-0",
    "grid-1-1",
    "grid-1-3",
    "grid-1-4",
  ]);
  assert.deepEqual(outcome.orders.cancelled, []);
  assert.ok(
    fixture.account.orders
      .active()
      .every(
        (order) => order.note === GRID_LEVEL_NOTE && order.origin === "grid"
      )
  );
});

test("cursor 5 rests levels 1 to 4 and 6 to 8", () => {
  const fixture = setup();
  const outcome = started(fixture.grid.start(wide(), 95, 0));
  assert.equal(outcome.session.currentIndex, 5);
  assert.equal(execution(outcome.entry).quantity, 15);
  assert.deepEqual(book(fixture.account), [
    "grid-1-1 buy 91 x1",
    "grid-1-2 buy 92 x1",
    "grid-1-3 buy 93 x1",
    "grid-1-4 buy 94 x1",
    "grid-1-6 sell 96 x1 reduce",
    "grid-1-7 sell 97 x1 reduce",
    "grid-1-8 sell 98 x1 reduce",
  ]);
});

test("a short grid sells its entry levels and rests reduce-only buys below the cursor", () => {
  const fixture = setup();
  const outcome = started(
    fixture.grid.start(action({ side: "short" }), 100, 0)
  );
  const entry = execution(outcome.entry);
  assert.equal(entry.side, "sell");
  assert.equal(entry.quantity, 4);
  assert.deepEqual(book(fixture.account), [
    "grid-1-0 buy 90 x2 reduce",
    "grid-1-1 buy 95 x2 reduce",
    "grid-1-3 sell 105 x2",
    "grid-1-4 sell 110 x2",
  ]);
});

test("a grid at its boundary waits for its range entry; the entry fill sets entryFilled", () => {
  const fixture = setup();
  const outcome = started(fixture.grid.start(action(), 112, 0));
  assert.equal(outcome.entry, null);
  assert.equal(outcome.session.currentIndex, 4);
  assert.equal(outcome.session.entryFilled, false);
  assert.equal(fixture.account.positions.get("long"), undefined);
  assert.deepEqual(book(fixture.account), [
    "grid-1-0 buy 90 x2",
    "grid-1-1 buy 95 x2",
    "grid-1-2 buy 100 x2",
    "grid-1-3 buy 105 x2",
    "grid-1-4 buy 110 x2",
  ]);
  // No rebalance while the session waits, however far the price is.
  assert.deepEqual(fixture.grid.rebalanceAt(80, 0), []);
  assert.equal(fixture.grid.session("long")?.currentIndex, 4);

  // O-H-L-C: the fall 113 → 109 reaches the range entry at 110.
  const run = runBar(fixture, bar(MINUTE, 112, 113, 109, 111));
  assert.deepEqual(
    run.fills.map((fill) => execution(fill).mark),
    ["grid-1-4"]
  );
  const fill = only(run.grids);
  assert.equal(fill.level, 4);
  assert.equal(fill.session.entryFilled, true);
  assert.equal(fill.session.currentIndex, 4);
  assert.deepEqual(fill.orders, { cancelled: [], placed: [] });
  assert.deepEqual(run.rebalances, []);
  assert.equal(fixture.account.positions.get("long")?.quantity, 2);

  const short = setup();
  const waiting = started(short.grid.start(action({ side: "short" }), 85, 0));
  assert.equal(waiting.entry, null);
  assert.equal(waiting.session.currentIndex, 0);
  assert.deepEqual(book(short.account), [
    "grid-1-0 sell 90 x2",
    "grid-1-1 sell 95 x2",
    "grid-1-2 sell 100 x2",
    "grid-1-3 sell 105 x2",
  ]);
});

test("closing levels rest only while the side holds a position", () => {
  const fixture = setup();
  started(fixture.grid.start(action(), 100, 0));
  const closed = valueOf(
    fixture.account.closePosition("long", 101, MINUTE, "manual", "close-1")
  );
  const fill = fixture.grid.onFill(execution(closed), MINUTE);
  assert.equal(fill?.level, null);
  assert.deepEqual(sortedMarks(fill?.orders.cancelled ?? []), [
    "grid-1-3",
    "grid-1-4",
  ]);
  assert.deepEqual(fill?.orders.placed, []);
  assert.deepEqual(book(fixture.account), [
    "grid-1-0 buy 90 x2",
    "grid-1-1 buy 95 x2",
  ]);
  assert.equal(fixture.grid.session("long")?.entryFilled, true);
  assert.equal(fixture.grid.session("long")?.currentIndex, 2);
});

test("reduce levels leave out what resting reducing orders already reserve", () => {
  const fixture = setup();
  started(fixture.grid.start(action(), 100, 0));
  // A program take-profit reserves 2 of the position of 4.
  valueOf(
    fixture.account.orders.place(
      {
        mark: "tp",
        origin: "order_place",
        positionSide: "long",
        side: "sell",
        orderType: "limit",
        price: 120,
        quantity: 2,
        reduceOnly: true,
        note: null,
        fingerprint: null,
      },
      0
    )
  );

  // O-L-H-C: the sell at 105 fills; position 2, cursor 3, buy 100 placed.
  const up = runBar(fixture, bar(MINUTE, 100, 106, 100, 105));
  assert.deepEqual(
    up.fills.map((fill) => execution(fill).mark),
    ["grid-1-3"]
  );
  assert.equal(fixture.grid.session("long")?.currentIndex, 3);
  assert.deepEqual(marks(only(up.grids).orders.placed), ["grid-1-2"]);

  // O-H-L-C: the buy at 100 fills; position 4, cursor 2. Level 3 would sell
  // 2 more, but the level at 110 and the take-profit hold all 4.
  const down = runBar(fixture, bar(2 * MINUTE, 104, 104, 99, 100));
  assert.deepEqual(
    down.fills.map((fill) => execution(fill).mark),
    ["grid-1-2"]
  );
  assert.equal(fixture.account.positions.get("long")?.quantity, 4);
  assert.equal(fixture.grid.session("long")?.currentIndex, 2);
  assert.deepEqual(only(down.grids).orders.placed, []);
  assert.deepEqual(book(fixture.account), [
    "grid-1-0 buy 90 x2",
    "grid-1-1 buy 95 x2",
    "grid-1-4 sell 110 x2 reduce",
    "tp sell 120 x2 reduce",
  ]);
});

test("a level fill moves the cursor; its counter order fills from the next bar", () => {
  const fixture = setup();
  started(fixture.grid.start(action(), 100, 0));

  // O-L-H-C: 99 → 94 fills the buy at 95; the counter sell at 100 is placed
  // meanwhile and the way up reaches it, but it waits for the next bar.
  const first = runBar(fixture, bar(MINUTE, 99, 101, 94, 100));
  assert.deepEqual(
    first.fills.map((outcome) => execution(outcome).mark),
    ["grid-1-1"]
  );
  assert.equal(only(first.grids).level, 1);
  assert.deepEqual(marks(only(first.grids).orders.placed), ["grid-1-2"]);
  assert.deepEqual(book(fixture.account), [
    "grid-1-0 buy 90 x2",
    "grid-1-3 sell 105 x2 reduce",
    "grid-1-4 sell 110 x2 reduce",
    "grid-1-2 sell 100 x2 reduce",
  ]);
  assert.equal(fixture.account.positions.get("long")?.quantity, 6);
  assert.equal(fixture.grid.session("long")?.currentIndex, 1);

  const second = runBar(fixture, bar(2 * MINUTE, 99.8, 100.6, 99.5, 100.2));
  const counter = execution(only(second.fills));
  assert.equal(counter.mark, "grid-1-2");
  assert.equal(counter.price, 100);
  assert.equal(counter.reduce, true);
  assert.equal(counter.note, GRID_LEVEL_NOTE);
  // Entry 4 @ 100 and 2 @ 95: average 98.333…; 2 sold at 100.
  near(counter.realizedPnl ?? 0, 2 * (100 - 590 / 6));
  assert.equal(fixture.account.positions.get("long")?.quantity, 4);
  assert.equal(fixture.grid.session("long")?.currentIndex, 2);
  assert.deepEqual(marks(only(second.grids).orders.placed), ["grid-1-1"]);
  assert.deepEqual(only(second.grids).orders.cancelled, []);
});

test("levels whose notional is below min_notional are skipped", () => {
  // 2 × 90 = 180 is below 190; 2 × 95 = 190 is not.
  const fixture = setup({ symbol: { minNotional: decimal("190") } });
  started(fixture.grid.start(action(), 100, 0));
  assert.deepEqual(marks(fixture.account.orders.active()), [
    "grid-1-1",
    "grid-1-3",
    "grid-1-4",
  ]);
});

test("a short grid in cash margin mode is refused; a long grid starts", () => {
  const fixture = setup({ marginMode: "cash" });
  assert.equal(
    messageOf(fixture.grid.start(action({ side: "short" }), 100, 0)),
    "Grid short entries are not supported in cash margin mode"
  );
  assert.equal(fixture.grid.hasActiveGrid("short"), false);
  assert.deepEqual(fixture.account.orders.active(), []);
  assert.equal(fixture.account.positions.get("short"), undefined);
  assert.equal(started(fixture.grid.start(action(), 100, 0)).session.id, 1);

  const isolated = setup({ marginMode: "isolated" });
  started(isolated.grid.start(action({ side: "short" }), 100, 0));
});

test("a start on a side the bot direction excludes is ignored", () => {
  const fixture = setup({ direction: "short" });
  const outcome = valueOf(fixture.grid.start(action(), 100, 0));
  assert.deepEqual(outcome, { kind: "ignored", side: "long" });
  assert.equal(fixture.grid.hasActiveGrid("long"), false);
  assert.deepEqual(fixture.account.orders.active(), []);
  assert.equal(fixture.account.positions.get("long"), undefined);
});

test("a failing start changes nothing", () => {
  const fixture = setup();
  assert.match(
    messageOf(fixture.grid.start(action({ amount: decimal("0.4") }), 100, 0)),
    /^Grid quantity per level estimate 0\.0008 rounds down to 0 at quantity step 0\.001; minimum executable quantity is 0\.001$/
  );
  assert.equal(
    messageOf(fixture.grid.start(action({ amount: Decimal.ZERO }), 100, 0)),
    "Grid USD/USDT amount must be positive"
  );
  assert.equal(
    messageOf(fixture.grid.start(action(), 0, 0)),
    "current market price must be finite and positive"
  );
  assert.equal(
    messageOf(fixture.grid.start(action({ count: 1 }), 100, 0)),
    "Grid level count must be between 2 and 1000"
  );
  assert.deepEqual(fixture.grid.sessions(), []);
  assert.deepEqual(fixture.account.orders.active(), []);
  assert.equal(fixture.account.positions.get("long"), undefined);
  assert.equal(started(fixture.grid.start(action(), 100, 0)).session.id, 1);
});

test("a start while the side holds a position keeps it and notes that live adopts or refuses it", () => {
  const fixture = setup();
  programFill(fixture, "buy", 1, 100, 0);
  const outcome = started(fixture.grid.start(action(), 100, 0));
  assert.equal(
    outcome.notModelled,
    "long Grid started while a long position was open: live adopts or refuses that position; the browser keeps it and plans the grid at the current price"
  );
  assert.equal(execution(outcome.entry).quantity, 4);
  assert.equal(fixture.account.positions.get("long")?.quantity, 5);
  assert.equal(
    started(fixture.grid.start(action({ side: "short" }), 100, 0)).notModelled,
    null
  );
});

test("a second start plans the session again without an entry (live)", () => {
  const fixture = setup();
  started(fixture.grid.start(action(), 100, MINUTE));

  const same = rebuilt(fixture.grid.start(action(), 105, 2 * MINUTE));
  assert.equal(same.session.id, 1);
  assert.equal(same.session.currentIndex, 3);
  assert.equal(same.session.entryFilled, true);
  assert.equal(same.session.startedAt, MINUTE);
  assert.equal(same.session.updatedAt, 2 * MINUTE);
  assert.deepEqual(marks(same.orders.cancelled), ["grid-1-3"]);
  assert.deepEqual(marks(same.orders.placed), ["grid-1-2"]);
  assert.equal(fixture.account.positions.get("long")?.quantity, 4);
  assert.equal(fixture.account.result().positions[0]?.orders.length, 1);

  // New levels and size: the position of 4 covers one reduce level of 4.
  const changed = rebuilt(
    fixture.grid.start(
      action({ lower: 80, upper: 120, amount: decimal("2000") }),
      100,
      3 * MINUTE
    )
  );
  assert.deepEqual(changed.session.prices, [80, 90, 100, 110, 120]);
  assert.equal(changed.session.quantityPerLevel, 4);
  assert.equal(changed.session.currentIndex, 2);
  assert.deepEqual(book(fixture.account), [
    "grid-1-0 buy 80 x4",
    "grid-1-1 buy 90 x4",
    "grid-1-3 sell 110 x4 reduce",
  ]);
  assert.equal(fixture.account.positions.get("long")?.quantity, 4);

  const short = started(fixture.grid.start(action({ side: "short" }), 100, 0));
  assert.equal(short.session.id, 2);
  assert.deepEqual(
    fixture.grid.sessions().map((session) => session.side),
    ["long", "short"]
  );
  assert.ok(
    marks(fixture.account.orders.active()).includes(gridLevelMark(2, 0)),
    "short levels use session number 2"
  );
});

test("a second start of a waiting session keeps its cursor only for the same grid", () => {
  const fixture = setup();
  started(fixture.grid.start(action(), 112, 0));
  const orders = fixture.account.orders.active();

  const same = rebuilt(fixture.grid.start(action(), 100, MINUTE));
  assert.equal(same.session.currentIndex, 4);
  assert.equal(same.session.entryFilled, false);
  assert.deepEqual(same.orders, { cancelled: [], placed: [] });
  assert.deepEqual(fixture.account.orders.active(), orders);

  const changed = rebuilt(
    fixture.grid.start(action({ amount: decimal("2000") }), 100, MINUTE)
  );
  assert.equal(changed.session.currentIndex, 2);
  assert.equal(changed.session.entryFilled, false);
  assert.deepEqual(book(fixture.account), [
    "grid-1-0 buy 90 x4",
    "grid-1-1 buy 95 x4",
  ]);
});

// ---------------------------------------------------------------------------
// Fast-move rebalance

test("a gap past the window rebalances at the open vertex and re-arms the levels from the next bar", () => {
  const fixture = setup();
  started(fixture.grid.start(wide(), 100, 0));
  assert.deepEqual(marks(fixture.account.orders.active()), [
    "grid-1-6",
    "grid-1-7",
    "grid-1-8",
    "grid-1-9",
    "grid-1-11",
    "grid-1-12",
    "grid-1-13",
  ]);

  // Opens at 91: the buys at 99…96 fill at the open (cursor 6, position
  // 14), then the open vertex is nearest level 1, outside [2, 10).
  const first = runBar(fixture, bar(MINUTE, 91, 92.5, 90.5, 92));
  assert.deepEqual(
    first.fills.map((fill) => execution(fill).mark),
    ["grid-1-9", "grid-1-8", "grid-1-7", "grid-1-6"]
  );
  const rebalance = only(first.rebalances);
  assert.equal(rebalance.fromIndex, 6);
  assert.equal(rebalance.session.currentIndex, 1);
  const order = execution(rebalance.execution);
  assert.equal(order.mark, gridLevelMark(1, 1));
  assert.equal(order.note, GRID_REBALANCE_NOTE);
  assert.equal(order.cause, "market");
  assert.equal(order.side, "buy");
  assert.equal(order.reduce, false);
  // Target 19 levels above level 1 − position 14.
  assert.equal(order.quantity, 5);
  assert.equal(order.price, 91);
  near(order.fee, 5 * 91 * FEES.market);
  assert.deepEqual(sortedMarks(rebalance.orders.cancelled), [
    "grid-1-2",
    "grid-1-3",
    "grid-1-4",
    "grid-1-5",
    "grid-1-7",
    "grid-1-8",
    "grid-1-9",
  ]);
  assert.deepEqual(book(fixture.account), [
    "grid-1-0 buy 90 x1",
    "grid-1-2 sell 92 x1 reduce",
    "grid-1-3 sell 93 x1 reduce",
    "grid-1-4 sell 94 x1 reduce",
  ]);
  assert.deepEqual(marks(rebalance.orders.placed), [
    "grid-1-0",
    "grid-1-2",
    "grid-1-3",
    "grid-1-4",
  ]);
  assert.equal(fixture.account.positions.get("long")?.quantity, 19);

  // The high 92.5 reached the new sell at 92 in the same bar; it fills now.
  const second = runBar(fixture, bar(2 * MINUTE, 92, 92.5, 91.8, 92.2));
  assert.deepEqual(
    second.fills.map((fill) => execution(fill).mark),
    ["grid-1-2"]
  );
  assert.deepEqual(second.rebalances, []);
  assert.equal(fixture.grid.session("long")?.currentIndex, 2);
});

test("a path vertex outside the window rebalances after the fills before it", () => {
  const fixture = setup();
  started(fixture.grid.start(wide(), 100, 0));
  // O-H-L-C: 100 → 100.5 → 90.5 → 91; the fall fills 99…96 (cursor 6),
  // then the low is nearest level 0 (tie 90/91 → the lower level).
  const run = runBar(fixture, bar(MINUTE, 100, 100.5, 90.5, 91));
  assert.deepEqual(
    run.fills.map((fill) => execution(fill).price),
    [99, 98, 97, 96]
  );
  const rebalance = only(run.rebalances);
  assert.equal(rebalance.fromIndex, 6);
  assert.equal(rebalance.session.currentIndex, 0);
  assert.equal(execution(rebalance.execution).price, 90.5);
  assert.equal(execution(rebalance.execution).quantity, 6);
  assert.equal(execution(rebalance.execution).mark, "grid-1-0");
});

test("the rebalance checks only prices outside the window, ties going to the lower level", () => {
  const fixture = setup();
  started(fixture.grid.start(wide(), 100, 0));
  programFill(fixture, "buy", 4.6, 100, 0);
  const orders = fixture.account.orders.active();

  // Window [6, 14): 96…103. 103.5 ties 103/104 → 103, still inside.
  for (const price of [96, 98, 103, 103.5, 95.51]) {
    assert.deepEqual(fixture.grid.rebalanceAt(price, MINUTE), [], `${price}`);
  }
  assert.deepEqual(fixture.account.orders.active(), orders);
  assert.equal(fixture.grid.session("long")?.currentIndex, 10);

  // 95.5 ties 95/96 → level 5: target 15 − position 14.6.
  const rebalance = only(fixture.grid.rebalanceAt(95.5, MINUTE));
  near(execution(rebalance.execution).quantity, 0.4);
  assert.equal(execution(rebalance.execution).side, "buy");
  assert.equal(rebalance.session.currentIndex, 5);
});

test("a rebalance above the window sells the position down to the target", () => {
  const fixture = setup();
  started(fixture.grid.start(wide(), 100, 0));
  // 104 is level 14: target 6 levels − position 10.
  const rebalance = only(fixture.grid.rebalanceAt(104, MINUTE));
  const order = execution(rebalance.execution);
  assert.equal(order.side, "sell");
  assert.equal(order.reduce, true);
  assert.equal(order.quantity, 4);
  assert.equal(order.mark, "grid-1-14");
  assert.equal(fixture.account.positions.get("long")?.quantity, 6);
  assert.equal(fixture.grid.session("long")?.currentIndex, 14);
});

test("a zero delta keeps the cursor", () => {
  const fixture = setup();
  started(fixture.grid.start(wide(), 100, 0));
  programFill(fixture, "buy", 5, 100, 0);
  const orders = fixture.account.orders.active();
  // 95 is level 5, whose target is the position of 15.
  assert.deepEqual(fixture.grid.rebalanceAt(95, MINUTE), []);
  assert.equal(fixture.grid.session("long")?.currentIndex, 10);
  assert.deepEqual(fixture.account.orders.active(), orders);
  assert.equal(fixture.account.positions.get("long")?.quantity, 15);
});

test("a rebalance below min_order_qty or min_notional changes nothing", () => {
  const cases: readonly Partial<GridRuntimeSymbol>[] = [
    { minOrderQty: decimal("0.5") },
    // 0.4 × 95 = 38.
    { minNotional: decimal("50") },
  ];
  for (const limits of cases) {
    const fixture = setup({ symbol: limits });
    started(fixture.grid.start(wide(), 100, 0));
    programFill(fixture, "buy", 4.6, 100, 0);
    const orders = fixture.account.orders.active();
    assert.deepEqual(fixture.grid.rebalanceAt(95, MINUTE), []);
    assert.equal(fixture.grid.session("long")?.currentIndex, 10);
    assert.deepEqual(fixture.account.orders.active(), orders);
  }
  const fixture = setup();
  started(fixture.grid.start(wide(), 100, 0));
  programFill(fixture, "buy", 4.6, 100, 0);
  near(
    execution(only(fixture.grid.rebalanceAt(95, MINUTE)).execution).quantity,
    0.4
  );
});

test("the rebalance order is capped at max_order_qty", () => {
  const fixture = setup({ symbol: { maxOrderQty: decimal("5") } });
  // Level 15: entry 5.
  started(fixture.grid.start(wide(), 105, 0));
  // Level 5: target 15 − position 5 = 10, capped at 5.
  const rebalance = only(fixture.grid.rebalanceAt(95, MINUTE));
  assert.equal(execution(rebalance.execution).quantity, 5);
  assert.equal(fixture.account.positions.get("long")?.quantity, 10);
  assert.equal(rebalance.session.currentIndex, 5);
});

// ---------------------------------------------------------------------------
// Updates

test("an update plans the session again at the reference price and rebalances it (live force_rebalance)", () => {
  const fixture = setup();
  started(fixture.grid.start(action(), 100, 0));

  const outcome = valueOf(
    fixture.grid.update(
      [update("long", { kind: "count", count: 2 })],
      100,
      MINUTE
    )
  );

  assert.deepEqual(outcome.applied, ["long"]);
  assert.deepEqual(outcome.skipped, []);
  const session = only(outcome.sessions);
  assert.equal(session.id, 1);
  assert.equal(session.action.count, 2);
  assert.deepEqual(session.prices, [90, 100, 110]);
  assert.equal(session.quantityPerLevel, 3.333);
  assert.equal(session.currentIndex, 1);
  assert.equal(session.updatedAt, MINUTE);
  assert.deepEqual(fixture.grid.session("long"), session);

  // Target 3.333 at level 1 of 3: sell 0.667 of the position of 4.
  const rebalance = only(outcome.rebalances);
  const order = execution(rebalance.execution);
  assert.equal(order.side, "sell");
  near(order.quantity, 0.667);
  assert.equal(order.price, 100);
  assert.equal(order.mark, "grid-1-1");
  assert.equal(order.note, GRID_REBALANCE_NOTE);
  near(fixture.account.positions.get("long")?.quantity ?? 0, 3.333);
  assert.deepEqual(sortedMarks(rebalance.orders.cancelled), [
    "grid-1-0",
    "grid-1-1",
    "grid-1-3",
    "grid-1-4",
  ]);
  assert.deepEqual(book(fixture.account), [
    "grid-1-0 buy 90 x3.333",
    "grid-1-2 sell 110 x3.333 reduce",
  ]);
  assert.deepEqual(outcome.orders, { cancelled: [], placed: [] });
});

test("an update moves the cursor to the reference price before the rebalance", () => {
  const fixture = setup();
  started(fixture.grid.start(action(), 100, 0));
  runBar(fixture, bar(MINUTE, 99, 99.5, 94, 99));
  assert.equal(fixture.grid.session("long")?.currentIndex, 1);
  assert.equal(fixture.account.positions.get("long")?.quantity, 6);

  const outcome = valueOf(
    fixture.grid.update(
      [update("long", { kind: "count", count: 4 })],
      104,
      2 * MINUTE
    )
  );

  // 104 is nearest to 105 (level 3), whose target is 2.
  const rebalance = only(outcome.rebalances);
  assert.equal(rebalance.fromIndex, 3);
  assert.equal(rebalance.session.currentIndex, 3);
  const order = execution(rebalance.execution);
  assert.equal(order.side, "sell");
  assert.equal(order.quantity, 4);
  assert.equal(order.price, 104);
  assert.equal(order.mark, "grid-1-3");
  assert.equal(fixture.account.positions.get("long")?.quantity, 2);
  assert.deepEqual(book(fixture.account), [
    "grid-1-0 buy 90 x2",
    "grid-1-1 buy 95 x2",
    "grid-1-2 buy 100 x2",
    "grid-1-4 sell 110 x2 reduce",
  ]);
});

test("updates rebalance every session whose entry filled; sessions on target only refresh", () => {
  const fixture = setup();
  started(fixture.grid.start(action({ side: "short" }), 100, 0));
  started(fixture.grid.start(action(), 100, 0));
  const shortOrders = fixture.account.orders
    .active()
    .filter((order) => order.positionSide === "short");

  const outcome = valueOf(
    fixture.grid.update(
      [update("long", { kind: "amount", amount: decimal("2000") })],
      100,
      MINUTE
    )
  );
  assert.deepEqual(outcome.applied, ["long"]);
  const rebalance = only(outcome.rebalances);
  assert.equal(rebalance.session.side, "long");
  assert.equal(execution(rebalance.execution).quantity, 4);
  assert.equal(fixture.account.positions.get("long")?.quantity, 8);
  // The short session holds its target 4 at level 2: nothing changes.
  assert.deepEqual(outcome.orders, { cancelled: [], placed: [] });
  assert.deepEqual(
    fixture.account.orders
      .active()
      .filter((order) => order.positionSide === "short"),
    shortOrders
  );

  const both = valueOf(
    fixture.grid.update(
      [
        update("short", { kind: "amount", amount: decimal("3000") }),
        update("long", { kind: "amount", amount: decimal("3000") }),
      ],
      100,
      2 * MINUTE
    )
  );
  assert.deepEqual(both.applied, ["short", "long"]);
  assert.deepEqual(
    both.rebalances.map((item) => [
      item.session.side,
      execution(item.execution).side,
      execution(item.execution).quantity,
    ]),
    [
      ["long", "buy", 4],
      ["short", "sell", 8],
    ]
  );
});

test("an update of a waiting session refreshes its orders without a rebalance", () => {
  const fixture = setup();
  started(fixture.grid.start(action(), 112, 0));
  const outcome = valueOf(
    fixture.grid.update(
      [update("long", { kind: "count", count: 2 })],
      112,
      MINUTE
    )
  );
  assert.deepEqual(outcome.rebalances, []);
  assert.equal(only(outcome.sessions).currentIndex, 2);
  assert.equal(outcome.orders.cancelled.length, 5);
  assert.deepEqual(book(fixture.account), [
    "grid-1-0 buy 90 x3.333",
    "grid-1-1 buy 100 x3.333",
    "grid-1-2 buy 110 x3.333",
  ]);
  assert.equal(fixture.account.positions.get("long"), undefined);
});

test("updates skip sides without a grid unless raise_if_missing is set", () => {
  const fixture = setup();
  started(fixture.grid.start(action(), 100, 0));

  const skipped = valueOf(
    fixture.grid.update(
      [
        update("short", { kind: "count", count: 3 }),
        update("long", { kind: "count", count: 2 }),
      ],
      100,
      MINUTE
    )
  );
  assert.deepEqual(skipped.applied, ["long"]);
  assert.deepEqual(skipped.skipped, ["short"]);
  assert.equal(fixture.grid.hasActiveGrid("short"), false);

  assert.equal(
    messageOf(
      fixture.grid.update(
        [update("short", { kind: "count", count: 3 }, true)],
        100,
        MINUTE
      )
    ),
    "cannot update short Grid because no active Grid exists"
  );

  const none = valueOf(fixture.grid.update([], 100, MINUTE));
  assert.deepEqual(none.applied, []);
  assert.deepEqual(none.rebalances, []);
  assert.deepEqual(none.orders, { cancelled: [], placed: [] });
});

test("an invalid update changes no session", () => {
  const fixture = setup();
  started(fixture.grid.start(action(), 100, 0));
  started(fixture.grid.start(action({ side: "short" }), 100, 0));
  const sessions = fixture.grid.sessions();
  const orders = fixture.account.orders.active();

  assert.equal(
    messageOf(
      fixture.grid.update(
        [
          update("long", { kind: "count", count: 2 }),
          update("short", { kind: "lower_price", price: 120 }),
        ],
        100,
        MINUTE
      )
    ),
    "updated short Grid upper price must be greater than its positive lower price"
  );
  assert.equal(
    messageOf(
      fixture.grid.update(
        [update("long", { kind: "count", count: 1001 })],
        100,
        MINUTE
      )
    ),
    "updated long Grid count must be between 2 and 1000"
  );
  assert.match(
    messageOf(
      fixture.grid.update(
        [update("long", { kind: "amount", amount: decimal("0.4") })],
        100,
        MINUTE
      )
    ),
    /^Grid quantity per level estimate /
  );
  assert.deepEqual(fixture.grid.sessions(), sessions);
  assert.deepEqual(fixture.account.orders.active(), orders);
  assert.equal(fixture.account.positions.get("long")?.quantity, 4);
});

// ---------------------------------------------------------------------------
// Fills and stop

test("fills that are not executed session levels refresh the side without moving the cursor", () => {
  const fixture = setup();
  const outcome = started(fixture.grid.start(action(), 100, 0));
  const entry = fixture.grid.onFill(execution(outcome.entry), 0);
  assert.equal(entry?.level, null);
  assert.deepEqual(entry?.orders, { cancelled: [], placed: [] });

  valueOf(
    fixture.account.orders.place(
      {
        mark: "manual",
        origin: "order_place",
        positionSide: "long",
        side: "buy",
        orderType: "limit",
        price: 97,
        quantity: 1,
        reduceOnly: false,
        note: null,
        fingerprint: null,
      },
      0
    )
  );
  // O-H-L-C: the low reaches the manual buy at 97 only.
  const { fills, grids } = runBar(fixture, bar(MINUTE, 99, 99.5, 96, 98));
  assert.deepEqual(
    fills.map((fill) => fill.mark),
    ["manual"]
  );
  assert.equal(only(grids).level, null);
  assert.equal(fixture.grid.session("long")?.currentIndex, 2);

  // A level consumed without a fill, and a level of another session.
  const level = orderOf(fixture.account, "grid-1-1");
  const consumed: FillOutcome = {
    kind: "no_position",
    cause: "resting",
    order: level,
    mark: level.mark,
    positionSide: "long",
    side: "buy",
    price: 95,
    time: MINUTE,
  };
  assert.equal(fixture.grid.onFill(consumed, MINUTE)?.level, null);
  const stranger = { ...level, mark: "grid-9-1" };
  assert.equal(
    fixture.grid.onFill({ ...consumed, order: stranger }, MINUTE)?.level,
    null
  );
  assert.equal(fixture.grid.session("long")?.currentIndex, 2);
  assert.equal(
    fixture.grid.onFill({ ...consumed, positionSide: "short" }, MINUTE),
    null,
    "a side without a session"
  );
});

test("stop cancels every grid level order and ends the sessions", () => {
  const fixture = setup();
  started(fixture.grid.start(action(), 100, 0));
  valueOf(
    fixture.account.orders.place(
      {
        mark: "manual",
        origin: "order_place",
        positionSide: "long",
        side: "buy",
        orderType: "limit",
        price: 80,
        quantity: 1,
        reduceOnly: false,
        note: null,
        fingerprint: null,
      },
      0
    )
  );

  const cancelled = fixture.grid.stop(MINUTE);

  assert.deepEqual(marks(cancelled), [
    "grid-1-0",
    "grid-1-1",
    "grid-1-3",
    "grid-1-4",
  ]);
  assert.deepEqual(marks(fixture.account.orders.active()), ["manual"]);
  assert.deepEqual(fixture.grid.sessions(), []);
  assert.deepEqual(fixture.grid.rebalanceAt(50, MINUTE), []);
  assert.equal(fixture.account.positions.get("long")?.quantity, 4);
});

test("level marks name the session and the level", () => {
  assert.equal(gridLevelMark(3, 12), "grid-3-12");
  assert.equal(gridEntryMark(3), "grid-3-entry");
  assert.deepEqual(parseGridLevelMark("grid-3-12"), {
    sessionId: 3,
    level: 12,
  });
  assert.equal(parseGridLevelMark("grid-3-entry"), null);
  assert.equal(parseGridLevelMark("grid--1-2"), null);
  assert.equal(parseGridLevelMark("grid-1-2-3"), null);
  assert.equal(parseGridLevelMark("order-1"), null);
});

// --- Restore (a running bot's Grid session) ---------------------------------

/** The `wide` grid as a running bot saved it: levels 90 … 110, 1 per level. */
function seedGrid(overrides: Partial<BacktestSeedGrid> = {}): BacktestSeedGrid {
  return {
    side: "long",
    lower: 90,
    upper: 110,
    count: 20,
    spacing: "arithmetic",
    amount: "2100",
    currentIndex: 10,
    ...overrides,
  };
}

test("a restored session continues at its saved cursor with the bot's position: level orders around the cursor, no entry order", () => {
  const run = setup();
  // Long at level 10 (100): the grid holds the 10 levels above it.
  valueOf(
    run.account.positions.restore(
      { side: "long", qty: 10, entryPrice: 98, openedAt: 0 },
      MINUTE
    )
  );
  const restored = valueOf(run.grid.restore(seedGrid(), 103.4, MINUTE));
  assert.equal(restored.notModelled, null);
  assert.equal(restored.session.id, 1);
  assert.equal(restored.session.currentIndex, 10);
  assert.equal(restored.session.entryFilled, true);
  assert.equal(restored.session.quantityPerLevel, 1);
  assert.equal(restored.session.startedAt, MINUTE);
  // Buys below the cursor, reduce-only sells above it while the position
  // covers them; nothing at the cursor and no market order.
  assert.deepEqual(book(run.account), [
    "grid-1-6 buy 96 x1",
    "grid-1-7 buy 97 x1",
    "grid-1-8 buy 98 x1",
    "grid-1-9 buy 99 x1",
    "grid-1-11 sell 101 x1 reduce",
    "grid-1-12 sell 102 x1 reduce",
    "grid-1-13 sell 103 x1 reduce",
  ]);
  assert.deepEqual(marks(restored.orders.placed), [
    "grid-1-6",
    "grid-1-7",
    "grid-1-8",
    "grid-1-9",
    "grid-1-11",
    "grid-1-12",
    "grid-1-13",
  ]);
  assert.deepEqual(run.account.positions.records()[0]?.orders, []);
  near(run.account.positions.get("long")?.quantity ?? 0, 10);

  // The level orders fill from the next bar and move the cursor as live.
  const next = runBar(run, bar(2 * MINUTE, 101, 101.2, 100.6, 100.8));
  assert.deepEqual(
    next.grids.map((fill) => fill.level),
    [11]
  );
  assert.equal(run.grid.session("long")?.currentIndex, 11);
  near(run.account.positions.get("long")?.quantity ?? 0, 9);
});

test("a restored session waiting for its range entry rests the boundary entry and is not filled", () => {
  const run = setup();
  // A long grid at its top level without a position waits above the range.
  const restored = valueOf(
    run.grid.restore(seedGrid({ currentIndex: 20 }), 112, MINUTE)
  );
  assert.equal(restored.notModelled, null);
  assert.equal(restored.session.entryFilled, false);
  assert.deepEqual(book(run.account), [
    "grid-1-16 buy 106 x1",
    "grid-1-17 buy 107 x1",
    "grid-1-18 buy 108 x1",
    "grid-1-19 buy 109 x1",
    "grid-1-20 buy 110 x1",
  ]);
  // A waiting session is never rebalanced, however far the price moves.
  assert.deepEqual(run.grid.rebalanceAt(91, 2 * MINUTE), []);
});

test("a saved cursor outside the levels uses the level nearest P0; entry levels count as filled", () => {
  const run = setup();
  const restored = valueOf(
    run.grid.restore(
      seedGrid({ side: "short", currentIndex: 50 }),
      104.2,
      MINUTE
    )
  );
  // Level 14 (104) is nearest P0; a short grid there has 14 entry levels.
  assert.equal(restored.session.currentIndex, 14);
  assert.equal(restored.session.entryFilled, true);
  // Without the position those 14 levels hold, the state does not match.
  assert.equal(restored.notModelled, GRID_SEED_MISMATCH_NOTE);
  // Sells above the cursor; the reduce-only buys below need a position.
  assert.deepEqual(book(run.account), [
    "grid-1-15 sell 105 x1",
    "grid-1-16 sell 106 x1",
    "grid-1-17 sell 107 x1",
  ]);
});

test("the cursor and the position match within the symbol minimum order quantity", () => {
  // A short grid at level 5 holds the 5 levels below it.
  const note = (quantity: number): string | null => {
    const run = setup({ symbol: { minOrderQty: decimal("1") } });
    valueOf(
      run.account.positions.restore(
        { side: "short", qty: quantity, entryPrice: 96, openedAt: 0 },
        MINUTE
      )
    );
    return valueOf(
      run.grid.restore(
        seedGrid({ side: "short", currentIndex: 5 }),
        95.1,
        MINUTE
      )
    ).notModelled;
  };
  assert.equal(note(5), null);
  // Live changes nothing for a difference below the minimum.
  assert.equal(note(5.5), null);
  assert.equal(note(7), GRID_SEED_MISMATCH_NOTE);
  assert.equal(note(3), GRID_SEED_MISMATCH_NOTE);
});

test("restored sessions get their own run-local numbers, long and short", () => {
  const run = setup();
  valueOf(run.grid.restore(seedGrid({ currentIndex: 20 }), 100, MINUTE));
  const short = valueOf(
    run.grid.restore(seedGrid({ side: "short", currentIndex: 0 }), 100, MINUTE)
  );
  assert.equal(short.session.id, 2);
  assert.deepEqual(
    run.grid.sessions().map((session) => session.side),
    ["long", "short"]
  );
});

test("unusable seeds are refused and change nothing", () => {
  const refusal = (
    seed: Partial<BacktestSeedGrid>,
    options: Parameters<typeof setup>[0] = {}
  ): string => {
    const run = setup(options);
    const message = messageOf(run.grid.restore(seedGrid(seed), 100, MINUTE));
    assert.deepEqual(run.grid.sessions(), []);
    assert.deepEqual(book(run.account), []);
    return message;
  };
  assert.equal(
    refusal({ side: "short" }, { direction: "long" }),
    "the bot direction does not allow a short Grid"
  );
  assert.equal(
    refusal({ side: "short" }, { marginMode: "cash" }),
    "Grid short entries are not supported in cash margin mode"
  );
  assert.match(refusal({ amount: "0" }), /amount must be a positive decimal/);
  assert.match(refusal({ amount: "1e3" }), /amount must be a positive decimal/);
  assert.match(refusal({ currentIndex: -1 }), /cursor must be a non-negative/);
  assert.match(refusal({ currentIndex: 2.5 }), /cursor must be a non-negative/);
  assert.match(refusal({ count: 1 }), /count must be between 2 and/);
  // The plan's size checks apply: 21 levels cannot share 1 USD.
  assert.match(
    refusal({ amount: "1" }, { symbol: { minOrderQty: decimal("0.01") } }),
    /Grid quantity per level estimate .* minimum executable quantity is 0\.01/
  );

  const run = setup();
  valueOf(run.grid.restore(seedGrid(), 100, MINUTE));
  assert.equal(
    messageOf(run.grid.restore(seedGrid(), 100, MINUTE)),
    "the seed has more than one long Grid"
  );
});
