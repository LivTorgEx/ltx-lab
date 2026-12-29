// Line break: closes only (TradingView docs). A new up line when the close is above
// the highest top of the last N lines, a down line when it is below their lowest bottom;
// otherwise nothing (TradingView docs). An up line opens at the top of the line before, a
// down line at its bottom.

import type { KLineData } from "klinecharts";

import { addVolume, barVolume, type DerivedVolume } from "./boxSize";
import type { DerivedDraft } from "./derivedSeries";

export type LineBreakOptions = {
  /** Lines a reversal has to break (TradingView's documented default 3). */
  lines: number;
};

/** The lines of `bars` (ascending), oldest first, each with the volume since the line before. */
export function lineBreakDrafts(
  bars: readonly KLineData[],
  { lines }: LineBreakOptions
): DerivedDraft[] {
  const drafts: DerivedDraft[] = [];
  const first = bars[0];
  if (first === undefined) {
    return drafts;
  }
  const count = Math.max(1, Math.floor(lines));
  let pending: DerivedVolume = { volume: 0, buy: 0, sell: 0 };

  bars.forEach((bar, index) => {
    const volume = barVolume(bar);
    pending = {
      volume: pending.volume + volume.volume,
      buy: pending.buy + volume.buy,
      sell: pending.sell + volume.sell,
    };
    const price = bar.close;
    const last = drafts[drafts.length - 1];
    let open: number | null = null;
    if (last === undefined) {
      // The first line runs from the first close to the first close that differs.
      open = index > 0 && price !== first.close ? first.close : null;
    } else {
      const recent = drafts.slice(-count);
      const top = Math.max(...recent.map((line) => line.high));
      const bottom = Math.min(...recent.map((line) => line.low));
      if (price > top) {
        open = last.high;
      } else if (price < bottom) {
        open = last.low;
      }
    }
    if (open === null) {
      return;
    }
    const line: DerivedDraft = {
      source: index,
      open,
      close: price,
      high: Math.max(open, price),
      low: Math.min(open, price),
      volume: 0,
      buy: 0,
      sell: 0,
    };
    addVolume(line, pending);
    pending = { volume: 0, buy: 0, sell: 0 };
    drafts.push(line);
  });
  return drafts;
}
