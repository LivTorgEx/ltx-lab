// Shared rules of the price-based chart types: the box size of Renko and Point &
// figure and the reversal amount of Kagi, the price path inside a source bar, and how a
// source bar's volume is shared by the elements it forms.

import type { KLineData } from "klinecharts";
import { AverageTrueRange, type PriceBar } from "@ltx-lab/ta";

import type { RealtimeKLineData } from "../helpers/realtimeCandle";
import type { ChartBoxSize } from "../types/client/chart";

/** ATR length of a Traditional size that was never typed (TradingView's documented ATR default). */
export const DEFAULT_BOX_ATR_LENGTH = 14;

/** Decimals of a tick size (0.01 → 2), so prices built from ticks print without float noise. */
export function tickDecimals(tickSize: number): number {
  for (let decimals = 0; decimals < 12; decimals += 1) {
    const scaled = tickSize * 10 ** decimals;
    if (Math.abs(scaled - Math.round(scaled)) < 1e-9) {
      return decimals;
    }
  }
  return 12;
}

/**
 * `value` rounded to the nearest multiple of the tick size, at least one tick; unchanged when
 * the symbol has no tick size.
 */
export function roundToTick(value: number, tickSize: number | null): number {
  if (tickSize === null || !(tickSize > 0)) {
    return value;
  }
  const ticks = Math.max(1, Math.round(value / tickSize));
  return Number((ticks * tickSize).toFixed(tickDecimals(tickSize)));
}

/** The last ATR(`length`) value of `bars`; `null` without bars or with a length below 1. */
export function atrValue(
  bars: readonly PriceBar[],
  length: number
): number | null {
  if (bars.length === 0 || !(length >= 1)) {
    return null;
  }
  const atr = new AverageTrueRange(length);
  let value = 0;
  for (const bar of bars) {
    value = atr.next(bar);
  }
  return value;
}

/**
 * The box size (or Kagi reversal amount) in price units: ATR(length) of the bars, its last
 * value applied to the whole series (unverified); Traditional the typed size (ATR(14) until one is
 * typed); Percentage that percent of the last close. Rounded to the tick size when the symbol
 * has one; `null` when it cannot be computed (no bars, or not above 0).
 */
export function boxSizeValue(
  setting: ChartBoxSize,
  bars: readonly KLineData[],
  tickSize: number | null
): number | null {
  let value: number | null;
  switch (setting.kind) {
    case "atr":
      value = atrValue(bars, setting.length);
      break;
    case "traditional":
      value = setting.size ?? atrValue(bars, DEFAULT_BOX_ATR_LENGTH);
      break;
    case "percentage": {
      const last = bars[bars.length - 1];
      value = last === undefined ? null : (last.close * setting.percent) / 100;
      break;
    }
  }
  if (value === null || !Number.isFinite(value) || !(value > 0)) {
    return null;
  }
  return roundToTick(value, tickSize);
}

/**
 * The size the Settings → Symbol field shows when the user switches to Traditional: the
 * current ATR(14) box size (our prefill; TradingView's traditional default is not public).
 */
export function traditionalBoxSizePrefill(
  bars: readonly KLineData[],
  tickSize: number | null
): number | null {
  return boxSizeValue(
    { kind: "atr", length: DEFAULT_BOX_ATR_LENGTH },
    bars,
    tickSize
  );
}

/**
 * The prices a source bar passed, in order (unverified): open → low → high → close for an up
 * bar (close at or above open), open → high → low → close otherwise.
 */
export function ohlcPath(
  bar: Pick<KLineData, "open" | "high" | "low" | "close">
): number[] {
  return bar.close >= bar.open
    ? [bar.open, bar.low, bar.high, bar.close]
    : [bar.open, bar.high, bar.low, bar.close];
}

/** The volume of a source bar the builders spread over elements. */
export type DerivedVolume = { volume: number; buy: number; sell: number };

/** The volume, buy and sell of a source bar (missing ones are 0). */
export function barVolume(bar: RealtimeKLineData): DerivedVolume {
  return { volume: bar.volume ?? 0, buy: bar.buy ?? 0, sell: bar.sell ?? 0 };
}

/** `volume` scaled by `share`. */
export function scaleVolume(
  volume: DerivedVolume,
  share: number
): DerivedVolume {
  return {
    volume: volume.volume * share,
    buy: volume.buy * share,
    sell: volume.sell * share,
  };
}

/** Adds `volume` to an element being built (or to a running total). */
export function addVolume(target: DerivedVolume, volume: DerivedVolume): void {
  target.volume += volume.volume;
  target.buy += volume.buy;
  target.sell += volume.sell;
}
