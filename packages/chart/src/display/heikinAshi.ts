import type { DataLoadType, KLineData } from "klinecharts";
import type { KLineRawPrices } from "../types/klinecharts-augment";

// Heikin Ashi is a data transform: the chart draws, and computes indicators
// on, the Heikin Ashi prices. Each bar carries its real prices in the raw
// fields, so realtime merges, QuickAdd and trading overlays stay on real
// prices.
//   close = (open + high + low + close) / 4
//   open  = (previous open + previous close) / 2 of the Heikin Ashi bars,
//           seeded with (open + close) / 2 of the first real bar
//   high  = max(high, open, close), low = min(low, open, close)

/** The real prices of `bar`: its raw fields on a Heikin Ashi bar, else its own prices. */
function rawPrices(bar: KLineData): KLineRawPrices {
  return {
    rawOpen: bar.rawOpen ?? bar.open,
    rawHigh: bar.rawHigh ?? bar.high,
    rawLow: bar.rawLow ?? bar.low,
    rawClose: bar.rawClose ?? bar.close,
  };
}

/** What a Heikin Ashi bar passes on to the next one: its open and close. */
export type HeikinAshiLink = Pick<KLineData, "open" | "close">;

/** A Heikin Ashi close from the real prices. */
function heikinAshiClose(
  open: number,
  high: number,
  low: number,
  close: number
): number {
  return (open + high + low + close) / 4;
}

/** A Heikin Ashi open: the middle of the bar before (the seed: of the first real bar). */
function heikinAshiOpen(open: number, close: number): number {
  return (open + close) / 2;
}

function heikinAshiBar(
  bar: KLineData,
  previous: HeikinAshiLink | undefined
): KLineData {
  const raw = rawPrices(bar);
  const close = heikinAshiClose(
    raw.rawOpen,
    raw.rawHigh,
    raw.rawLow,
    raw.rawClose
  );
  const open =
    previous === undefined
      ? heikinAshiOpen(raw.rawOpen, raw.rawClose)
      : heikinAshiOpen(previous.open, previous.close);

  return {
    ...bar,
    open,
    high: Math.max(raw.rawHigh, open, close),
    low: Math.min(raw.rawLow, open, close),
    close,
    ...raw,
  };
}

/** The bar `offset` places before the end of `dataList` (0 = the last bar). */
function barFromEnd(
  dataList: readonly KLineData[],
  offset: number
): KLineData | undefined {
  const index = dataList.length - 1 - offset;
  return index >= 0 ? dataList[index] : undefined;
}

/**
 * Heikin Ashi bars of `bars` (oldest first). The chain continues from
 * `previous`, the Heikin Ashi bar just before the first one; without it the
 * first bar is the seed. Heikin Ashi input bars are recomputed from their raw
 * prices. Other fields (timestamp, volume, buy, sell) are kept.
 */
export function toHeikinAshi(
  bars: readonly KLineData[],
  previous?: HeikinAshiLink
): KLineData[] {
  const result: KLineData[] = [];
  let before = previous;
  for (const bar of bars) {
    const next = heikinAshiBar(bar, before);
    result.push(next);
    before = next;
  }
  return result;
}

/**
 * The open and close the last of `bars` passes on when their chain continues from `previous`:
 * those of the last bar of `toHeikinAshi(bars, previous)`, without building the bars. `previous`
 * for no bars.
 */
export function heikinAshiChainEnd(
  bars: readonly KLineData[],
  previous: HeikinAshiLink | undefined
): HeikinAshiLink | undefined {
  if (bars.length === 0) {
    return previous;
  }
  // Two numbers per bar, no bar objects: the same steps as `heikinAshiBar`.
  let seeded = previous !== undefined;
  let open = previous?.open ?? 0;
  let close = previous?.close ?? 0;
  for (const bar of bars) {
    const rawOpen = bar.rawOpen ?? bar.open;
    const rawClose = bar.rawClose ?? bar.close;
    open = seeded
      ? heikinAshiOpen(open, close)
      : heikinAshiOpen(rawOpen, rawClose);
    close = heikinAshiClose(
      rawOpen,
      bar.rawHigh ?? bar.high,
      bar.rawLow ?? bar.low,
      rawClose
    );
    seeded = true;
  }
  return { open, close };
}

/**
 * The Heikin Ashi prices of `bars` (oldest first) when their chain continues from `previous`:
 * per bar its time, the open, high, low and close of `toHeikinAshi(bars, previous)` and its
 * volume. The bars' other fields are left out, so a long list is cheap to build.
 */
export function heikinAshiPrices(
  bars: readonly KLineData[],
  previous: HeikinAshiLink | undefined
): KLineData[] {
  const result: KLineData[] = [];
  let link = previous;
  for (const bar of bars) {
    const rawOpen = bar.rawOpen ?? bar.open;
    const rawHigh = bar.rawHigh ?? bar.high;
    const rawLow = bar.rawLow ?? bar.low;
    const rawClose = bar.rawClose ?? bar.close;
    const close = heikinAshiClose(rawOpen, rawHigh, rawLow, rawClose);
    const open =
      link === undefined
        ? heikinAshiOpen(rawOpen, rawClose)
        : heikinAshiOpen(link.open, link.close);
    const next: KLineData = {
      timestamp: bar.timestamp,
      open,
      high: Math.max(rawHigh, open, close),
      low: Math.min(rawLow, open, close),
      close,
      volume: bar.volume,
    };
    result.push(next);
    link = next;
  }
  return result;
}

/**
 * Heikin Ashi bars of a loaded page. `dataList` is the chart data before the
 * page is added.
 * - `init` replaces the data: the page starts its own chain.
 * - `forward` pages hold older bars and are prepended. They start their own
 *   chain, because the bars already drawn after them are not rewritten. The
 *   difference to a chain over the whole history halves with every bar.
 * - `backward` pages hold newer bars and continue from the last bar.
 */
export function heikinAshiPage(
  type: DataLoadType,
  bars: readonly KLineData[],
  dataList: readonly KLineData[]
): KLineData[] {
  switch (type) {
    case "init":
    case "forward":
      return toHeikinAshi(bars);
    case "backward":
    case "update":
      return toHeikinAshi(bars, barFromEnd(dataList, 0));
  }
}

/**
 * The Heikin Ashi bar for a realtime bar. A bar with the timestamp of the last
 * chart bar replaces it, so it continues from the bar before; a newer bar
 * continues from the last bar.
 */
export function heikinAshiUpdate(
  dataList: readonly KLineData[],
  bar: KLineData
): KLineData {
  const last = barFromEnd(dataList, 0);
  const previous =
    last !== undefined && last.timestamp === bar.timestamp
      ? barFromEnd(dataList, 1)
      : last;
  return heikinAshiBar(bar, previous);
}

/** `bar` with its real prices and without the raw fields. */
export function rawBar(bar: KLineData): KLineData {
  const { rawOpen, rawHigh, rawLow, rawClose, ...rest } = bar;
  return {
    ...rest,
    open: rawOpen ?? bar.open,
    high: rawHigh ?? bar.high,
    low: rawLow ?? bar.low,
    close: rawClose ?? bar.close,
  };
}
