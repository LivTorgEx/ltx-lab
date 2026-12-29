/**
 * The host context of a bot program evaluation (Rust `build_bot_config`,
 * `build_bot_program_context` and the live `quantflow_handler_context`).
 *
 * ```text
 * $.bot.symbol_key
 * $.bot.config.direction         "long" | "short" | "both"
 * $.bot.config.margin            number
 * $.bot.config.leverage          number
 * $.bot.config.max_amount        margin × leverage
 * $.bot.config.auto_max_amount   max(0, max_amount + realized PnL × leverage)
 * $.bot.config.position_margins  {long, short}: number (set margin, else the bot margin)
 * $.market_decision              null in candle runs
 * $.current_price                number, or null before the first price
 * ```
 *
 * A handler receives its event data as its parameter, never through `$`.
 *
 * Every amount is a program number (live converts the decimals with
 * `ApiNumber::from_decimal`); the sizing math itself stays decimal.
 */
import { ok } from "../value/result";
import {
  NULL_VALUE,
  finiteNumber,
  numberFromDecimal,
  objectValue,
  stringValue,
} from "../value/value";
import {
  autoMaxAmount,
  botMaxAmount,
  positionMarginsValue,
  positionSizingFromConfig,
} from "./sizing";
import type { SymbolMetadataResolver } from "../functions/symbol";
import type { ValueResult } from "../value/result";
import type { Value } from "../value/value";
import type { BotConfig, BotSymbol } from "./host";
import type { PositionSizing } from "./sizing";

/** `$.bot.config` of a bot configuration (Rust `build_bot_config`). */
export function botConfigValue(config: BotConfig): ValueResult<Value> {
  const maxAmount = botMaxAmount(config);
  if (!maxAmount.ok) {
    return maxAmount;
  }
  const autoAmount = autoMaxAmount(config);
  if (!autoAmount.ok) {
    return autoAmount;
  }
  const sizing = positionSizingFromConfig(config);
  if (!sizing.ok) {
    return sizing;
  }
  return ok(
    objectValue([
      ["direction", stringValue(config.direction)],
      ["margin", numberFromDecimal(config.margin.normalize())],
      ["leverage", finiteNumber(config.leverage) ?? NULL_VALUE],
      ["max_amount", numberFromDecimal(maxAmount.value)],
      ["auto_max_amount", numberFromDecimal(autoAmount.value)],
      ["position_margins", positionMarginsValue(sizing.value)],
    ])
  );
}

export type BotContextInput = {
  readonly symbolKey: string;
  readonly config: BotConfig;
  /** `$.current_price`; null (or a non-finite number) gives None. */
  readonly currentPrice: number | null;
  /**
   * `$.market_decision`; candle runs have none (null). An object gets its
   * `price` replaced by the current price, as live.
   */
  readonly marketDecision: Value;
};

/** The evaluation context and the position sizing of the same configuration. */
export type BotContext = {
  readonly context: Value;
  readonly sizing: PositionSizing;
};

/** Builds `$` for one evaluation (Rust `build_bot_program_context`). */
export function buildBotContext(
  input: BotContextInput
): ValueResult<BotContext> {
  const sizing = positionSizingFromConfig(input.config);
  if (!sizing.ok) {
    return sizing;
  }
  const config = botConfigValue(input.config);
  if (!config.ok) {
    return config;
  }
  const currentPrice =
    input.currentPrice === null
      ? NULL_VALUE
      : (finiteNumber(input.currentPrice) ?? NULL_VALUE);
  const marketDecision = withPrice(input.marketDecision, currentPrice);
  const context = objectValue([
    [
      "bot",
      objectValue([
        ["symbol_key", stringValue(input.symbolKey)],
        ["config", config.value],
      ]),
    ],
    ["market_decision", marketDecision],
    ["current_price", currentPrice],
  ]);
  return ok({ context, sizing: sizing.value });
}

function withPrice(marketDecision: Value, price: Value): Value {
  if (marketDecision.type !== "object") {
    return marketDecision;
  }
  const entries = new Map(marketDecision.entries);
  entries.set("price", price);
  return { type: "object", entries };
}

/**
 * Symbol metadata of the run's own symbol for `symbol.round_price`,
 * `symbol.round_qty`, `symbol.min_order_qty` and `symbol.contract_to_quantity`
 * (they work in browser runs). Other keys have no metadata, and
 * cross-exchange lookups (`symbols.get_from_base`, `symbol.get_target`)
 * return None because a run knows only one symbol. The contract size is not
 * part of the run request, so `symbol.contract_to_quantity` fails with the
 * "has no positive contract size" error.
 */
export function hostSymbolResolver(symbol: BotSymbol): SymbolMetadataResolver {
  return {
    symbol: (symbolKey) =>
      ok(
        symbolKey === symbol.symbolKey
          ? {
              symbolKey: symbol.symbolKey,
              priceTickSize: symbol.priceTickSize,
              qtyStepSize: symbol.qtyStepSize,
              contractSize: null,
              minOrderQty: symbol.minOrderQty,
            }
          : null
      ),
    getFromBase: () => ok(null),
    getTarget: () => ok(null),
  };
}
