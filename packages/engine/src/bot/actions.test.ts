import test from "node:test";
import assert from "node:assert/strict";

import { assertNever } from "../assertNever";
import { createBuiltinRegistry } from "../functions";
import { ValueProgramContext } from "../runtime/context";
import { formatEngineError } from "../runtime/errors";
import { compileEffects } from "../runtime/execution";
import { Decimal } from "../value/decimal";
import { toJson } from "../value/json";
import { fail } from "../value/result";
import {
  FALSE_VALUE,
  NULL_VALUE,
  TRUE_VALUE,
  emptyObject,
  objectValue,
  stringValue,
} from "../value/value";
import {
  ProgramEffectsCollector,
  inApplyOrder,
  orderFingerprint,
  protectionError,
} from "./actions";
import { NO_POSITION_MARGINS } from "./host";
import { EMPTY_POSITION_SIZING, positionSizingFromConfig } from "./sizing";
import type { FunctionRegistry } from "../runtime/registry";
import type { ProgramVariables } from "../runtime/scopes";
import type { ValueResult } from "../value/result";
import type { Value } from "../value/value";
import type {
  BotAction,
  BotPlaceOrderAction,
  EvaluationScope,
  ProgramEffects,
} from "./actions";
import type { GridUpdateAction } from "./grid";
import type { BotConfig, BotPositionSnapshot } from "./host";
import type { PositionSizing } from "./sizing";

const BUILTINS = createBuiltinRegistry({ now: () => 0, symbols: null });

function decimal(text: string): Decimal {
  const parsed = Decimal.parse(text);
  if (!parsed.ok) {
    throw new Error(parsed.message);
  }
  return parsed.value;
}

function num(value: number): Value {
  return { type: "number", value };
}

function text(value: string): Value {
  return stringValue(value);
}

type Harness = {
  readonly registry: FunctionRegistry;
  readonly collector: ProgramEffectsCollector;
};

function harness(positions: readonly BotPositionSnapshot[] = []): Harness {
  const registry = BUILTINS.extend();
  const collector = new ProgramEffectsCollector();
  collector.register(registry, positions);
  return { registry, collector };
}

/** The error message of a direct host function call, or "ok". */
function callError(name: string, args: readonly Value[]): string {
  const result = harness().registry.call(name, args);
  return result.ok ? "ok" : result.message;
}

type RunOptions = {
  readonly entry?: string;
  readonly args?: readonly Value[];
  readonly scope?: EvaluationScope;
  readonly sizing?: PositionSizing;
  readonly context?: Value;
  readonly positions?: readonly BotPositionSnapshot[];
  readonly variables?: ProgramVariables;
};

/** Runs one handler of `source` and finishes its effects. */
function run(
  source: string,
  options: RunOptions = {}
): ValueResult<ProgramEffects> {
  const compiled = compileEffects(source);
  if (!compiled.ok) {
    return fail(formatEngineError(compiled.error));
  }
  const { registry, collector } = harness(options.positions);
  const result = compiled.value.executeFunctionWithState(
    options.entry ?? "main",
    options.args ?? [],
    new ValueProgramContext(options.context ?? emptyObject()),
    registry,
    options.variables ?? new Map()
  );
  if (!result.ok) {
    return fail(formatEngineError(result.error));
  }
  return collector.finish(
    options.scope ?? "main",
    options.sizing ?? EMPTY_POSITION_SIZING
  );
}

function effects(source: string, options: RunOptions = {}): ProgramEffects {
  const result = run(source, options);
  if (!result.ok) {
    throw new Error(result.message);
  }
  return result.value;
}

function runError(source: string, options: RunOptions = {}): string {
  const result = run(source, options);
  return result.ok ? "ok" : result.message;
}

function lines(...source: string[]): string {
  return source.join("\n");
}

type ActionView = { readonly [key: string]: string | boolean | null };

/** An action with decimals as text, for deep comparison. */
function view(action: BotAction): ActionView {
  switch (action.type) {
    case "position.open":
      return {
        type: action.type,
        side: action.side,
        quantity: action.quantity.toString(),
        price: action.price === null ? null : action.price.toString(),
        orderType: action.orderType,
        note: action.note,
        mark: action.mark,
      };
    case "position.close":
      return { type: action.type, side: action.side, reason: action.reason };
    case "position.cancel":
      return { type: action.type, side: action.side };
    case "position.update_entry_price":
      return {
        type: action.type,
        side: action.side,
        price: action.price.toString(),
      };
    case "position.set_stop_loss":
    case "position.set_take_profit":
    case "position.set_stop_loss_prc":
    case "position.set_take_profit_prc":
      return {
        type: action.type,
        side: action.side,
        value: action.value.toString(),
      };
    case "order.place":
      return {
        type: action.type,
        side: action.side,
        orderSide: action.orderSide,
        quantity: action.quantity.toString(),
        price: action.price.toString(),
        mark: action.mark,
        reduceOnly: action.reduceOnly,
        note: action.note,
      };
    case "order.cancel":
      return { type: action.type, mark: action.mark };
    case "bot.stop":
      return { type: action.type };
    default:
      return assertNever(action);
  }
}

function updateView(update: GridUpdateAction): ActionView {
  const base = { side: update.side, raiseIfMissing: update.raiseIfMissing };
  switch (update.update.kind) {
    case "count":
      return { ...base, kind: "count", value: String(update.update.count) };
    case "amount":
      return {
        ...base,
        kind: "amount",
        value: update.update.amount.normalize().toString(),
      };
    case "lower_price":
      return {
        ...base,
        kind: "lower_price",
        value: String(update.update.price),
      };
    case "upper_price":
      return {
        ...base,
        kind: "upper_price",
        value: String(update.update.price),
      };
    default:
      return assertNever(update.update);
  }
}

function config(overrides: Partial<BotConfig> = {}): BotConfig {
  return {
    direction: "both",
    margin: decimal("2"),
    leverage: 10,
    realizedPnl: Decimal.ZERO,
    positionMargins: NO_POSITION_MARGINS,
    ...overrides,
  };
}

function sizingOf(value: BotConfig): PositionSizing {
  const result = positionSizingFromConfig(value);
  if (!result.ok) {
    throw new Error(result.message);
  }
  return result.value;
}

/** Bot with margin 2 and leverage 10; the long side has margin 0.5. */
const MARGIN_SIZING = sizingOf(
  config({ positionMargins: { long: decimal("0.5"), short: null } })
);

function amounts(result: ProgramEffects): string[] {
  return result.grid.map((start) => start.amount.normalize().toString());
}

function margins(result: ProgramEffects): string[] {
  return result.positionMargins.map(
    (action) => `${action.side}:${action.margin.toString()}`
  );
}

test("programs collect typed position and order actions", () => {
  // Live `quantflow_collects_typed_position_and_order_actions`.
  const result = effects(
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
  assert.deepEqual(result.actions.map(view), [
    { type: "position.close", side: "short", reason: "risk exit" },
    { type: "position.update_entry_price", side: "long", price: "102" },
    { type: "position.set_stop_loss", side: "long", value: "88" },
    { type: "position.set_take_profit", side: "long", value: "110" },
    {
      type: "position.open",
      side: "long",
      quantity: "2.5",
      price: "101.25",
      orderType: "limit",
      note: "initial entry",
      mark: "initial-entry",
    },
    { type: "order.cancel", mark: "old-entry" },
    {
      type: "order.place",
      side: "short",
      orderSide: "buy",
      quantity: "1.5",
      price: "99.5",
      mark: "short-exit",
      reduceOnly: true,
      note: "reduce",
    },
  ]);
  assert.deepEqual(result.grid, []);
  assert.deepEqual(result.gridUpdates, []);
});

test("both is rejected for position actions", () => {
  // Live `quantflow_rejects_ambiguous_both_direction_position_actions`.
  assert.equal(
    runError('fn main():\n    position.close("both")'),
    "position.close requires long or short direction"
  );
});

test("optional position.open and order.place arguments take live defaults", () => {
  const result = effects(
    lines(
      "fn main():",
      '    position.open("short", 1)',
      '    position.open("long", 2, None, None, None, None)',
      '    position.close("long")',
      '    order.place("long", "sell", 1, 120, "tp")'
    )
  );
  assert.deepEqual(result.actions.map(view), [
    {
      type: "position.close",
      side: "long",
      reason: "QuantFlow requested close",
    },
    {
      type: "position.open",
      side: "short",
      quantity: "1",
      price: null,
      orderType: "market",
      note: "",
      mark: null,
    },
    {
      type: "position.open",
      side: "long",
      quantity: "2",
      price: null,
      orderType: "market",
      note: "",
      mark: null,
    },
    {
      type: "order.place",
      side: "long",
      orderSide: "sell",
      quantity: "1",
      price: "120",
      mark: "tp",
      reduceOnly: false,
      note: null,
    },
  ]);
});

test("program numbers become action decimals through their shortest text", () => {
  // Intentional difference from live: live converts 0.3 and 101.1 with every
  // binary digit (0.2999999999999999888977697537,
  // 101.09999999999999431565811391).
  const result = effects(
    lines(
      "fn main():",
      '    position.open("long", 0.3, 101.1)',
      '    order.place("long", "buy", decimal.from("1.50"), 99, "dip")'
    )
  );
  assert.deepEqual(
    result.actions.map(view).map((action) => [action.quantity, action.price]),
    [
      ["0.3", "101.1"],
      ["1.50", "99"],
    ]
  );
});

test("host functions validate their arguments with the live texts", () => {
  const cases: [string, Value[], string][] = [
    [
      "position.open",
      [],
      "position.open expects direction, quantity, and optional price, order type, note, and mark",
    ],
    [
      "position.open",
      [
        text("long"),
        num(1),
        NULL_VALUE,
        NULL_VALUE,
        NULL_VALUE,
        NULL_VALUE,
        NULL_VALUE,
      ],
      "position.open expects direction, quantity, and optional price, order type, note, and mark",
    ],
    [
      "position.open",
      [num(1), num(1)],
      "position.open direction must be a string",
    ],
    [
      "position.open",
      [text("both"), num(1)],
      "position.open requires long or short direction",
    ],
    [
      "position.open",
      [text("up"), num(1)],
      "position.open direction must be long or short, got `up`",
    ],
    [
      "position.open",
      [text("long"), NULL_VALUE],
      "position.open quantity must be a positive number",
    ],
    [
      "position.open",
      [text("long"), num(0)],
      "position.open quantity must be a positive number or None",
    ],
    [
      "position.open",
      [text("long"), text("1")],
      "position.open quantity must be a positive number or None",
    ],
    [
      "position.open",
      [text("long"), num(1), num(-5)],
      "position.open price must be a positive number or None",
    ],
    [
      "position.open",
      [text("long"), num(1), NULL_VALUE, num(5)],
      "position.open order type must be a string or None",
    ],
    [
      "position.open",
      [text("long"), num(1), NULL_VALUE, text("post_only")],
      "invalid order type: post_only",
    ],
    [
      "position.open",
      [text("long"), num(1), NULL_VALUE, NULL_VALUE, num(3)],
      "position.open note must be a string or None",
    ],
    [
      "position.open",
      [text("long"), num(1), NULL_VALUE, NULL_VALUE, NULL_VALUE, text("")],
      "position.open mark must not be empty",
    ],
    [
      "position.close",
      [],
      "position.close expects direction and an optional reason",
    ],
    [
      "position.close",
      [text("long"), num(1)],
      "position.close reason must be a string or None",
    ],
    [
      "position.cancel",
      [text("long"), text("x")],
      "position.cancel expects a direction",
    ],
    [
      "position.cancel",
      [text("both")],
      "position.cancel requires long or short direction",
    ],
    [
      "position.update_entry_price",
      [text("long")],
      "position.update_entry_price expects direction and price",
    ],
    [
      "position.update_entry_price",
      [text("long"), NULL_VALUE],
      "position.update_entry_price price must be a positive number",
    ],
    [
      "position.update_entry_price",
      [text("long"), num(0)],
      "position.update_entry_price price must be a positive number or None",
    ],
    [
      "position.set_stop_loss",
      [text("long")],
      "position.set_stop_loss expects direction and value",
    ],
    [
      "position.set_take_profit_prc",
      [text("short"), num(-1)],
      "position.set_take_profit_prc value must be a positive number or None",
    ],
    [
      "position.set_stop_loss_prc",
      [text("both"), num(1)],
      "position.set_stop_loss_prc requires long or short direction",
    ],
    [
      "position.set_margin",
      [text("long")],
      "position.set_margin expects direction and margin",
    ],
    [
      "position.set_margin",
      [text("both"), num(1)],
      "position.set_margin direction must be `long` or `short`",
    ],
    [
      "position.set_margin",
      [text("long"), num(0)],
      "position.set_margin margin must be a positive USD/USDT amount",
    ],
    [
      "position.set_margin",
      [text("long"), num(0.00000000000000004)],
      "position.set_margin margin must be a positive USD/USDT amount",
    ],
    [
      "order.place",
      [text("long"), text("buy"), num(1), num(1)],
      "order.place expects direction, side, quantity, price, mark, and optional reduce-only and note",
    ],
    [
      "order.place",
      [text("long"), num(1), num(1), num(1), text("m")],
      "order.place side must be a string",
    ],
    [
      "order.place",
      [text("long"), text("hold"), num(1), num(1), text("m")],
      "invalid order side: hold",
    ],
    [
      "order.place",
      [text("long"), text("buy"), num(0), num(1), text("m")],
      "order.place quantity must be a positive number or None",
    ],
    [
      "order.place",
      [text("long"), text("buy"), num(1), NULL_VALUE, text("m")],
      "order.place price must be a positive number",
    ],
    [
      "order.place",
      [text("long"), text("buy"), num(1), num(1), num(5)],
      "order.place mark must be a string",
    ],
    [
      "order.place",
      [text("long"), text("buy"), num(1), num(1), text("")],
      "order.place mark must not be empty",
    ],
    [
      "order.place",
      [text("long"), text("buy"), num(1), num(1), text("m"), NULL_VALUE],
      "order.place reduce-only must be boolean",
    ],
    [
      "order.place",
      [
        text("long"),
        text("buy"),
        num(1),
        num(1),
        text("m"),
        TRUE_VALUE,
        num(7),
      ],
      "order.place note must be a string or None",
    ],
    ["order.cancel", [], "order.cancel expects one order mark"],
    ["order.cancel", [num(1)], "order.cancel mark must be a string"],
    ["order.cancel", [text("")], "order.cancel mark must not be empty"],
    ["bot.stop", [num(1)], "bot.stop does not accept arguments"],
    ["bot.report", [], "bot.report expects one payload"],
    ["alert.info", [], "alert.info expects one message string"],
    ["alert.info", [num(1)], "alert.info message must be a non-empty string"],
    [
      "alert.warn",
      [text("  \u2003\t")],
      "alert.warn message must be a non-empty string",
    ],
    [
      "alert.error",
      [text("\u0085")],
      "alert.error message must be a non-empty string",
    ],
    [
      "position.get",
      [],
      "position.get expects one direction: long, short, or both",
    ],
    ["position.get", [num(1)], "position.get direction must be a string"],
    [
      "position.get",
      [text("up")],
      "position.get direction must be long, short, or both, got `up`",
    ],
  ];
  for (const [name, args, expected] of cases) {
    assert.equal(callError(name, args), expected, name);
  }
});

test("valid host calls return None", () => {
  const { registry } = harness();
  for (const [name, args] of [
    ["bot.stop", []],
    ["bot.report", [num(1)]],
    ["alert.info", [text("ready")]],
    ["position.cancel", [text("long")]],
    [
      "order.place",
      [text("long"), text("buy"), num(1), num(1), text("m"), FALSE_VALUE],
    ],
  ] satisfies [string, Value[]][]) {
    assert.deepEqual(registry.call(name, args), {
      ok: true,
      value: NULL_VALUE,
    });
  }
});

test("actions apply in live batch order with one final stop", () => {
  const result = effects(
    lines(
      "fn main():",
      "    bot.stop()",
      '    order.place("long", "buy", 1, 95, "dip")',
      '    order.cancel("stale")',
      '    position.open("long", 1)',
      '    position.set_take_profit_prc("long", 2)',
      '    position.set_stop_loss_prc("long", 1)',
      '    position.update_entry_price("long", 99)',
      '    position.cancel("short")',
      '    position.close("long")',
      "    bot.stop()",
      '    position.close("short")'
    )
  );
  assert.deepEqual(
    result.actions.map((action) =>
      "side" in action ? `${action.type}:${action.side}` : action.type
    ),
    [
      "position.close:long",
      "position.close:short",
      "position.cancel:short",
      "position.update_entry_price:long",
      "position.set_take_profit_prc:long",
      "position.set_stop_loss_prc:long",
      "position.open:long",
      "order.cancel",
      "order.place:long",
      "bot.stop",
    ]
  );
  assert.deepEqual(inApplyOrder([]), []);
});

function placeAction(
  overrides: Partial<BotPlaceOrderAction> = {}
): BotPlaceOrderAction {
  return {
    type: "order.place",
    side: "long",
    orderSide: "buy",
    quantity: decimal("1"),
    price: decimal("95"),
    mark: "dip",
    reduceOnly: false,
    note: null,
    ...overrides,
  };
}

test("an order fingerprint changes with any requested field", () => {
  const base = orderFingerprint(placeAction());
  assert.equal(orderFingerprint(placeAction()), base);
  for (const changed of [
    placeAction({ price: decimal("96") }),
    placeAction({ quantity: decimal("2") }),
    placeAction({ reduceOnly: true }),
    placeAction({ note: "re-entry" }),
    placeAction({ orderSide: "sell" }),
    placeAction({ side: "short" }),
  ]) {
    assert.notEqual(orderFingerprint(changed), base);
  }
});

test("protections need positive prices and percents below 100", () => {
  const side = "long";
  assert.equal(
    protectionError({
      type: "position.set_take_profit_prc",
      side,
      value: decimal("99.5"),
    }),
    null
  );
  assert.equal(
    protectionError({
      type: "position.set_take_profit_prc",
      side,
      value: decimal("100"),
    }),
    "bot-program take-profit percentage must be greater than zero and less than 100"
  );
  assert.equal(
    protectionError({
      type: "position.set_stop_loss_prc",
      side,
      value: decimal("150"),
    }),
    "bot-program stop-loss percentage must be greater than zero and less than 100"
  );
  assert.equal(
    protectionError({
      type: "position.set_stop_loss",
      side,
      value: Decimal.ZERO,
    }),
    "bot-program stop-loss price must be positive"
  );
  assert.equal(
    protectionError({
      type: "position.set_take_profit",
      side,
      value: decimal("150"),
    }),
    null
  );
});

function position(
  overrides: Partial<BotPositionSnapshot> = {}
): BotPositionSnapshot {
  return {
    side: "long",
    closed: false,
    quantity: 2,
    entryPrice: 100,
    pnl: null,
    unrealizedPnl: null,
    realizedPnl: null,
    fee: null,
    fundingFee: null,
    leverage: 10,
    updatedAt: 1000,
    ...overrides,
  };
}

test("position.get returns the side's snapshot or None", () => {
  const long = position();
  const short = position({ side: "short", quantity: 3 });
  const get = (
    positions: readonly BotPositionSnapshot[],
    direction: string
  ): string => {
    const result = harness(positions).registry.call("position.get", [
      text(direction),
    ]);
    return result.ok ? JSON.stringify(toJson(result.value)) : result.message;
  };
  const sideOf = (
    positions: readonly BotPositionSnapshot[],
    direction: string
  ): string => {
    const result = harness(positions).registry.call("position.get", [
      text(direction),
    ]);
    if (!result.ok) {
      return result.message;
    }
    const value = result.value;
    if (value.type !== "object") {
      return value.type;
    }
    const side = value.entries.get("side");
    return side !== undefined && side.type === "string" ? side.value : "?";
  };
  assert.equal(sideOf([long, short], "long"), "long");
  assert.equal(sideOf([long, short], "short"), "short");
  assert.equal(sideOf([long], "short"), "null");
  assert.equal(sideOf([short], "both"), "short");
  assert.equal(sideOf([], "both"), "null");
  assert.equal(
    get([long, short], "both"),
    'position.get("both") is ambiguous while multiple positions are active'
  );
  assert.equal(
    get([short], "short"),
    JSON.stringify({
      side: "short",
      direction: "short",
      closed: false,
      quantity: 3,
      entry_price: 100,
      pnl: null,
      unrealized_pnl: null,
      realized_pnl: null,
      fee: null,
      funding_fee: null,
      leverage: 10,
      updated_at: 1000,
    })
  );
});

test("alerts and reports are collected in call order", () => {
  // Live `quantflow_collects_info_warning_and_critical_alerts`.
  const result = effects(
    lines(
      "fn main():",
      '    alert.info("ready")',
      '    bot.report("first")',
      '    alert.warn("check this")',
      '    alert.error("failed")',
      "    bot.report([1, 2])"
    )
  );
  assert.deepEqual(result.alerts, [
    { severity: "info", message: "ready" },
    { severity: "warning", message: "check this" },
    { severity: "critical", message: "failed" },
  ]);
  assert.deepEqual(result.reports.map(toJson), ["first", [1, 2]]);
});

test("an invalid action call fails the handler with its error", () => {
  assert.equal(
    runError(
      lines(
        "fn main():",
        '    position.open("long", 1)',
        '    position.open("long", 0)'
      )
    ),
    "position.open quantity must be a positive number or None"
  );
});

test("grid starts validate arity, types, integer count and modes", () => {
  // Live `algo_grid_validates_arity_types_integer_count_and_modes`.
  const arity =
    "algo.grid.long expects lower, upper, count, mode, and an optional USD/USDT amount";
  const cases: [string, Value[], string][] = [
    ["algo.grid.long", [num(1), num(2), num(3)], arity],
    [
      "algo.grid.long",
      [num(1), num(2), num(3), num(0), num(100), num(1)],
      arity,
    ],
    [
      "algo.grid.long",
      [num(1), num(2), num(3), num(0), num(0)],
      "algo.grid.long amount must be a positive USD/USDT amount",
    ],
    [
      "algo.grid.long",
      [num(1), num(2), num(3), num(0), NULL_VALUE],
      "algo.grid.long amount must be a positive USD/USDT amount",
    ],
    [
      "algo.grid.long",
      [text("low"), num(2), num(3), num(0)],
      "algo.grid.long lower must be numeric and finite",
    ],
    [
      "algo.grid.long",
      [num(1), text("high"), num(3), num(0)],
      "algo.grid.long upper must be numeric and finite",
    ],
    [
      "algo.grid.long",
      [num(1e300), num(2), num(3), num(0)],
      "algo.grid.long lower must be numeric and finite",
    ],
    [
      "algo.grid.long",
      [num(1), num(2), text("4"), num(0)],
      "Grid count must be numeric",
    ],
    [
      "algo.grid.long",
      [num(1), num(2), num(3.5), num(0)],
      "Grid count must be an integer",
    ],
    [
      "algo.grid.long",
      [num(1), num(2), num(3), text("arithmetic")],
      "long mode must be numeric",
    ],
    [
      "algo.grid.long",
      [num(1), num(2), num(3), num(2)],
      "long mode must be 0 (arithmetic) or 1 (geometric)",
    ],
    [
      "algo.grid.long",
      [num(1), num(2), num(1), num(0)],
      "algo.grid.long count must be between 2 and 1000",
    ],
    [
      "algo.grid.long",
      [num(1), num(2), num(1001), num(0)],
      "algo.grid.long count must be between 2 and 1000",
    ],
    [
      "algo.grid.short",
      [num(1), num(2), num(3), num(2)],
      "short mode must be 0 (arithmetic) or 1 (geometric)",
    ],
  ];
  for (const [name, args, expected] of cases) {
    assert.equal(callError(name, args), expected);
  }
});

test("a grid may start once per side in one evaluation", () => {
  assert.equal(
    runError(
      lines(
        "fn main():",
        "    algo.grid.long(90, 110, 4, 0, 100)",
        "    algo.grid.long(90, 110, 4, 0, 100)"
      )
    ),
    "a Grid QuantFlow program may execute one action per direction; algo.grid.long duplicates an existing direction"
  );
  const result = effects(
    lines(
      "fn main():",
      "    algo.grid.long(90, 110, 4, 0, 100)",
      "    algo.grid.short(90, 110, 4, 1, 100)"
    ),
    { sizing: MARGIN_SIZING }
  );
  assert.deepEqual(
    result.grid.map((start) => [start.side, start.spacing, start.count]),
    [
      ["long", "arithmetic", 4],
      ["short", "geometric", 4],
    ]
  );
});

test("grid setters default raise_if_missing to false and accept a boolean", () => {
  // Live `grid_setters_raise_if_missing_defaults_to_false_and_accepts_a_boolean`.
  const result = effects(
    lines(
      "fn main():",
      '    algo.grid.set_count("long", 6)',
      '    algo.grid.set_upper_price("short", 105, true)',
      '    algo.grid.set_lower_price("long", 95, false)'
    )
  );
  assert.deepEqual(result.gridUpdates.map(updateView), [
    { side: "long", raiseIfMissing: false, kind: "count", value: "6" },
    { side: "short", raiseIfMissing: true, kind: "upper_price", value: "105" },
    { side: "long", raiseIfMissing: false, kind: "lower_price", value: "95" },
  ]);
});

test("grid setters reject bad raise_if_missing, arity, sides and values", () => {
  // Live `grid_setters_reject_a_non_boolean_raise_if_missing_and_extra_arguments`.
  const cases: [string, Value[], string][] = [
    [
      "algo.grid.set_count",
      [text("long"), num(6), text("true")],
      "algo.grid.set_count raise_if_missing must be true or false",
    ],
    [
      "algo.grid.set_upper_price",
      [text("short"), num(110), num(1)],
      "algo.grid.set_upper_price raise_if_missing must be true or false",
    ],
    [
      "algo.grid.set_lower_price",
      [text("long"), num(50), TRUE_VALUE, TRUE_VALUE],
      "algo.grid.set_lower_price expects direction, value, and optional raise_if_missing",
    ],
    [
      "algo.grid.set_count",
      [text("long")],
      "algo.grid.set_count expects direction, value, and optional raise_if_missing",
    ],
    [
      "algo.grid.set_count",
      [text("both"), num(5)],
      "algo.grid.set_count direction must be `long` or `short`",
    ],
    [
      "algo.grid.set_count",
      [text("long"), num(1)],
      "algo.grid.set_count count must be between 2 and 1000",
    ],
    [
      "algo.grid.set_count",
      [text("long"), num(2.5)],
      "Grid count must be an integer",
    ],
    [
      "algo.grid.set_lower_price",
      [text("long"), num(0)],
      "algo.grid.set_lower_price value must be a positive finite price",
    ],
    [
      "algo.grid.set_upper_price",
      [text("short"), text("110")],
      "algo.grid.set_upper_price value must be a positive finite price",
    ],
  ];
  for (const [name, args, expected] of cases) {
    assert.equal(callError(name, args), expected);
  }
});

test("removed grid functions stay unregistered", () => {
  assert.match(
    runError('fn main():\n    algo.grid.set_amount("long", 100)'),
    /algo\.grid\.set_amount/
  );
});

test("a grid start uses the position margin times leverage", () => {
  // Live `grid_start_uses_the_position_margin_times_leverage`.
  const result = effects(
    lines(
      "fn main():",
      "    algo.grid.long(90, 110, 4, 0)",
      "    algo.grid.short(90, 110, 4, 1)"
    ),
    { sizing: MARGIN_SIZING }
  );
  assert.deepEqual(amounts(result), ["5", "20"]);
  assert.deepEqual(result.gridUpdates, []);
  assert.deepEqual(result.positionMargins, []);
});

test("a stored-scale bot margin yields margins without trailing zeros", () => {
  // Live `stored_scale_bot_margin_yields_margins_without_trailing_zeros`.
  const context = objectValue([
    ["bot", objectValue([["config", objectValue([["margin", num(0.4)]])]])],
  ]);
  const result = effects(
    lines(
      "fn main():",
      '    let config = object.get(object.get($, "bot"), "config")',
      '    position.set_margin("long", object.get(config, "margin") / 2.0)',
      "    algo.grid.long(90, 110, 4, 0)",
      "    algo.grid.short(90, 110, 4, 1)"
    ),
    {
      context,
      sizing: sizingOf(config({ margin: decimal("0.4000000000000000") })),
    }
  );
  assert.deepEqual(margins(result), ["long:0.2"]);
  assert.deepEqual(
    result.grid.map((start) => start.amount.toString()),
    ["2", "4"]
  );
});

test("set_margin before or after a grid start sizes that grid", () => {
  // Live `set_margin_before_a_grid_start_sizes_that_grid` and
  // `set_margin_after_a_grid_start_resizes_that_grid`.
  const before = effects(
    lines(
      "fn main():",
      '    position.set_margin("short", 0.3)',
      "    algo.grid.short(90, 110, 4, 1)"
    ),
    { sizing: MARGIN_SIZING }
  );
  assert.deepEqual(amounts(before), ["3"]);
  assert.deepEqual(before.gridUpdates, []);
  assert.deepEqual(margins(before), ["short:0.3"]);

  const after = effects(
    lines(
      "fn main():",
      "    algo.grid.long(90, 110, 4, 0)",
      '    position.set_margin("long", 0.2)'
    ),
    { sizing: MARGIN_SIZING }
  );
  assert.deepEqual(amounts(after), ["2"]);
  assert.deepEqual(after.gridUpdates, []);
});

test("set_margin without a grid start updates an active grid amount", () => {
  // Live `set_margin_without_a_grid_start_updates_an_active_grid_amount`.
  const result = effects(
    lines(
      "fn main():",
      '    position.set_margin("short", 0.1)',
      '    position.set_margin("short", 0.4)'
    ),
    { sizing: MARGIN_SIZING }
  );
  assert.deepEqual(result.grid, []);
  assert.deepEqual(result.gridUpdates.map(updateView), [
    { side: "short", raiseIfMissing: false, kind: "amount", value: "4" },
  ]);
  assert.deepEqual(margins(result), ["short:0.1", "short:0.4"]);
  assert.equal(result.sizing.margins.short?.toString(), "0.4");
});

test("a grid amount argument overrides or sets the position margin", () => {
  // Live `grid_amount_argument_overrides_the_position_margin` and
  // `grid_amount_without_set_margin_sets_the_position_margin`.
  const overridden = effects(
    lines(
      "fn main():",
      '    position.set_margin("long", 0.2)',
      "    algo.grid.long(90, 110, 4, 0, 100)",
      "    algo.grid.short(90, 110, 4, 1)"
    ),
    { sizing: MARGIN_SIZING }
  );
  assert.deepEqual(amounts(overridden), ["100", "20"]);
  assert.deepEqual(overridden.gridUpdates, []);
  assert.deepEqual(margins(overridden), ["long:0.2"]);

  const implied = effects(
    lines(
      "fn main():",
      "    algo.grid.long(90, 110, 4, 0, 50)",
      "    algo.grid.short(90, 110, 4, 1)"
    ),
    { sizing: MARGIN_SIZING }
  );
  assert.deepEqual(amounts(implied), ["50", "20"]);
  assert.deepEqual(implied.gridUpdates, []);
  assert.deepEqual(margins(implied), ["long:5"]);
});

test("margins of one action are visible to a later action", () => {
  // Live `action_margins_are_visible_to_a_later_action_with_the_same_context`.
  const source = lines(
    "fn main():",
    "    return None",
    "",
    '@on_action("margin")',
    "fn on_margin(values):",
    '    position.set_margin("long", 0.7)',
    "",
    '@on_action("grid")',
    "fn on_grid(values):",
    "    algo.grid.long(90, 110, 4, 0)"
  );
  const variables: ProgramVariables = new Map();
  const first = effects(source, {
    entry: "on_margin",
    args: [NULL_VALUE],
    scope: "action",
    sizing: MARGIN_SIZING,
    variables,
  });
  const second = effects(source, {
    entry: "on_grid",
    args: [NULL_VALUE],
    scope: "action",
    sizing: first.sizing,
    variables,
  });
  assert.deepEqual(amounts(second), ["7"]);
});

test("the bot margin and leverage size a grid without margins set", () => {
  // Live `shared_bot_config_calculates_amounts_and_exposes_the_same_fields`.
  const result = effects("fn main():\n    algo.grid.long(90, 110, 4, 0)", {
    sizing: sizingOf(
      config({
        margin: decimal("20"),
        leverage: 5,
        realizedPnl: decimal("10"),
      })
    ),
  });
  assert.deepEqual(amounts(result), ["100"]);
});

test("grid actions and set_margin fail outside main, signal and action handlers", () => {
  // Live `event_handler_rejects_set_margin`.
  const source = lines(
    "fn main():",
    "    return None",
    "",
    "@on_position_update()",
    "fn on_update():",
    '    position.set_margin("long", 1)',
    "",
    "@on_indicator(60)",
    "fn on_bar():",
    "    algo.grid.long(90, 110, 4, 0)",
    "",
    "@on_order_update()",
    "fn on_order(order):",
    '    algo.grid.set_count("long", 5)'
  );
  assert.equal(
    runError(source, {
      entry: "on_update",
      scope: "event",
      sizing: MARGIN_SIZING,
    }),
    "algo.grid and position.set_margin actions cannot run from an event handler"
  );
  assert.equal(
    runError(source, {
      entry: "on_bar",
      scope: "indicator",
      sizing: MARGIN_SIZING,
    }),
    "algo.grid and position.set_margin actions cannot run from an indicator handler"
  );
  assert.equal(
    runError(source, {
      entry: "on_order",
      args: [NULL_VALUE],
      scope: "event",
      sizing: MARGIN_SIZING,
    }),
    "algo.grid and position.set_margin actions cannot run from an event handler"
  );
  assert.equal(
    runError(source, {
      entry: "on_bar",
      scope: "action",
      sizing: MARGIN_SIZING,
    }),
    "ok"
  );
  assert.equal(
    runError(source, {
      entry: "on_bar",
      scope: "signal",
      sizing: MARGIN_SIZING,
    }),
    "ok"
  );
  assert.equal(
    runError(source, {
      entry: "on_update",
      scope: "signal",
      sizing: MARGIN_SIZING,
    }),
    "ok"
  );
});

test("indicator and event handlers keep trading actions, alerts and sizing", () => {
  const result = effects(
    lines(
      "fn main():",
      "    return None",
      "",
      "@on_indicator(60)",
      "fn on_bar():",
      '    position.open("long", 1)',
      '    alert.info("bar")'
    ),
    { entry: "on_bar", scope: "indicator", sizing: MARGIN_SIZING }
  );
  assert.deepEqual(
    result.actions.map((action) => action.type),
    ["position.open"]
  );
  assert.deepEqual(result.alerts, [{ severity: "info", message: "bar" }]);
  assert.equal(result.sizing, MARGIN_SIZING);
  assert.deepEqual(result.grid, []);
});

test("a grid amount needs a positive bot leverage", () => {
  assert.equal(
    runError("fn main():\n    algo.grid.long(90, 110, 4, 0, 100)"),
    "algo.grid.long amount requires a positive bot leverage"
  );
});

test("set_margin and grid amounts are rejected without positive values", () => {
  // Live `set_margin_rejects_both_direction_and_non_positive_margin` and
  // `invalid_grid_amount_and_set_amount_are_not_accepted`.
  assert.match(
    runError('fn main():\n    position.set_margin("both", 1)'),
    /direction must be `long` or `short`/
  );
  assert.match(
    runError('fn main():\n    position.set_margin("long", 0)'),
    /margin must be a positive/
  );
  assert.match(
    runError("fn main():\n    algo.grid.long(90, 110, 4, 0, 0)"),
    /amount must be a positive USD\/USDT amount/
  );
  assert.match(
    runError("fn main():\n    algo.grid.long(90, 110, 4, 0, 100, 1)"),
    /optional USD\/USDT amount/
  );
});
