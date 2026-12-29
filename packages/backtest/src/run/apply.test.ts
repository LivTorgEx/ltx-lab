// SimBot: how a handler's effects reach the simulated account (as live:
// compounding, reserved grid marks, `order.place` rules, step order and the
// startup main's step-by-step continuation).
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  Decimal,
  NO_POSITION_MARGINS,
  compileBotProgram,
  formatEngineError,
} from "@ltx-lab/engine";
import { SimAccount } from "../sim/fills";
import { GridRuntime } from "../sim/grid";
import { SimBot } from "./apply";
import { RunEventQueue } from "./events";
import type {
  BotAction,
  BotHandlerRef,
  BotRunSuccess,
  BotSymbol,
  GridAction,
  ValueResult,
} from "@ltx-lab/engine";
import type { BacktestMarginMode } from "../protocol";
import type { BacktestDiagnosticDraft } from "../result";
import type { BacktestMarkerDraft, RunLog } from "./apply";

const MINUTE = 60_000;
const T0 = Date.UTC(2025, 8, 30);

function valueOf<T>(result: ValueResult<T>): T {
  if (!result.ok) {
    throw new Error(`unexpected failure: ${result.message}`);
  }
  return result.value;
}

function dec(text: string): Decimal {
  return valueOf(Decimal.parse(text));
}

const SYMBOL: BotSymbol = {
  symbolKey: "exchange#base-quote#swap",
  priceTickSize: dec("0.01"),
  qtyStepSize: dec("0.001"),
  minOrderQty: dec("0.001"),
  maxOrderQty: null,
  minNotional: null,
};

class MemoryLog implements RunLog {
  readonly markers: BacktestMarkerDraft[] = [];
  readonly diagnostics: BacktestDiagnosticDraft[] = [];

  marker(marker: BacktestMarkerDraft): void {
    this.markers.push(marker);
  }

  diagnostic(diagnostic: BacktestDiagnosticDraft): void {
    this.diagnostics.push(diagnostic);
  }
}

type Harness = {
  readonly bot: SimBot;
  readonly account: SimAccount;
  readonly log: MemoryLog;
};

/** A bot with margin 100 × leverage 1 at price 100, no fees, no handlers. */
function harness(marginMode: BacktestMarginMode | null = null): Harness {
  const compiled = compileBotProgram("fn main():\n    return None");
  if (!compiled.ok) {
    throw new Error(formatEngineError(compiled.error));
  }
  const account = new SimAccount({
    fees: { market: 0, limit: 0 },
    leverage: 1,
  });
  const log = new MemoryLog();
  const bot = new SimBot({
    symbol: SYMBOL,
    account,
    grid: new GridRuntime({
      account,
      symbol: SYMBOL,
      direction: "both",
      marginMode,
    }),
    events: new RunEventQueue(compiled.program.handlers, SYMBOL.symbolKey),
    log,
    config: {
      direction: "both",
      margin: dec("100"),
      leverage: 1,
      realizedPnl: Decimal.ZERO,
      positionMargins: NO_POSITION_MARGINS,
    },
    time: T0,
    price: 100,
  });
  return { bot, account, log };
}

const MAIN: BotHandlerRef = { kind: "main", functionName: "main" };
const INDICATOR: BotHandlerRef = {
  kind: "indicator",
  functionName: "on_bar",
  timeframe: 60,
};
const ACTION: BotHandlerRef = {
  kind: "action",
  code: "start",
  functionName: "start",
};

function success(
  handler: BotHandlerRef,
  actions: readonly BotAction[],
  grid: readonly GridAction[] = []
): BotRunSuccess {
  return {
    kind: "ok",
    handler,
    actions,
    grid,
    gridUpdates: [],
    positionMargins: [],
    notes: [],
  };
}

function openLong(quantity: string, mark: string | null = null): BotAction {
  return {
    type: "position.open",
    side: "long",
    quantity: dec(quantity),
    price: null,
    orderType: "market",
    note: "",
    mark,
  };
}

function place(
  mark: string,
  overrides: {
    orderSide?: "buy" | "sell";
    price?: string;
    reduceOnly?: boolean;
  } = {}
): BotAction {
  return {
    type: "order.place",
    side: "long",
    orderSide: overrides.orderSide ?? "buy",
    quantity: dec("0.5"),
    price: dec(overrides.price ?? "90"),
    mark,
    reduceOnly: overrides.reduceOnly ?? false,
    note: null,
  };
}

const LONG_GRID: GridAction = {
  side: "long",
  lower: 90,
  upper: 110,
  count: 4,
  spacing: "arithmetic",
  amount: dec("100"),
};

function fillMarks(account: SimAccount): (string | null)[] {
  return (account.result().positions[0]?.orders ?? []).map(
    (order) => order.mark
  );
}

test("a full close compounds its net PnL into the next open's cap; a partial reduce does not", () => {
  const { bot, account } = harness();
  // auto_max_amount 100 at price 100 caps the open at 1.
  bot.applyOutcome(success(INDICATOR, [openLong("5")]), "indicator");
  assert.equal(account.positions.get("long")?.quantity, 1);

  bot.at(T0 + MINUTE, 110);
  const trimmed = valueOf(
    account.executeMarket(
      {
        positionSide: "long",
        side: "sell",
        quantity: 0.5,
        reduceOnly: true,
        mark: "trim",
        note: null,
      },
      110,
      T0 + MINUTE
    )
  );
  bot.recordFill(trimmed);
  assert.equal(account.positions.get("long")?.quantity, 0.5);
  assert.equal(bot.config().realizedPnl.toNumber(), 0);

  bot.applyOutcome(
    success(INDICATOR, [{ type: "position.close", side: "long", reason: "x" }]),
    "indicator"
  );
  assert.equal(account.positions.get("long"), undefined);
  // 0.5 × 10 + 0.5 × 10, no fees.
  assert.equal(bot.config().realizedPnl.toNumber(), 10);

  bot.at(T0 + 2 * MINUTE, 100);
  bot.applyOutcome(success(INDICATOR, [openLong("5")]), "indicator");
  // auto_max_amount 100 + 10 × leverage 1 = 110 → 1.1 at 100.
  assert.equal(account.positions.get("long")?.quantity, 1.1);
});

test("program marks reserved for grid orders are refused", () => {
  const { bot, account, log } = harness();
  bot.applyOutcome(success(INDICATOR, [place("grid-1-2")]), "indicator");
  bot.applyOutcome(
    success(INDICATOR, [openLong("1", "grid-7-entry")]),
    "indicator"
  );
  assert.deepEqual(account.orders.active(), []);
  assert.equal(account.positions.get("long"), undefined);
  assert.deepEqual(
    log.diagnostics.map((diagnostic) => diagnostic.message),
    [
      "on_indicator(60): order mark `grid-1-2` is reserved for grid orders",
      "on_indicator(60): order mark `grid-7-entry` is reserved for grid orders",
    ]
  );
  // Free marks that only look similar are accepted.
  bot.applyOutcome(success(INDICATOR, [place("grid-1")]), "indicator");
  assert.deepEqual(
    account.orders.active().map((order) => order.mark),
    ["grid-1"]
  );
});

test("a reduce-only order.place without a position places nothing and cancels the mark's order", () => {
  const { bot, account, log } = harness();
  bot.applyOutcome(success(INDICATOR, [place("tp")]), "indicator");
  assert.deepEqual(
    account.orders.active().map((order) => order.mark),
    ["tp"]
  );
  bot.applyOutcome(
    success(INDICATOR, [
      place("tp", { orderSide: "sell", price: "110", reduceOnly: true }),
    ]),
    "indicator"
  );
  assert.deepEqual(account.orders.active(), []);
  assert.deepEqual(
    account.result().orders.map((order) => [order.mark, order.status]),
    [["tp", "canceled"]]
  );
  // Not an error: live skips it silently.
  assert.deepEqual(log.diagnostics, []);
});

test("the startup main applies its later steps after a failing one; other modes stop", () => {
  const failing = success(MAIN, [place("grid-1-1")], [LONG_GRID]);

  const startup = harness();
  startup.bot.applyOutcome(failing, "startup");
  assert.equal(startup.log.diagnostics.length, 1);
  assert.equal(startup.bot.grid.hasActiveGrid("long"), true);
  assert.deepEqual(fillMarks(startup.account), ["grid-1-entry"]);

  const signal = harness();
  signal.bot.applyOutcome(
    { ...failing, handler: { kind: "signal", functionName: "on_signal" } },
    "signal"
  );
  assert.equal(signal.log.diagnostics.length, 1);
  assert.match(signal.log.diagnostics[0]?.message ?? "", /^on_signal: /);
  assert.equal(signal.bot.grid.hasActiveGrid("long"), false);
  assert.deepEqual(signal.account.result().positions, []);
});

test("an action batch stops at its first error", () => {
  const { bot, account, log } = harness();
  bot.applyOutcome(
    success(INDICATOR, [openLong("1"), place("grid-1-1"), place("later")]),
    "indicator"
  );
  assert.equal(account.positions.get("long")?.quantity, 1);
  assert.deepEqual(account.orders.active(), []);
  assert.equal(log.diagnostics.length, 1);
});

test("@on_action starts grids before its action batch; main starts them after", () => {
  const action = harness();
  action.bot.applyOutcome(
    success(ACTION, [openLong("0.1")], [LONG_GRID]),
    "action"
  );
  assert.deepEqual(fillMarks(action.account), ["grid-1-entry", "open-1-0"]);

  const main = harness();
  main.bot.applyOutcome(
    success(MAIN, [openLong("0.1")], [LONG_GRID]),
    "startup"
  );
  assert.deepEqual(fillMarks(main.account), ["open-1-0", "grid-1-entry"]);
});

/** Levels 90, 91, …, 110; 21 / 2100 = 0.01 per level. */
const WIDE_GRID: GridAction = {
  ...LONG_GRID,
  count: 20,
  amount: dec("21"),
};

function handlerErrors(log: MemoryLog): string[] {
  return log.markers.flatMap((marker) =>
    marker.kind === "handler_error" ? [marker.message] : []
  );
}

test("a short grid in cash margin mode is a handler error; nothing opens", () => {
  const { bot, account, log } = harness("cash");
  bot.applyOutcome(
    success(ACTION, [], [{ ...LONG_GRID, side: "short" }]),
    "action"
  );
  assert.deepEqual(handlerErrors(log), [
    "Grid short entries are not supported in cash margin mode",
  ]);
  assert.deepEqual(
    log.diagnostics.map((diagnostic) => [diagnostic.kind, diagnostic.message]),
    [
      [
        "handler_error",
        "on_action(start): Grid short entries are not supported in cash margin mode",
      ],
    ]
  );
  assert.equal(bot.grid.hasActiveGrid("short"), false);
  assert.deepEqual(account.result().positions, []);
});

test("a grid start on a side with a position adds a not_modelled diagnostic", () => {
  const { bot, log } = harness();
  bot.applyOutcome(success(ACTION, [openLong("0.1")], [LONG_GRID]), "action");
  assert.deepEqual(log.diagnostics, []);
  bot.applyOutcome(
    success(ACTION, [], [{ ...LONG_GRID, side: "short" }]),
    "action"
  );
  assert.deepEqual(log.diagnostics, []);

  const adopted = harness();
  adopted.bot.applyOutcome(
    success(MAIN, [openLong("0.1")], [LONG_GRID]),
    "startup"
  );
  assert.deepEqual(adopted.log.diagnostics, [
    {
      time: T0,
      kind: "not_modelled",
      message:
        "long Grid started while a long position was open: live adopts or refuses that position; the browser keeps it and plans the grid at the current price",
    },
  ]);
});

test("rebalanceGrids books the rebalance fill at the current price", () => {
  const { bot, account } = harness();
  bot.applyOutcome(success(ACTION, [], [WIDE_GRID]), "action");
  bot.at(T0 + MINUTE, 99);
  bot.rebalanceGrids();
  assert.deepEqual(fillMarks(account), ["grid-1-entry"]);

  // 91 is level 1, outside the window [6, 14): target 0.19 − 0.1.
  bot.at(T0 + MINUTE, 91);
  bot.rebalanceGrids();
  const fills = account.result().positions[0]?.orders ?? [];
  assert.deepEqual(
    fills.map((fill) => [fill.mark, fill.price, fill.order_type]),
    [
      ["grid-1-entry", 100, "market"],
      ["grid-1-1", 91, "market"],
    ]
  );
  assert.equal(bot.grid.session("long")?.currentIndex, 1);
  assert.deepEqual(
    account.orders.active().map((order) => order.mark),
    ["grid-1-0", "grid-1-2", "grid-1-3", "grid-1-4"]
  );
});

test("a grid update books the rebalance of the updated session", () => {
  const { bot, account } = harness();
  bot.applyOutcome(success(ACTION, [], [LONG_GRID]), "action");
  bot.applyOutcome(
    {
      ...success(ACTION, []),
      gridUpdates: [
        {
          side: "long",
          update: { kind: "amount", amount: dec("200") },
          raiseIfMissing: true,
        },
      ],
    },
    "action"
  );
  // 0.4 per level at level 2: target 0.8 − entry 0.4.
  assert.deepEqual(fillMarks(account), ["grid-1-entry", "grid-1-2"]);
  assert.equal(account.positions.get("long")?.quantity, 0.8);
});
