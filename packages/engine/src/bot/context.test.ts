import test from "node:test";
import assert from "node:assert/strict";

import { Decimal } from "../value/decimal";
import { toJson } from "../value/json";
import { resolvePath } from "../value/path";
import { NULL_VALUE, objectValue, stringValue } from "../value/value";
import { botConfigValue, buildBotContext, hostSymbolResolver } from "./context";
import { NO_POSITION_MARGINS } from "./host";
import type { ValueResult } from "../value/result";
import type { Value } from "../value/value";
import type { BotConfig, BotSymbol } from "./host";

function decimal(text: string): Decimal {
  const parsed = Decimal.parse(text);
  if (!parsed.ok) {
    throw new Error(parsed.message);
  }
  return parsed.value;
}

const SYMBOL: BotSymbol = {
  symbolKey: "exchange#base-quote#swap",
  priceTickSize: decimal("0.01"),
  qtyStepSize: decimal("0.001"),
  minOrderQty: decimal("0.01"),
  maxOrderQty: null,
  minNotional: null,
};

function config(overrides: Partial<BotConfig> = {}): BotConfig {
  return {
    direction: "both",
    margin: decimal("20"),
    leverage: 5,
    realizedPnl: decimal("10"),
    positionMargins: NO_POSITION_MARGINS,
    ...overrides,
  };
}

function valueOf(result: ValueResult<Value>): Value {
  if (!result.ok) {
    throw new Error(result.message);
  }
  return result.value;
}

test("bot config amounts compound the realized PnL (strategy_program vector)", () => {
  assert.deepEqual(toJson(valueOf(botConfigValue(config()))), {
    direction: "both",
    margin: 20,
    leverage: 5,
    max_amount: 100,
    auto_max_amount: 150,
    position_margins: { long: 20, short: 20 },
  });
});

test("auto_max_amount never goes below zero and set margins show per side", () => {
  const value = valueOf(
    botConfigValue(
      config({
        direction: "long",
        margin: decimal("2.50"),
        leverage: 10,
        realizedPnl: decimal("-30"),
        positionMargins: { long: decimal("0.5"), short: null },
      })
    )
  );
  assert.deepEqual(toJson(value), {
    direction: "long",
    margin: 2.5,
    leverage: 10,
    max_amount: 25,
    auto_max_amount: 0,
    position_margins: { long: 0.5, short: 2.5 },
  });
});

test("an invalid bot configuration is an error", () => {
  const zeroMargin = botConfigValue(config({ margin: decimal("0") }));
  assert.deepEqual(zeroMargin, {
    ok: false,
    message: "bot margin must be positive",
  });
  const zeroLeverage = buildBotContext({
    symbolKey: SYMBOL.symbolKey,
    config: config({ leverage: 0 }),
    currentPrice: 100,
    marketDecision: NULL_VALUE,
  });
  assert.deepEqual(zeroLeverage, {
    ok: false,
    message: "bot leverage must be positive",
  });
});

test("the context holds bot, market_decision and current_price", () => {
  const plain = buildBotContext({
    symbolKey: SYMBOL.symbolKey,
    config: config(),
    currentPrice: 101.5,
    marketDecision: NULL_VALUE,
  });
  if (!plain.ok) {
    throw new Error(plain.message);
  }
  const root = plain.value.context;
  assert.deepEqual(
    valueOf(resolvePath(root, "$.bot.symbol_key")),
    stringValue(SYMBOL.symbolKey)
  );
  assert.deepEqual(valueOf(resolvePath(root, "current_price")), {
    type: "number",
    value: 101.5,
  });
  assert.deepEqual(valueOf(resolvePath(root, "market_decision")), NULL_VALUE);
  assert.deepEqual(plain.value.sizing.margins, {
    long: decimal("20"),
    short: decimal("20"),
  });

  const noPrice = buildBotContext({
    symbolKey: SYMBOL.symbolKey,
    config: config(),
    currentPrice: null,
    marketDecision: objectValue([["price", stringValue("stale")]]),
  });
  if (!noPrice.ok) {
    throw new Error(noPrice.message);
  }
  assert.deepEqual(toJson(noPrice.value.context), {
    bot: {
      symbol_key: SYMBOL.symbolKey,
      config: toJson(valueOf(botConfigValue(config()))),
    },
    market_decision: { price: null },
    current_price: null,
  });
});

test("a non-finite current price is None", () => {
  const built = buildBotContext({
    symbolKey: SYMBOL.symbolKey,
    config: config(),
    currentPrice: Number.NaN,
    marketDecision: NULL_VALUE,
  });
  if (!built.ok) {
    throw new Error(built.message);
  }
  assert.deepEqual(
    valueOf(resolvePath(built.value.context, "current_price")),
    NULL_VALUE
  );
});

test("the host symbol resolver serves the run symbol only", () => {
  const resolver = hostSymbolResolver(SYMBOL);
  const own = resolver.symbol(SYMBOL.symbolKey);
  assert.ok(own.ok && own.value !== null);
  if (own.ok && own.value !== null) {
    assert.equal(own.value.priceTickSize?.toString(), "0.01");
    assert.equal(own.value.qtyStepSize.toString(), "0.001");
    assert.equal(own.value.minOrderQty?.toString(), "0.01");
    assert.equal(own.value.contractSize, null);
  }
  assert.deepEqual(resolver.symbol("exchange#other-quote#swap"), {
    ok: true,
    value: null,
  });
  assert.deepEqual(resolver.getFromBase(SYMBOL.symbolKey, "venue", "swap"), {
    ok: true,
    value: null,
  });
  assert.deepEqual(resolver.getTarget(SYMBOL.symbolKey, "venue", "swap"), {
    ok: true,
    value: null,
  });
});
