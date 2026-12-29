import type {
  OrderBookLevel,
  PublicOrderBook,
  PublicOrderBookUpdate,
} from "../types/order-book";

/**
 * Order book merged from mapped updates. Each level is keyed by its exact price:
 * quantity 0 removes the price, a known price takes the new quantity and a new price is
 * added. The subscription clears the book before every subscribe, so the first frame
 * after it rebuilds the whole book.
 */
export class OrderBook {
  private readonly bids = new Map<number, number>();
  private readonly asks = new Map<number, number>();

  get isEmpty(): boolean {
    return this.bids.size === 0 && this.asks.size === 0;
  }

  clear(): void {
    this.bids.clear();
    this.asks.clear();
  }

  apply(update: PublicOrderBookUpdate): void {
    mergeLevels(this.bids, update.bids);
    mergeLevels(this.asks, update.asks);
  }

  snapshot(symbolKey: string): PublicOrderBook {
    return {
      symbol_key: symbolKey,
      bids: sortedLevels(this.bids, (left, right) => right.price - left.price),
      asks: sortedLevels(this.asks, (left, right) => left.price - right.price),
    };
  }
}

function mergeLevels(
  side: Map<number, number>,
  levels: OrderBookLevel[]
): void {
  for (const { price, quantity } of levels) {
    if (!Number.isFinite(price) || !Number.isFinite(quantity)) continue;
    if (quantity === 0) side.delete(price);
    else side.set(price, quantity);
  }
}

function sortedLevels(
  side: Map<number, number>,
  compare: (left: OrderBookLevel, right: OrderBookLevel) => number
): OrderBookLevel[] {
  return [...side]
    .map(([price, quantity]) => ({ price, quantity }))
    .sort(compare);
}
