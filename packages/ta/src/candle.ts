/**
 * One closed price bar.
 *
 * - `timestamp` is the bar open time in milliseconds.
 * - `volume` is the traded base quantity of the bar.
 * - `qty_buy` / `qty_sell` split the volume by taker side when known.
 *
 * Declared as a type alias (not an interface) so that a `Candle` is also
 * assignable to klinecharts `KLineData`, which has a string index signature.
 */
export type Candle = {
  timestamp: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  qty_buy?: number;
  qty_sell?: number;
};

/*
 * Indicator classes read only the bar fields they need. Each input type below
 * is a structural subset of `Candle` that klinecharts `KLineData` also
 * satisfies, so the chart can feed its own bars into the same classes.
 */

/** Bar input of indicators that read the close only. */
export type CloseBar = Pick<Candle, "close">;

/** Bar input of indicators that read the high only. */
export type HighBar = Pick<Candle, "high">;

/** Bar input of indicators that read the low only. */
export type LowBar = Pick<Candle, "low">;

/** Bar input of indicators that read high, low and close. */
export type PriceBar = Pick<Candle, "high" | "low" | "close">;

/**
 * Bar input of volume-weighted indicators. `volume` is optional because
 * klinecharts `KLineData.volume` is optional; a missing volume counts as 0.
 */
export type VolumeBar = PriceBar & { volume?: number };

/** Bar input of indicators that anchor results to the bar time. */
export type TimedBar = Pick<Candle, "timestamp" | "high" | "low">;
