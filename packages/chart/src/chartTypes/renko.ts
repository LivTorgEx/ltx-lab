// Renko: a brick per box the price crosses. Bricks sit on the box
// grid (multiples of the box size); a brick in the same direction needs one box beyond the
// last brick, a reversal two boxes (TradingView docs). With wicks, a brick shows the extreme
// the price passed since the brick before: an up brick a low wick, a down brick a high wick
// (TradingView docs).

import type { KLineData } from "klinecharts";

import {
  ohlcPath,
  addVolume,
  barVolume,
  scaleVolume,
  type DerivedVolume,
} from "./boxSize";
import type { DerivedDraft } from "./derivedSeries";

export type RenkoOptions = {
  /** Close: one price per bar; OHLC: the bar's path open, low/high, high/low, close. */
  source: "close" | "ohlc";
  /** Brick height in price units (`derivedSize`). */
  boxSize: number;
  wicks: boolean;
};

const EPSILON = 1e-9;

/**
 * The bricks of `bars` (ascending), oldest first. A brick's open and close are its box edges;
 * its high and low include the wick. The volume since the brick before is shared by the
 * bricks the bar forms.
 */
export function renkoDrafts(
  bars: readonly KLineData[],
  { source, boxSize, wicks }: RenkoOptions
): DerivedDraft[] {
  const drafts: DerivedDraft[] = [];
  const first = bars[0];
  if (first === undefined || !(boxSize > 0)) {
    return drafts;
  }
  const start = source === "close" ? first.close : first.open;
  // Box edges of the last brick as grid indexes; equal before the first brick.
  let low = Math.floor(start / boxSize + EPSILON);
  let high = low;
  let minSeen = start;
  let maxSeen = start;
  let pending: DerivedVolume = { volume: 0, buy: 0, sell: 0 };

  bars.forEach((bar, index) => {
    const volume = barVolume(bar);
    pending = {
      volume: pending.volume + volume.volume,
      buy: pending.buy + volume.buy,
      sell: pending.sell + volume.sell,
    };
    const formed: DerivedDraft[] = [];
    const path = source === "close" ? [bar.close] : ohlcPath(bar);
    for (const price of path) {
      minSeen = Math.min(minSeen, price);
      maxSeen = Math.max(maxSeen, price);
      while (price >= (high + 1) * boxSize - EPSILON) {
        const bottom = high * boxSize;
        const top = (high + 1) * boxSize;
        formed.push(
          brick(
            index,
            bottom,
            top,
            wicks ? Math.min(bottom, minSeen) : bottom,
            top
          )
        );
        low = high;
        high += 1;
        minSeen = top;
        maxSeen = top;
      }
      while (price <= (low - 1) * boxSize + EPSILON) {
        const top = low * boxSize;
        const bottom = (low - 1) * boxSize;
        formed.push(
          brick(
            index,
            top,
            bottom,
            bottom,
            wicks ? Math.max(top, maxSeen) : top
          )
        );
        high = low;
        low -= 1;
        minSeen = bottom;
        maxSeen = bottom;
      }
      minSeen = Math.min(minSeen, price);
      maxSeen = Math.max(maxSeen, price);
    }
    if (formed.length > 0) {
      const share = scaleVolume(pending, 1 / formed.length);
      formed.forEach((draft) => addVolume(draft, share));
      pending = { volume: 0, buy: 0, sell: 0 };
      drafts.push(...formed);
    }
  });
  return drafts;
}

function brick(
  source: number,
  open: number,
  close: number,
  low: number,
  high: number
): DerivedDraft {
  return { source, open, close, low, high, volume: 0, buy: 0, sell: 0 };
}
