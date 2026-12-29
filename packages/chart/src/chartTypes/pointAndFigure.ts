// Point & figure: an X column rises and an O column falls one box at
// a time; a new column needs the reversal amount of boxes (TradingView docs). Boxes sit on the
// grid of the box size. With the High/Low source an X column first looks at the high (does it
// extend?), then at the low (does it reverse?), an O column the other way round. One-step-back
// building (reversal 1 only) puts the opposite figure into a column that has a single figure,
// so no column has less than two figures (TradingView docs).

import type { KLineData } from "klinecharts";

import { addVolume, barVolume, type DerivedVolume } from "./boxSize";
import type { DerivedDraft } from "./derivedSeries";

export type PointAndFigureOptions = {
  source: "high_low" | "close";
  /** Box size in price units (`derivedSize`). */
  boxSize: number;
  /** Boxes a new column needs. */
  reversal: number;
  oneStepBack: boolean;
};

const EPSILON = 1e-9;

/** A column as grid levels: X when `up`; its figures run from `bottom` to `top`. */
type Column = {
  draft: DerivedDraft;
  up: boolean;
  top: number;
  bottom: number;
};

/**
 * The columns of `bars` (ascending), oldest first. A column's high and low are the outer
 * edges of its top and bottom boxes (a box is centred on its grid price); open and close run
 * the column's way (X: low → high, O: high → low). The first column starts once the price
 * moved one box from the box of the first close (unverified).
 */
export function pointAndFigureDrafts(
  bars: readonly KLineData[],
  { source, boxSize, reversal, oneStepBack }: PointAndFigureOptions
): DerivedDraft[] {
  const drafts: DerivedDraft[] = [];
  const first = bars[0];
  if (first === undefined || !(boxSize > 0)) {
    return drafts;
  }
  const boxes = Math.max(1, Math.round(reversal));
  const stepBack = oneStepBack && boxes === 1;
  const anchor = Math.floor(first.close / boxSize + EPSILON);
  let column: Column | null = null;
  let pending: DerivedVolume = { volume: 0, buy: 0, sell: 0 };

  const open = (
    index: number,
    up: boolean,
    top: number,
    bottom: number,
    volume: DerivedVolume
  ): Column => {
    const draft: DerivedDraft = {
      source: index,
      open: 0,
      high: 0,
      low: 0,
      close: 0,
      volume: 0,
      buy: 0,
      sell: 0,
      pnfBoxSize: boxSize,
    };
    addVolume(draft, volume);
    drafts.push(draft);
    const next = { draft, up, top, bottom };
    write(next, boxSize);
    return next;
  };

  bars.forEach((bar, index) => {
    const volume = barVolume(bar);
    const highPrice = source === "close" ? bar.close : bar.high;
    const lowPrice = source === "close" ? bar.close : bar.low;
    // The highest and lowest grid levels the bar reached.
    const reachedHigh = Math.floor(highPrice / boxSize + EPSILON);
    const reachedLow = Math.ceil(lowPrice / boxSize - EPSILON);

    if (column === null) {
      pending = {
        volume: pending.volume + volume.volume,
        buy: pending.buy + volume.buy,
        sell: pending.sell + volume.sell,
      };
      if (reachedHigh > anchor) {
        column = open(index, true, reachedHigh, anchor, pending);
      } else if (reachedLow < anchor) {
        column = open(index, false, anchor, reachedLow, pending);
      }
      return;
    }

    const current: Column = column;
    const single = current.top === current.bottom;
    if (current.up) {
      if (reachedHigh > current.top) {
        current.top = reachedHigh;
      } else if (current.top - reachedLow >= boxes) {
        if (stepBack && single) {
          // The O figures go into this column; its first figure stays an X.
          current.up = false;
          current.bottom = reachedLow;
          current.draft.pnfStepBack = true;
        } else {
          column = open(index, false, current.top - 1, reachedLow, volume);
          return;
        }
      }
    } else if (reachedLow < current.bottom) {
      current.bottom = reachedLow;
    } else if (reachedHigh - current.bottom >= boxes) {
      if (stepBack && single) {
        current.up = true;
        current.top = reachedHigh;
        current.draft.pnfStepBack = true;
      } else {
        column = open(index, true, reachedHigh, current.bottom + 1, volume);
        return;
      }
    }
    write(current, boxSize);
    addVolume(current.draft, volume);
  });
  return drafts;
}

/** Writes a column's grid levels into its element prices. */
function write(column: Column, boxSize: number): void {
  const high = (column.top + 0.5) * boxSize;
  const low = (column.bottom - 0.5) * boxSize;
  column.draft.high = high;
  column.draft.low = low;
  column.draft.open = column.up ? low : high;
  column.draft.close = column.up ? high : low;
}

/** Figures of a column element: its height in boxes. */
export function pointAndFigureBoxes(
  element: Pick<KLineData, "high" | "low" | "pnfBoxSize">
): number {
  const size = element.pnfBoxSize;
  return size === undefined || !(size > 0)
    ? 0
    : Math.round((element.high - element.low) / size);
}
