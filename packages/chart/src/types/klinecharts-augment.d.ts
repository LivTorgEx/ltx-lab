import "klinecharts";

/**
 * Real prices of a bar drawn with transformed prices (Heikin Ashi). Importing
 * this type brings the `KLineData` fields below into the importing program.
 */
export type KLineRawPrices = {
  rawOpen: number;
  rawHigh: number;
  rawLow: number;
  rawClose: number;
};

declare module "klinecharts" {
  interface KLineData {
    buy?: number;
    sell?: number;
    /** Real open; set only on Heikin Ashi bars, whose `open` is the drawn one. */
    rawOpen?: number;
    /** Real high; set only on Heikin Ashi bars. */
    rawHigh?: number;
    /** Real low; set only on Heikin Ashi bars. */
    rawLow?: number;
    /** Real close; set only on Heikin Ashi bars. Realtime merges and QuickAdd use it. */
    rawClose?: number;
    /** A forecast candle; set only while a Simulation forecast is in the chart data. */
    forecast?: true;
  }
}
