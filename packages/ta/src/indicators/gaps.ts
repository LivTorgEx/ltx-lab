import type { HighBar, LowBar } from "../candle";
import { WindowMean } from "./rollingWindow";

/** One box of a gap, in bar indexes and prices. */
export type GapBox = {
  left: number;
  right: number;
  top: number;
  bottom: number;
  /** Extended to the right edge of the chart (the open part of the gap). */
  extendRight: boolean;
  /** Removed from the chart (a fully closed box when gaps close partially). */
  deleted: boolean;
};

/** A gap: down when the bar opened below the previous bar's low. */
export type Gap = {
  down: boolean;
  /** Not yet closed; its last box still follows new bars. */
  active: boolean;
  boxes: GapBox[];
};

export type GapsOptions = {
  /** "Close gaps partially": each touch leaves a smaller box. */
  closePartially: boolean;
  /** "Max number of gaps": older gaps are removed. */
  maxGaps: number;
  /** "Minimal deviation %" of the 14-bar average high–low range. */
  minimalDeviation: number;
  /** "Limit max gap trail length (bars)", or `undefined` when off. */
  maxTrailLength: number | undefined;
};

/**
 * Gaps (TradingView built-in): a bar whose high is below the previous low
 * (down) or whose low is above the previous high (up) by at least the
 * minimal deviation opens a gap box from the previous bar. Each later bar
 * extends the open box; a bar that enters the gap closes it (or, closing
 * partially, leaves the untouched part as a new box) and a bar that crosses
 * it closes it fully.
 */
export class Gaps {
  private readonly options: GapsOptions;
  private readonly range = new WindowMean(14);
  private readonly list: Gap[] = [];
  private previous: (HighBar & LowBar) | undefined;
  private index = -1;

  constructor(options: GapsOptions) {
    this.options = options;
  }

  /** The gaps on the chart after the last bar read, oldest first. */
  gaps(): readonly Gap[] {
    return this.list;
  }

  next(bar: HighBar & LowBar): void {
    this.index += 1;
    const averageRange = this.range.next(bar.high - bar.low);
    const minimal =
      averageRange === undefined
        ? 0
        : (this.options.minimalDeviation / 100) * averageRange;
    const previous = this.previous;
    this.previous = bar;
    for (const gap of this.list) {
      this.checkForClose(gap, bar);
    }
    if (previous === undefined) {
      return;
    }
    const down = bar.high < previous.low && previous.low - bar.high >= minimal;
    const up = bar.low > previous.high && bar.low - previous.high >= minimal;
    if (!down && !up) {
      return;
    }
    this.list.push({
      down,
      active: true,
      boxes: [
        {
          left: this.index - 1,
          right: this.index,
          top: down ? previous.low : bar.low,
          bottom: down ? bar.high : previous.high,
          extendRight: true,
          deleted: false,
        },
      ],
    });
    if (this.list.length > this.options.maxGaps) {
      this.list.shift();
    }
  }

  private checkForClose(gap: Gap, bar: HighBar & LowBar): void {
    const box = gap.boxes[gap.boxes.length - 1];
    if (!gap.active || box === undefined) {
      return;
    }
    const { top, bottom } = box;
    box.right = this.index;
    if ((bar.high > bottom && gap.down) || (bar.low < top && !gap.down)) {
      if (this.options.closePartially) {
        box.extendRight = false;
        gap.boxes.push({
          left: this.index,
          right: this.index,
          top: gap.down ? box.top : bar.low,
          bottom: gap.down ? bar.high : box.bottom,
          extendRight: false,
          deleted: false,
        });
      } else {
        this.closeFully(gap);
      }
    }
    const limit = this.options.maxTrailLength;
    const tooLong = limit !== undefined && this.index - box.left >= limit;
    if (
      (bar.high > top && gap.down) ||
      (bar.low < bottom && !gap.down) ||
      tooLong
    ) {
      this.closeFully(gap);
    }
  }

  private closeFully(gap: Gap): void {
    const box = gap.boxes[gap.boxes.length - 1];
    gap.active = false;
    if (box === undefined) {
      return;
    }
    box.extendRight = false;
    if (this.options.closePartially) {
      box.deleted = true;
    }
  }
}
