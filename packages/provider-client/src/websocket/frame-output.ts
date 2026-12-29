import { applyMapping, type MappingContext } from "../mapping";
import { jsonObject } from "../mapping/json-object";
import type { MappingDocument } from "../types/catalog";
import type { JsonValue } from "../types/json";
import type {
  OrderBookLevel,
  PublicOrderBookUpdate,
} from "../types/order-book";
import type { PublicTrade } from "../types/trade";

/** What a direct feature connection emits for each mapped frame. */
export type DirectFeatureOutput =
  | { kind: "trade"; onTrade: (trade: PublicTrade) => void }
  | {
      kind: "order_book";
      onOrderBook: (update: PublicOrderBookUpdate) => void;
    };

export function emitFrameOutput(
  output: DirectFeatureOutput,
  mapping: MappingDocument,
  frame: JsonValue,
  context: MappingContext
): void {
  switch (output.kind) {
    case "trade": {
      const mapped = applyMapping<PublicTrade | PublicTrade[]>(
        mapping,
        frame,
        context
      );
      for (const trade of flattenTrades(mapped)) output.onTrade(trade);
      return;
    }
    case "order_book": {
      const mapped = applyMapping(mapping, frame, context);
      for (const update of orderBookUpdates(mapped)) output.onOrderBook(update);
      return;
    }
  }
}

function flattenTrades(value: PublicTrade | PublicTrade[]): PublicTrade[] {
  return Array.isArray(value) ? value.flatMap(flattenTrades) : [value];
}

function orderBookUpdates(value: JsonValue): PublicOrderBookUpdate[] {
  return (Array.isArray(value) ? value : [value]).map(orderBookUpdate);
}

function orderBookUpdate(value: JsonValue): PublicOrderBookUpdate {
  const item = jsonObject(value);
  const symbolKey = item?.["symbol_key"];
  if (item === null || typeof symbolKey !== "string") {
    throw new Error("Catalog order book output must contain a symbol key");
  }
  return {
    symbol_key: symbolKey,
    bids: orderBookLevels(item["bids"]),
    asks: orderBookLevels(item["asks"]),
  };
}

function orderBookLevels(value: JsonValue | undefined): OrderBookLevel[] {
  if (value === undefined) return [];
  if (!Array.isArray(value))
    throw new Error("Catalog order book side must be an array");
  return value.map((level) => {
    const entry = jsonObject(level);
    const price = entry?.["price"];
    const quantity = entry?.["quantity"];
    if (typeof price !== "number" || typeof quantity !== "number") {
      throw new Error(
        "Catalog order book level must contain a numeric price and quantity"
      );
    }
    return { price, quantity };
  });
}
