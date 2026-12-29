import test from "node:test";
import assert from "node:assert/strict";

import { Decimal } from "../value/decimal";
import { toJson } from "../value/json";
import { stringValue } from "../value/value";
import { NO_POSITION_MARGINS } from "./host";
import {
  EMPTY_POSITION_SIZING,
  adjustedMaxAmount,
  applySizingMargins,
  autoMaxAmount,
  botMaxAmount,
  decimalArgument,
  ensureOrderSize,
  floorToStep,
  gridAmount,
  leverageDecimal,
  maxAmountFromMargin,
  positionMarginsValue,
  positionOpenQuantity,
  positionSizingFromConfig,
  protectionPrice,
  roundMargin,
  roundToStep,
} from "./sizing";
import type { ValueResult } from "../value/result";
import type { BotConfig } from "./host";
import type { OpenQuantityRequest, PositionSizing } from "./sizing";

function decimal(text: string): Decimal {
  const parsed = Decimal.parse(text);
  if (!parsed.ok) {
    throw new Error(parsed.message);
  }
  return parsed.value;
}

function text(value: Decimal | null): string | null {
  return value === null ? null : value.toString();
}

/**
 * The normalized decimal text of a successful result, or its error message.
 * Scales are compared through `text` where they matter.
 */
function outcome(result: ValueResult<Decimal>): string {
  return result.ok
    ? result.value.normalize().toString()
    : `error: ${result.message}`;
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

function sizing(result: ValueResult<PositionSizing>): PositionSizing {
  if (!result.ok) {
    throw new Error(result.message);
  }
  return result.value;
}

test("floor to step rounds down to a step multiple", () => {
  assert.equal(text(floorToStep(decimal("1.239"), decimal("0.01"))), "1.23");
  assert.equal(
    text(floorToStep(decimal("0.7777"), decimal("0.0010000"))),
    "0.7770000"
  );
  assert.equal(text(floorToStep(decimal("-1.231"), decimal("0.01"))), "-1.24");
  assert.equal(text(floorToStep(decimal("5"), Decimal.ZERO)), "0");
  assert.equal(text(floorToStep(decimal("5"), decimal("-1"))), "0");
});

test("round to step uses banker's rounding", () => {
  assert.equal(text(roundToStep(decimal("1.26"), decimal("0.1"))), "1.3");
  assert.equal(text(roundToStep(decimal("1.24"), decimal("0.1"))), "1.2");
  assert.equal(text(roundToStep(decimal("1.25"), decimal("0.1"))), "1.2");
  assert.equal(text(roundToStep(decimal("1.35"), decimal("0.1"))), "1.4");
  assert.equal(text(roundToStep(decimal("12.5"), decimal("5"))), "10");
  assert.equal(roundToStep(decimal("1.25"), Decimal.ZERO), null);
});

test("margins round to 16 places and drop trailing zeros", () => {
  assert.equal(roundMargin(decimal("0.30000000000000004")).toString(), "0.3");
  assert.equal(roundMargin(decimal("0.4000000000000000")).toString(), "0.4");
  assert.equal(roundMargin(decimal("0.00000000000000005")).toString(), "0");
  assert.equal(
    roundMargin(decimal("0.00000000000000015")).toString(),
    "0.0000000000000002"
  );
});

test("program numbers become decimals through their shortest text", () => {
  // Intentional difference from live: live keeps every binary digit of the
  // f64 (0.2999999999999999888977697537), so 0.3 at step 0.1 floors to 0.2.
  assert.equal(text(decimalArgument({ type: "number", value: 0.3 })), "0.3");
  const quantity = decimalArgument({ type: "number", value: 0.3 });
  assert.notEqual(quantity, null);
  if (quantity !== null) {
    assert.equal(text(floorToStep(quantity, decimal("0.1"))), "0.3");
  }
  assert.equal(
    text(
      decimalArgument({ type: "bigint", value: BigInt("9007199254740993") })
    ),
    "9007199254740993"
  );
  assert.equal(
    text(decimalArgument({ type: "decimal", value: decimal("1.50") })),
    "1.50"
  );
  assert.equal(decimalArgument(stringValue("1")), null);
  assert.equal(decimalArgument({ type: "number", value: 1e300 }), null);
});

test("leverage must be a positive whole number", () => {
  assert.equal(outcome(leverageDecimal(10)), "10");
  assert.equal(
    outcome(leverageDecimal(0)),
    "error: bot leverage must be positive"
  );
  assert.equal(
    outcome(leverageDecimal(-2)),
    "error: bot leverage must be positive"
  );
  assert.equal(
    outcome(leverageDecimal(Number.NaN)),
    "error: bot leverage must be positive"
  );
  assert.equal(
    outcome(leverageDecimal(2.5)),
    "error: bot leverage must be a whole number"
  );
});

test("max amount is margin times leverage, compounded by closed results", () => {
  assert.equal(outcome(maxAmountFromMargin(decimal("20"), 5)), "100");
  assert.equal(
    outcome(maxAmountFromMargin(Decimal.ZERO, 5)),
    "error: bot margin must be positive"
  );
  assert.equal(
    outcome(maxAmountFromMargin(decimal("20"), 0)),
    "error: bot leverage must be positive"
  );
  assert.equal(
    outcome(adjustedMaxAmount(decimal("100"), decimal("10"), 5)),
    "150"
  );
  assert.equal(
    outcome(adjustedMaxAmount(decimal("100"), decimal("-30"), 5)),
    "0"
  );

  // Live `shared_bot_config_calculates_amounts_and_exposes_the_same_fields`.
  const shared = config({
    margin: decimal("20"),
    leverage: 5,
    realizedPnl: decimal("10"),
  });
  assert.equal(outcome(botMaxAmount(shared)), "100");
  assert.equal(outcome(autoMaxAmount(shared)), "150");
  assert.equal(
    outcome(autoMaxAmount(config({ realizedPnl: decimal("-50") }))),
    "0"
  );
});

function openQuantity(overrides: Partial<OpenQuantityRequest>): string {
  return outcome(
    positionOpenQuantity({
      quantity: null,
      amount: null,
      referencePrice: decimal("100"),
      maximumAmount: decimal("1000"),
      quantityStep: decimal("0.01"),
      ...overrides,
    })
  );
}

test("open quantity is floored to the step and capped by the max amount", () => {
  assert.equal(openQuantity({ quantity: decimal("2.5") }), "2.5");
  assert.equal(openQuantity({ quantity: decimal("1.239") }), "1.23");
  assert.equal(
    openQuantity({ quantity: decimal("10"), maximumAmount: decimal("500") }),
    "5"
  );
  assert.equal(openQuantity({ amount: decimal("250") }), "2.5");
  assert.equal(
    openQuantity({ amount: decimal("5000"), maximumAmount: decimal("700") }),
    "7"
  );
  assert.equal(
    openQuantity({ quantity: decimal("1"), maximumAmount: decimal("-5") }),
    "0"
  );
  assert.equal(
    openQuantity({ quantity: decimal("0.3"), quantityStep: decimal("0.1") }),
    "0.3"
  );
});

test("open quantity without a positive quantity or amount is zero", () => {
  assert.equal(openQuantity({}), "0");
  assert.equal(
    openQuantity({ quantity: Decimal.ZERO, amount: decimal("-1") }),
    "0"
  );
  assert.equal(
    openQuantity({ quantity: Decimal.ZERO, referencePrice: Decimal.ZERO }),
    "0"
  );
});

test("open quantity needs a positive price and step", () => {
  assert.equal(
    openQuantity({ quantity: decimal("1"), referencePrice: Decimal.ZERO }),
    "error: position reference price must be positive"
  );
  assert.equal(
    openQuantity({ quantity: decimal("1"), quantityStep: Decimal.ZERO }),
    "error: symbol quantity step must be positive"
  );
  assert.equal(
    openQuantity({
      quantity: decimal("1"),
      referencePrice: decimal("0.0000000000000000000000000001"),
      maximumAmount: decimal("1000"),
    }),
    "error: numeric result overflowed"
  );
});

test("order size check reports the live texts", () => {
  assert.equal(ensureOrderSize(decimal("1"), decimal("1"), decimal("2")), null);
  assert.equal(
    ensureOrderSize(Decimal.ZERO, null, null),
    "bot-program order quantity rounded to zero"
  );
  assert.equal(
    ensureOrderSize(decimal("0.5"), decimal("1"), null),
    "bot-program order quantity is below the symbol minimum"
  );
  assert.equal(
    ensureOrderSize(decimal("2.1"), null, decimal("2")),
    "bot-program order quantity exceeds the symbol maximum"
  );
});

test("percentage protection moves the entry price by side and kind", () => {
  const entry = decimal("100");
  const five = decimal("5");
  assert.equal(outcome(protectionPrice("long", entry, five, true)), "105");
  assert.equal(outcome(protectionPrice("long", entry, five, false)), "95");
  assert.equal(outcome(protectionPrice("short", entry, five, true)), "95");
  assert.equal(outcome(protectionPrice("short", entry, five, false)), "105");
  assert.equal(
    outcome(protectionPrice("long", Decimal.ZERO, five, true)),
    "error: position entry price must be positive to resolve percentage protection"
  );
  assert.equal(
    outcome(protectionPrice("long", entry, decimal("100"), false)),
    "error: percentage protection resolves to a non-positive price"
  );
});

test("position sizing uses the set margin or the bot margin", () => {
  // Live `position_sizing_uses_the_set_margin_or_the_bot_margin`.
  const value = sizing(
    positionSizingFromConfig(
      config({ positionMargins: { long: decimal("0.5"), short: null } })
    )
  );
  assert.equal(text(value.leverage), "10");
  assert.equal(text(value.margins.long), "0.5");
  assert.equal(text(value.margins.short), "2");

  // `bot.margin` is numeric(32, 16): a stored 0.4 has 16 places.
  const stored = sizing(
    positionSizingFromConfig(config({ margin: decimal("0.4000000000000000") }))
  );
  assert.equal(text(stored.margins.long), "0.4");
  assert.equal(text(gridAmount(stored, "short")), "4");

  assert.deepEqual(
    positionSizingFromConfig(config({ margin: Decimal.ZERO, leverage: 0 })),
    { ok: false, message: "bot margin must be positive" }
  );
  assert.deepEqual(positionSizingFromConfig(config({ leverage: 0 })), {
    ok: false,
    message: "bot leverage must be positive",
  });
});

test("grid amount is the side margin times leverage", () => {
  const value = sizing(
    positionSizingFromConfig(
      config({ positionMargins: { long: decimal("0.5"), short: null } })
    )
  );
  assert.equal(text(gridAmount(value, "long")), "5");
  assert.equal(text(gridAmount(value, "short")), "20");
  assert.equal(gridAmount(EMPTY_POSITION_SIZING, "long"), null);
  assert.equal(
    gridAmount(
      { leverage: null, margins: { long: decimal("1"), short: null } },
      "long"
    ),
    null
  );

  const updated = applySizingMargins(value, [
    { side: "short", margin: decimal("0.1") },
    { side: "short", margin: decimal("0.4") },
  ]);
  assert.equal(text(gridAmount(updated, "short")), "4");
  assert.equal(text(gridAmount(updated, "long")), "5");
  assert.equal(applySizingMargins(value, []), value);
});

test("position margins value exposes numbers or null", () => {
  const value = sizing(
    positionSizingFromConfig(
      config({ positionMargins: { long: decimal("0.5"), short: null } })
    )
  );
  assert.deepEqual(toJson(positionMarginsValue(value)), {
    long: 0.5,
    short: 2,
  });
  assert.deepEqual(toJson(positionMarginsValue(EMPTY_POSITION_SIZING)), {
    long: null,
    short: null,
  });
});
