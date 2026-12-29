import test from "node:test";
import assert from "node:assert/strict";

import { formatEngineError } from "../runtime/errors";
import { TaContext } from "../ta/context";
import { Decimal } from "../value/decimal";
import { compileBotProgram } from "./compile";
import { NO_POSITION_MARGINS, applyPositionMargins } from "./host";
import { BotProgramRunner } from "./runner";
import type { Candle } from "@ltx-lab/ta";
import type { TaContextLookup } from "../ta/resolver";
import type { JsonValue } from "../value/json";
import type { BotAction } from "./actions";
import type { BotProgram } from "./compile";
import type {
  BotConfig,
  BotHost,
  BotOrderSnapshot,
  BotPositionSnapshot,
  BotSymbol,
} from "./host";
import type { BotSignal } from "./payloads";
import type {
  BotRunFailure,
  BotRunNote,
  BotRunOutcome,
  BotRunSuccess,
} from "./runner";

const SYMBOL_KEY = "exchange#base-quote#swap";

function decimal(text: string): Decimal {
  const parsed = Decimal.parse(text);
  if (!parsed.ok) {
    throw new Error(parsed.message);
  }
  return parsed.value;
}

function lines(...source: string[]): string {
  return source.join("\n");
}

const SYMBOL: BotSymbol = {
  symbolKey: SYMBOL_KEY,
  priceTickSize: decimal("0.01"),
  qtyStepSize: decimal("0.001"),
  minOrderQty: decimal("0.001"),
  maxOrderQty: null,
  minNotional: null,
};

/** A bot state the tests change between runs, as a backtest would. */
class TestHost implements BotHost {
  readonly symbol: BotSymbol = SYMBOL;
  botConfig: BotConfig;
  held: BotPositionSnapshot[] = [];
  active: BotOrderSnapshot[] = [];
  price: number | null = 100;

  constructor(config: Partial<BotConfig> = {}) {
    this.botConfig = {
      direction: "both",
      margin: decimal("20"),
      leverage: 5,
      realizedPnl: Decimal.ZERO,
      positionMargins: NO_POSITION_MARGINS,
      ...config,
    };
  }

  config(): BotConfig {
    return this.botConfig;
  }

  positions(): readonly BotPositionSnapshot[] {
    return this.held;
  }

  orders(): readonly BotOrderSnapshot[] {
    return this.active;
  }

  currentPrice(): number | null {
    return this.price;
  }
}

function position(
  side: "long" | "short",
  quantity: number
): BotPositionSnapshot {
  return {
    side,
    closed: false,
    quantity,
    entryPrice: 100,
    pnl: 0,
    unrealizedPnl: 0,
    realizedPnl: 0,
    fee: 0,
    fundingFee: 0,
    leverage: 5,
    updatedAt: 0,
  };
}

function compiled(source: string): BotProgram {
  const result = compileBotProgram(source);
  if (!result.ok) {
    throw new Error(formatEngineError(result.error));
  }
  return result.program;
}

type Setup = {
  readonly host?: TestHost;
  readonly ta?: TaContextLookup;
  readonly now?: number;
};

function runnerFor(
  source: string,
  setup: Setup = {}
): { runner: BotProgramRunner; host: TestHost } {
  const host = setup.host ?? new TestHost();
  const now = setup.now ?? 0;
  const runner = new BotProgramRunner(compiled(source), {
    host,
    ta: setup.ta ?? new Map<number, TaContext>(),
    now: () => now,
  });
  return { runner, host };
}

function succeeded(outcome: BotRunOutcome): BotRunSuccess {
  if (outcome.kind === "error") {
    throw new Error(formatEngineError(outcome.error));
  }
  return outcome;
}

function failed(outcome: BotRunOutcome): BotRunFailure {
  if (outcome.kind === "ok") {
    throw new Error("expected the run to fail");
  }
  return outcome;
}

function reports(outcome: BotRunOutcome): JsonValue[] {
  return succeeded(outcome).notes.flatMap((note: BotRunNote) =>
    note.kind === "report" ? [note.payload] : []
  );
}

function actionTypes(actions: readonly BotAction[]): string[] {
  return actions.map((action) => action.type);
}

function signal(overrides: Partial<BotSignal> = {}): BotSignal {
  return {
    symbolKey: SYMBOL_KEY,
    direction: "both",
    code: "test",
    price: 100,
    leverage: 1,
    margin: 100,
    values: {},
    ...overrides,
  };
}

const NO_MAIN = lines("fn main():", "    return None", "");

test("main collects typed position and order actions in apply order (strategy_program vector)", () => {
  const { runner } = runnerFor(
    lines(
      "fn main():",
      '    position.open("long", 2.5, 101.25, "limit", "initial entry", "initial-entry")',
      '    position.update_entry_price("long", 102.0)',
      '    position.set_stop_loss("long", 88.0)',
      '    position.set_take_profit("long", 110.0)',
      '    position.close("short", "risk exit")',
      '    order.place("short", "buy", 1.5, 99.5, "short-exit", True, "reduce")',
      '    order.cancel("old-entry")'
    )
  );
  const outcome = succeeded(runner.runMain());
  assert.deepEqual(outcome.handler, { kind: "main", functionName: "main" });
  assert.deepEqual(actionTypes(outcome.actions), [
    "position.close",
    "position.update_entry_price",
    "position.set_stop_loss",
    "position.set_take_profit",
    "position.open",
    "order.cancel",
    "order.place",
  ]);
  const [close, update, stopLoss, takeProfit, open, cancel, place] =
    outcome.actions;
  assert.deepEqual(close, {
    type: "position.close",
    side: "short",
    reason: "risk exit",
  });
  assert.ok(update?.type === "position.update_entry_price");
  assert.equal(update.price.toString(), "102");
  assert.ok(stopLoss?.type === "position.set_stop_loss");
  assert.equal(stopLoss.value.toString(), "88");
  assert.ok(takeProfit?.type === "position.set_take_profit");
  assert.equal(takeProfit.value.toString(), "110");
  assert.ok(open?.type === "position.open");
  assert.equal(open.side, "long");
  assert.equal(open.quantity.toString(), "2.5");
  assert.equal(open.price?.toString(), "101.25");
  assert.equal(open.orderType, "limit");
  assert.equal(open.note, "initial entry");
  assert.equal(open.mark, "initial-entry");
  assert.deepEqual(cancel, { type: "order.cancel", mark: "old-entry" });
  assert.ok(place?.type === "order.place");
  assert.equal(place.side, "short");
  assert.equal(place.orderSide, "buy");
  assert.equal(place.quantity.toString(), "1.5");
  assert.equal(place.price.toString(), "99.5");
  assert.equal(place.mark, "short-exit");
  assert.equal(place.reduceOnly, true);
  assert.equal(place.note, "reduce");
});

test("an ambiguous both-direction action fails the run (strategy_program vector)", () => {
  const { runner } = runnerFor(
    lines("fn main():", '    position.close("both")')
  );
  const outcome = failed(runner.runMain());
  assert.deepEqual(outcome.error, {
    kind: "runtime",
    message: "position.close requires long or short direction",
  });
});

test("alerts keep their severity and order; reports become JSON (strategy_program vector)", () => {
  const { runner } = runnerFor(
    lines(
      "fn main():",
      '    alert.info("ready")',
      '    bot.report(Any{level: 1, price: decimal.from("1.50")})',
      '    alert.warn("check this")',
      '    alert.error("failed")'
    )
  );
  assert.deepEqual(succeeded(runner.runMain()).notes, [
    { kind: "alert", severity: "info", message: "ready" },
    { kind: "alert", severity: "warning", message: "check this" },
    { kind: "alert", severity: "critical", message: "failed" },
    { kind: "report", payload: { level: 1, price: "1.50" } },
  ]);
});

test("object.get_or_error aborts with the requested error (strategy_program vector)", () => {
  const { runner } = runnerFor(
    lines(
      "fn main():",
      '    object.get_or_error(object.create(), "missing", "Grid bounds are required")'
    )
  );
  const outcome = failed(runner.runMain());
  assert.equal(outcome.error.kind, "runtime");
  assert.match(outcome.error.message, /Grid bounds are required/);
});

test("a grid start without an amount is sized from margin × leverage (strategy_program vector)", () => {
  const { runner } = runnerFor(
    lines("fn main():", "    algo.grid.long(90, 110, 4, 0)")
  );
  const outcome = succeeded(runner.runMain());
  assert.equal(outcome.grid.length, 1);
  assert.equal(outcome.grid[0]?.amount.toString(), "100");
  assert.equal(outcome.grid[0]?.side, "long");
});

test("@on_signal keeps grid starts on sides allowed by the bot and the signal", () => {
  const source = lines(
    "fn grids():",
    "    algo.grid.long(90, 110, 4, 0)",
    "    algo.grid.short(90, 110, 4, 0)",
    "",
    "fn main():",
    "    grids()",
    "",
    "@on_signal()",
    "fn on_signal(signal):",
    "    grids()"
  );
  const longBot = runnerFor(source, {
    host: new TestHost({ direction: "long" }),
  }).runner;
  assert.deepEqual(
    succeeded(longBot.runSignal(signal({ direction: "both" }))).grid.map(
      (start) => start.side
    ),
    ["long"]
  );
  assert.deepEqual(
    succeeded(longBot.runSignal(signal({ direction: "short" }))).grid,
    []
  );
  const bothBot = runnerFor(source).runner;
  assert.deepEqual(
    succeeded(bothBot.runSignal(signal({ direction: "short" }))).grid.map(
      (start) => start.side
    ),
    ["short"]
  );
  assert.deepEqual(
    succeeded(bothBot.runMain()).grid.map((start) => start.side),
    ["long", "short"]
  );
});

test("a grid start from @on_signal is sized like one from main (strategy_program vector)", () => {
  const { runner } = runnerFor(
    lines(
      "fn grids():",
      "    algo.grid.long(90, 110, 4, 0)",
      "    algo.grid.short(90, 110, 4, 1)",
      "",
      "fn main():",
      "    grids()",
      "",
      "@on_signal()",
      "fn on_signal(signal):",
      "    grids()"
    )
  );
  const sized = (outcome: BotRunOutcome): string[] =>
    succeeded(outcome).grid.map(
      (start) => `${start.side}:${start.amount.toString()}`
    );
  const fromMain = sized(runner.runMain());
  assert.equal(fromMain.length, 2);
  assert.deepEqual(sized(runner.runSignal(signal())), fromMain);
});

test("@on_signal may set a position margin that sizes its grid (strategy_program vector)", () => {
  const { runner } = runnerFor(
    lines(
      NO_MAIN,
      "@on_signal()",
      "fn on_signal(signal):",
      '    position.set_margin("long", 0.3)',
      "    algo.grid.long(90, 110, 4, 0)"
    )
  );
  const outcome = succeeded(runner.runSignal(signal()));
  assert.deepEqual(
    outcome.positionMargins.map((action) => [
      action.side,
      action.margin.toString(),
    ]),
    [["long", "0.3"]]
  );
  // Margin 0.3 × leverage 5 instead of the bot margin 20 × 5.
  assert.deepEqual(
    outcome.grid.map((start) => start.amount.toString()),
    ["1.5"]
  );
});

test("grid actions and set_margin fail indicator and event handlers, discarding their actions", () => {
  const { runner } = runnerFor(
    lines(
      NO_MAIN,
      "@on_indicator(60)",
      "fn on_bar():",
      '    position.open("long", 1)',
      "    algo.grid.long(90, 110, 4, 0)",
      "",
      "@on_position_update()",
      "fn on_update():",
      '    position.close("long")',
      '    position.set_margin("long", 1)'
    )
  );
  const [indicator] = [...runner.runIndicator(60)];
  assert.deepEqual(indicator, {
    kind: "error",
    handler: { kind: "indicator", functionName: "on_bar", timeframe: 60 },
    error: {
      kind: "runtime",
      message:
        "algo.grid and position.set_margin actions cannot run from an indicator handler",
    },
  });
  assert.deepEqual(runner.runEvent({ kind: "position_update" }), {
    kind: "error",
    handler: {
      kind: "event",
      event: "position_update",
      functionName: "on_update",
    },
    error: {
      kind: "runtime",
      message:
        "algo.grid and position.set_margin actions cannot run from an event handler",
    },
  });
});

test("margins set by one action size a grid of a later action (strategy_program vector)", () => {
  const host = new TestHost({
    margin: decimal("2"),
    leverage: 10,
    positionMargins: { long: decimal("0.5"), short: null },
  });
  const { runner } = runnerFor(
    lines(
      NO_MAIN,
      '@on_action("margin")',
      "fn on_margin(values):",
      '    position.set_margin("long", 0.7)',
      "",
      '@on_action("grid")',
      "fn on_grid(values):",
      "    algo.grid.long(90, 110, 4, 0)"
    ),
    { host }
  );
  const margin = succeeded(runner.runAction("margin", null));
  assert.deepEqual(
    margin.positionMargins.map((action) => [
      action.side,
      action.margin.toString(),
    ]),
    [["long", "0.7"]]
  );
  host.botConfig = applyPositionMargins(host.botConfig, margin.positionMargins);
  const grid = succeeded(runner.runAction("grid", null));
  assert.equal(grid.grid[0]?.amount.toString(), "7");
});

test("@on_signal reads and keeps the variables main initialized; every handler shares them", () => {
  const { runner } = runnerFor(
    lines(
      "let count = 0",
      "fn main():",
      "    count = 10",
      "",
      "@on_signal()",
      "fn on_signal(signal):",
      "    count = count + 1",
      "    bot.report(count)",
      "",
      '@on_action("count")',
      "fn on_count(values):",
      "    count = count + 100",
      "    bot.report(count)"
    )
  );
  assert.deepEqual(reports(runner.runMain()), []);
  assert.deepEqual(reports(runner.runSignal(signal())), [11]);
  assert.deepEqual(reports(runner.runSignal(signal())), [12]);
  assert.deepEqual(reports(runner.runAction("count", null)), [112]);
  assert.deepEqual(reports(runner.runSignal(signal())), [113]);
  assert.deepEqual(runner.variables.get("count"), {
    type: "number",
    value: 113,
  });
});

test("a signal without @on_signal fails with the live error", () => {
  const { runner } = runnerFor(NO_MAIN);
  assert.deepEqual(runner.runSignal(signal()), {
    kind: "error",
    handler: { kind: "signal", functionName: null },
    error: {
      kind: "runtime",
      message: "bot program does not define an @on_signal handler",
    },
  });
});

test("variables keep assignments made before a handler error; its actions are discarded", () => {
  const { runner } = runnerFor(
    lines(
      "let count = 0",
      NO_MAIN,
      '@on_action("bump")',
      "fn bump(values):",
      "    count = count + 1",
      '    position.open("long", 1)',
      "    if count == 2:",
      '        return Err("second bump fails")',
      "    return None"
    )
  );
  assert.deepEqual(
    actionTypes(succeeded(runner.runAction("bump", null)).actions),
    ["position.open"]
  );
  const second = failed(runner.runAction("bump", null));
  assert.deepEqual(second.error, {
    kind: "raised",
    message: "second bump fails",
  });
  assert.deepEqual(runner.variables.get("count"), { type: "number", value: 2 });
  assert.equal(succeeded(runner.runAction("bump", null)).actions.length, 1);
  assert.deepEqual(runner.variables.get("count"), { type: "number", value: 3 });
});

test("@on_signal receives the signal and @on_action its values", () => {
  const { runner } = runnerFor(
    lines(
      NO_MAIN,
      "@on_signal()",
      "fn on_signal(signal):",
      "    bot.report(signal)",
      "",
      '@on_action("set_amount")',
      "fn set_amount(values):",
      "    bot.report(values)"
    )
  );
  const signalObject = {
    symbol_key: SYMBOL_KEY,
    direction: "both",
    code: "test",
    price: 100,
    leverage: 1,
    margin: 100,
    values: { amount: 3 },
    notify_user_ids: [],
  };
  const signalRun = succeeded(
    runner.runSignal(signal({ values: { amount: 3 } }))
  );
  assert.deepEqual(signalRun.handler, {
    kind: "signal",
    functionName: "on_signal",
  });
  assert.deepEqual(reports(signalRun), [signalObject]);
  assert.deepEqual(reports(runner.runAction("set_amount", { amount: 25 })), [
    { amount: 25 },
  ]);
});

test("handlers read the bot config, current price and positions from the host", () => {
  const host = new TestHost({ realizedPnl: decimal("10") });
  host.price = 101.5;
  host.held = [position("long", 2)];
  const { runner } = runnerFor(
    lines(
      "fn main():",
      "    bot.report($.bot.config.auto_max_amount)",
      "    bot.report(current_price)",
      '    bot.report(position.get("long"))',
      '    bot.report(position.get("short"))',
      "    bot.report(bot.symbol_key)",
      "    bot.report(market_decision)"
    ),
    { host }
  );
  assert.deepEqual(reports(runner.runMain()), [
    150,
    101.5,
    {
      side: "long",
      direction: "long",
      closed: false,
      quantity: 2,
      entry_price: 100,
      pnl: 0,
      unrealized_pnl: 0,
      realized_pnl: 0,
      fee: 0,
      funding_fee: 0,
      leverage: 5,
      updated_at: 0,
    },
    null,
    SYMBOL_KEY,
    null,
  ]);
  host.price = null;
  host.held = [];
  assert.deepEqual(reports(runner.runMain()), [
    150,
    null,
    null,
    null,
    SYMBOL_KEY,
    null,
  ]);
});

test("an invalid bot configuration fails the run before the handler starts", () => {
  const host = new TestHost({ margin: Decimal.ZERO });
  const { runner } = runnerFor(
    lines("let calls = 1", "fn main():", "    return None"),
    {
      host,
    }
  );
  assert.deepEqual(failed(runner.runMain()).error, {
    kind: "runtime",
    message: "bot margin must be positive",
  });
  assert.equal(runner.variables.size, 0);
});

test("datetime.now() is the host clock and symbol functions use the run symbol", () => {
  const { runner } = runnerFor(
    lines(
      "fn main():",
      "    bot.report(datetime.now())",
      "    bot.report(symbol.round_price(100.126, bot.symbol_key))",
      "    bot.report(symbol.round_qty(1.23456, bot.symbol_key))",
      "    bot.report(symbol.min_order_qty(bot.symbol_key))"
    ),
    { now: 1_696_032_000_000 }
  );
  assert.deepEqual(reports(runner.runMain()), [
    1_696_032_000_000,
    100.13,
    1.234,
    "0.001",
  ]);
});

test("direct ta calls read the @program timeframe inside @on_indicator of another timeframe", () => {
  const candles = (closes: readonly number[], timeframe: number): Candle[] =>
    closes.map((close, index) => ({
      timestamp: index * timeframe * 1000,
      open: close,
      high: close,
      low: close,
      close,
      volume: 1,
    }));
  const ta = new Map<number, TaContext>([
    [60, new TaContext(60, candles([1, 2, 3, 4, 5], 60))],
    [300, new TaContext(300, candles([100, 200, 300], 300))],
  ]);
  const { runner } = runnerFor(
    lines(
      "// @program(timeframe=60)",
      NO_MAIN,
      "@on_indicator(300)",
      "fn on_five():",
      "    bot.report(ta.candle().close)",
      "    bot.report(ta.secure(300, ta.candle()).close)"
    ),
    { ta }
  );
  const [outcome] = [...runner.runIndicator(300)];
  assert.ok(outcome !== undefined);
  assert.deepEqual(reports(outcome), [5, 300]);
});

test("indicator handlers of one timeframe run one at a time, after the caller applies each", () => {
  const host = new TestHost();
  const { runner } = runnerFor(
    lines(
      NO_MAIN,
      "@on_indicator(60)",
      "fn first():",
      '    position.open("long", 1)',
      "",
      "@on_indicator(60)",
      "fn second():",
      '    let held = position.get("long") != None',
      "    bot.report(held)"
    ),
    { host }
  );
  const handlers: string[] = [];
  const seen: JsonValue[] = [];
  for (const outcome of runner.runIndicator(60)) {
    const success = succeeded(outcome);
    handlers.push(success.handler.functionName ?? "");
    seen.push(...reports(success));
    if (success.actions.some((action) => action.type === "position.open")) {
      host.held = [position("long", 1)];
    }
  }
  assert.deepEqual(handlers, ["first", "second"]);
  assert.deepEqual(seen, [true]);
  assert.deepEqual([...runner.runIndicator(300)], []);
});

test("event handlers receive the order update or position payload", () => {
  const { runner } = runnerFor(
    lines(
      NO_MAIN,
      "@on_order_update()",
      "fn on_order(order):",
      "    bot.report(order.status)",
      "    bot.report(order.filled_quantity)",
      "",
      "@on_position_closed()",
      "fn on_closed(position):",
      "    bot.report(position.closed)",
      "    bot.report(position.quantity)"
    )
  );
  const order = runner.runEvent({
    kind: "order_update",
    order: {
      exchangeOrderId: "sim-1",
      clientOrderId: null,
      symbolKey: SYMBOL_KEY,
      side: "sell",
      positionSide: "short",
      orderType: "limit",
      status: "filled",
      quantity: decimal("2"),
      filledQuantity: decimal("2.000"),
      price: 101,
      triggerPrice: null,
      triggerPriceSource: null,
      averagePrice: 101,
      commission: null,
      realizedProfit: null,
      updatedAt: 60_000,
    },
  });
  assert.deepEqual(reports(order), ["filled", "2.000"]);
  const closed = runner.runEvent({
    kind: "position_closed",
    position: { ...position("short", 2), closed: true },
  });
  assert.deepEqual(reports(closed), [true, 2]);
});

test("a missing event or action handler fails with the live text", () => {
  const { runner } = runnerFor(NO_MAIN);
  assert.deepEqual(
    runner.runEvent({
      kind: "order_update",
      order: {
        exchangeOrderId: "sim-1",
        clientOrderId: null,
        symbolKey: SYMBOL_KEY,
        side: "buy",
        positionSide: null,
        orderType: "market",
        status: "new",
        quantity: 1,
        filledQuantity: 0,
        price: null,
        triggerPrice: null,
        triggerPriceSource: null,
        averagePrice: null,
        commission: null,
        realizedProfit: null,
        updatedAt: 0,
      },
    }),
    {
      kind: "error",
      handler: { kind: "event", event: "order_update", functionName: null },
      error: {
        kind: "runtime",
        message: "bot program does not define the on_order_update handler",
      },
    }
  );
  assert.deepEqual(runner.runAction('stop "now"', null), {
    kind: "error",
    handler: { kind: "action", code: 'stop "now"', functionName: null },
    error: {
      kind: "runtime",
      message:
        'bot program does not define an @on_action("stop \\"now\\"") handler',
    },
  });
});

test("the market decision handler can run and sees None as $.market_decision", () => {
  const { runner } = runnerFor(
    lines(
      NO_MAIN,
      "@on_market_decision()",
      "fn on_decision():",
      "    bot.report($.market_decision)"
    )
  );
  assert.deepEqual(reports(runner.runEvent({ kind: "market_decision" })), [
    null,
  ]);
});
