export type OrderBookLevel = {
  price: number;
  quantity: number;
};

/** One mapped order book frame item: the changed levels of each side. */
export type PublicOrderBookUpdate = {
  symbol_key: string;
  bids: OrderBookLevel[];
  asks: OrderBookLevel[];
};

/** The merged order book: bids by price descending, asks by price ascending. */
export type PublicOrderBook = {
  symbol_key: string;
  bids: OrderBookLevel[];
  asks: OrderBookLevel[];
};

export type OrderBookMode =
  "connecting" | "direct" | "reconnecting" | "unavailable" | "disconnected";

export type OrderBookStatus = {
  mode: OrderBookMode;
  reason?: string;
};
