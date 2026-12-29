import type { Candle } from "../candle";

/** A lower-timeframe bar inside a chart bar; a bar without volume counts as 0. */
export type IntrabarInput = Pick<Candle, "open" | "close"> & {
  volume?: number;
};

/** One volume delta (or cumulative volume delta) candle. */
export type VolumeDeltaCandle = {
  open: number;
  high: number;
  low: number;
  close: number;
};

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const DAY = 1440 * MINUTE;

/**
 * The lower timeframe Volume delta and Cumulative volume delta read on a
 * chart with bars `interval` ms apart, in ms (TradingView's automatic
 * choice): 1 second on seconds charts, 1 minute on other intraday charts,
 * 5 minutes on daily charts, 60 minutes above.
 */
export function volumeDeltaLowerTimeframe(interval: number): number {
  if (interval < MINUTE || interval % MINUTE !== 0) {
    return SECOND;
  }
  if (interval < DAY) {
    return MINUTE;
  }
  return interval < 7 * DAY ? 5 * MINUTE : 60 * MINUTE;
}

/**
 * The lower-timeframe bars of each chart bar: bar `i` gets the intrabars
 * that open from its open time up to the next bar's (the last bar up to
 * `interval` after its open). Both lists are oldest first.
 */
export function groupIntrabars<T extends { timestamp: number }>(
  barTimes: readonly number[],
  intrabars: readonly T[],
  interval: number
): T[][] {
  const groups: T[][] = barTimes.map(() => []);
  let bar = 0;
  for (const intrabar of intrabars) {
    while (
      bar < barTimes.length &&
      intrabar.timestamp >=
        (barTimes[bar + 1] ?? (barTimes[bar] ?? 0) + interval)
    ) {
      bar += 1;
    }
    const start = barTimes[bar];
    if (start !== undefined && intrabar.timestamp >= start) {
      groups[bar]?.push(intrabar);
    }
  }
  return groups;
}

/**
 * `requestVolumeDelta` of TradingView's ta library over intrabars: each
 * intrabar's volume is up when it closes above its open, down when below;
 * an unchanged bar is up or down by its close against the previous
 * intrabar's close, else keeps the previous side. Per chart bar the delta
 * (up − down) gives a candle from the open value through the highest and
 * lowest running delta inside the bar (counted from 0) to the bar's delta.
 * The open is 0 on a bar that starts a new period (every bar for Volume
 * delta, each anchor period for Cumulative volume delta), else the previous
 * candle's close.
 */
export class VolumeDelta {
  private isBuy: boolean | undefined;
  private previousClose: number | undefined;
  private last: number | undefined = 0;

  /** Reads one chart bar's intrabars; `undefined` without intrabars. */
  next(
    intrabars: readonly IntrabarInput[],
    newPeriod: boolean
  ): VolumeDeltaCandle | undefined {
    if (intrabars.length === 0) {
      this.last = undefined;
      return undefined;
    }
    let delta = 0;
    let high = 0;
    let low = 0;
    for (const bar of intrabars) {
      const previousClose = this.previousClose;
      let isBuy = this.isBuy ?? bar.close >= bar.open;
      if (bar.close > bar.open) {
        isBuy = true;
      } else if (bar.close < bar.open) {
        isBuy = false;
      } else if (previousClose !== undefined && bar.close > previousClose) {
        isBuy = true;
      } else if (previousClose !== undefined && bar.close < previousClose) {
        isBuy = false;
      }
      this.isBuy = isBuy;
      this.previousClose = bar.close;
      const volume = bar.volume ?? 0;
      delta += isBuy ? volume : -volume;
      high = Math.max(high, delta);
      low = Math.min(low, delta);
    }
    const open = newPeriod || this.last === undefined ? 0 : this.last;
    this.last = open + delta;
    return { open, high: open + high, low: open + low, close: open + delta };
  }
}
