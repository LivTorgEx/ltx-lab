import type { Candle } from "../candle";

/**
 * The bar values an indicator "Source" input can read, in the order of the
 * chart's price sources: one OHLC field or an average of them.
 */
export const PRICE_SOURCES = [
  "open",
  "high",
  "low",
  "close",
  "hl2",
  "hlc3",
  "ohlc4",
  "hlcc4",
] as const;

export type PriceSource = (typeof PRICE_SOURCES)[number];

/** Bar input of indicators with a "Source" input. */
export type SourceBar = Pick<Candle, "open" | "high" | "low" | "close">;

/** The value of `source` on `bar` (hl2 = (h + l) / 2, hlcc4 = (h + l + 2c) / 4). */
export function priceSourceValue(bar: SourceBar, source: PriceSource): number {
  switch (source) {
    case "open":
      return bar.open;
    case "high":
      return bar.high;
    case "low":
      return bar.low;
    case "close":
      return bar.close;
    case "hl2":
      return (bar.high + bar.low) / 2;
    case "hlc3":
      return (bar.high + bar.low + bar.close) / 3;
    case "ohlc4":
      return (bar.open + bar.high + bar.low + bar.close) / 4;
    case "hlcc4":
      return (bar.high + bar.low + 2 * bar.close) / 4;
  }
}

/**
 * The source at position `index` of `PRICE_SOURCES` (an indicator input
 * stored as a number); an index outside the list gives `fallback`.
 */
export function priceSourceAt(
  index: number,
  fallback: PriceSource
): PriceSource {
  return PRICE_SOURCES[Math.floor(index)] ?? fallback;
}
