import type { Candle } from "../candle";

/**
 * Bar input of the volume profile. `volume` is optional because klinecharts
 * `KLineData.volume` is optional; a missing volume counts as 0.
 */
export type VolumeProfileBar = Pick<
  Candle,
  "open" | "high" | "low" | "close"
> & {
  volume?: number;
};

/**
 * Which bars count as up bars (TradingView documentation).
 *
 * - `closeAtOrAboveOpen`: close ≥ open is up volume, close < open is down
 *   volume. The rule of the volume profile indicators ("Volume profile
 *   indicators: basic concepts").
 * - `closeAboveOpen`: close > open is up volume, close ≤ open is down volume.
 *   The rule of a Fixed range volume profile built on a single bar ("Fixed
 *   Range Volume Profile indicator").
 */
export type VolumeProfileUpBarRule = "closeAtOrAboveOpen" | "closeAboveOpen";

/**
 * How the rows are sized (TradingView "Rows Layout" and "Row Size").
 *
 * - `numberOfRows`: about `rows` rows. With a tick size every row spans a
 *   whole number of ticks: (top − bottom) / rows / tick is rounded down or up,
 *   whichever gives a row count closer to `rows`, and rows are added until
 *   the range is covered (the top row may be shorter). Without a tick size
 *   the range is divided into `rows` equal rows.
 * - `ticksPerRow`: every row spans `ticks` ticks; needs the tick size.
 */
export type VolumeProfileRowsLayout =
  | { kind: "numberOfRows"; rows: number }
  | { kind: "ticksPerRow"; ticks: number };

/**
 * Price rows of a profile. Row `i` spans `bottom + i × rowHeight` to
 * `bottom + (i + 1) × rowHeight`; the top row ends at `top`.
 */
export type VolumeProfileGrid = {
  /** Histogram bottom (the lowest low of the profile's bars). */
  bottom: number;
  /** Histogram top (the highest high of the profile's bars). */
  top: number;
  rowHeight: number;
  rowCount: number;
};

export type VolumeProfileRow = {
  /** Bottom price of the row. */
  low: number;
  /** Top price of the row. */
  high: number;
  /** Up volume (buys) of the row. */
  up: number;
  /** Down volume (sells) of the row. */
  down: number;
};

/** Point of control and value area as row indexes (bottom row = 0). */
export type VolumeProfileValueArea = {
  /** The row with the highest total volume (POC). */
  poc: number;
  /** The lowest row of the value area (VAL). */
  low: number;
  /** The highest row of the value area (VAH). */
  high: number;
  /** Total volume of the rows `low` to `high`. */
  volume: number;
};

export type VolumeProfileOptions = {
  layout: VolumeProfileRowsLayout;
  /** Price tick size of the symbol, when known. */
  tickSize?: number;
  upBarRule: VolumeProfileUpBarRule;
};

/**
 * Relative slack of the value-area volume check, so that rounding of the
 * summed volumes does not turn an exact fit into "exceeds the target".
 */
const VALUE_AREA_ROUNDING = 1e-12;

/**
 * Slack, in rows, of the row lookup of a price, so that a price on a row
 * border (for example 10.03 on rows of 0.03 from 10, where
 * (10.03 − 10) / 0.03 evaluates to 0.99999…) lands in the upper row.
 */
const ROW_BORDER_ROUNDING = 1e-9;

/**
 * The rows of a profile from `bottom` to `top`, or undefined when the range
 * or the layout is invalid (or `ticksPerRow` has no tick size).
 */
export function volumeProfileGrid(
  bottom: number,
  top: number,
  layout: VolumeProfileRowsLayout,
  tickSize: number | undefined
): VolumeProfileGrid | undefined {
  if (!Number.isFinite(bottom) || !Number.isFinite(top) || top < bottom) {
    return undefined;
  }
  const tick =
    tickSize !== undefined && Number.isFinite(tickSize) && tickSize > 0
      ? tickSize
      : undefined;

  switch (layout.kind) {
    case "numberOfRows": {
      if (!Number.isInteger(layout.rows) || layout.rows < 1) {
        return undefined;
      }
      if (tick === undefined) {
        const span = top - bottom;
        return span > 0
          ? {
              bottom,
              top,
              rowHeight: span / layout.rows,
              rowCount: layout.rows,
            }
          : { bottom, top, rowHeight: 0, rowCount: 1 };
      }
      const spanTicks = Math.round((top - bottom) / tick);
      return tickGrid(
        bottom,
        top,
        tick,
        spanTicks,
        ticksPerRowFor(spanTicks, layout.rows)
      );
    }
    case "ticksPerRow": {
      if (
        tick === undefined ||
        !Number.isInteger(layout.ticks) ||
        layout.ticks < 1
      ) {
        return undefined;
      }
      const spanTicks = Math.round((top - bottom) / tick);
      return tickGrid(bottom, top, tick, spanTicks, layout.ticks);
    }
    default: {
      const unhandled: never = layout;
      throw new Error(`Unhandled rows layout: ${JSON.stringify(unhandled)}`);
    }
  }
}

/**
 * Whole ticks per row for about `rows` rows over `spanTicks` ticks: the
 * rounding (down or up) whose row count is closer to `rows`. When both are
 * equally close, the value rounded to the nearest integer is used.
 */
function ticksPerRowFor(spanTicks: number, rows: number): number {
  const exact = spanTicks / rows;
  const down = Math.max(1, Math.floor(exact));
  const up = Math.max(1, Math.ceil(exact));
  if (down === up) {
    return down;
  }
  const downDistance = Math.abs(Math.ceil(spanTicks / down) - rows);
  const upDistance = Math.abs(Math.ceil(spanTicks / up) - rows);
  if (downDistance !== upDistance) {
    return downDistance < upDistance ? down : up;
  }
  return Math.max(1, Math.round(exact));
}

function tickGrid(
  bottom: number,
  top: number,
  tick: number,
  spanTicks: number,
  ticksPerRow: number
): VolumeProfileGrid {
  return {
    bottom,
    top,
    rowHeight: ticksPerRow * tick,
    rowCount: Math.max(1, Math.ceil(spanTicks / ticksPerRow)),
  };
}

function rowLow(grid: VolumeProfileGrid, index: number): number {
  return grid.bottom + index * grid.rowHeight;
}

function rowHigh(grid: VolumeProfileGrid, index: number): number {
  return index >= grid.rowCount - 1
    ? grid.top
    : grid.bottom + (index + 1) * grid.rowHeight;
}

/** The row holding `price` (a price on a row border belongs to the upper row). */
function rowIndexOf(grid: VolumeProfileGrid, price: number): number {
  if (grid.rowHeight <= 0) {
    return 0;
  }
  const index = Math.floor(
    (price - grid.bottom) / grid.rowHeight + ROW_BORDER_ROUNDING
  );
  return Math.min(grid.rowCount - 1, Math.max(0, index));
}

/**
 * Volume by price over a fixed set of rows, with its point of control and
 * value area.
 *
 * Feed bars with `next` (up or down by the up-bar rule) or split volumes
 * with `addVolume` (for example the taker buy and sell quantities). A bar's
 * volume is spread over the rows its low-high range covers, by overlap: each
 * row receives the share of the range that lies inside it. A bar with no
 * range puts its volume in the row of its price. Volume of a range part
 * outside the rows is not counted.
 */
export class VolumeProfile {
  readonly grid: VolumeProfileGrid;
  private readonly upBarRule: VolumeProfileUpBarRule;
  private readonly upVolume: number[];
  private readonly downVolume: number[];

  constructor(grid: VolumeProfileGrid, upBarRule: VolumeProfileUpBarRule) {
    this.grid = grid;
    this.upBarRule = upBarRule;
    this.upVolume = new Array<number>(grid.rowCount).fill(0);
    this.downVolume = new Array<number>(grid.rowCount).fill(0);
  }

  /** Adds the volume of `bar` as up or down volume by the up-bar rule. */
  next(bar: VolumeProfileBar): void {
    const volume = bar.volume ?? 0;
    if (this.isUpBar(bar)) {
      this.addVolume(bar.low, bar.high, volume, 0);
    } else {
      this.addVolume(bar.low, bar.high, 0, volume);
    }
  }

  /** Spreads `up` and `down` volume traded between `low` and `high`. */
  addVolume(low: number, high: number, up: number, down: number): void {
    const grid = this.grid;
    if (high < grid.bottom || low > grid.top) {
      return;
    }
    const span = high - low;
    if (span <= 0 || grid.rowHeight <= 0) {
      this.addToRow(rowIndexOf(grid, Math.max(low, grid.bottom)), up, down);
      return;
    }
    // One row of margin on each side absorbs rounding of the row indexes.
    const first = Math.max(0, rowIndexOf(grid, low) - 1);
    const last = Math.min(grid.rowCount - 1, rowIndexOf(grid, high) + 1);
    for (let index = first; index <= last; index += 1) {
      const overlap =
        Math.min(high, rowHigh(grid, index)) -
        Math.max(low, rowLow(grid, index));
      if (overlap > 0) {
        const share = overlap / span;
        this.addToRow(index, up * share, down * share);
      }
    }
  }

  /** The rows from the bottom up. */
  rows(): VolumeProfileRow[] {
    const rows: VolumeProfileRow[] = [];
    for (let index = 0; index < this.grid.rowCount; index += 1) {
      rows.push({
        low: rowLow(this.grid, index),
        high: rowHigh(this.grid, index),
        up: this.upVolume[index] ?? 0,
        down: this.downVolume[index] ?? 0,
      });
    }
    return rows;
  }

  /** Up plus down volume of every row. */
  totalVolume(): number {
    let total = 0;
    for (let index = 0; index < this.grid.rowCount; index += 1) {
      total += this.rowTotal(index);
    }
    return total;
  }

  /**
   * Index of the row with the highest total volume (POC), undefined while
   * the profile has no volume. Of equal rows the upper one is taken.
   */
  pointOfControl(): number | undefined {
    let poc: number | undefined = undefined;
    let pocVolume = 0;
    for (let index = 0; index < this.grid.rowCount; index += 1) {
      const volume = this.rowTotal(index);
      if (volume > 0 && volume >= pocVolume) {
        poc = index;
        pocVolume = volume;
      }
    }
    return poc;
  }

  /**
   * The value area holding at most `percent` % of the total volume, grown
   * from the POC by TradingView's documented steps:
   *
   * 1. The POC row is included first.
   * 2. The next row above and the next row below the area are compared; the
   *    one with the larger total volume is chosen. Equal volumes: the row
   *    closer to the POC; equal distances: the row above.
   * 3. When adding the chosen row keeps the area within the target volume it
   *    is included; otherwise the area is complete.
   * 4. The next step compares the next row on the side just added with the
   *    same row on the other side.
   *
   * Undefined while the profile has no volume or `percent` is not a number.
   */
  valueArea(percent: number): VolumeProfileValueArea | undefined {
    const poc = this.pointOfControl();
    if (poc === undefined || !Number.isFinite(percent)) {
      return undefined;
    }
    const total = this.totalVolume();
    const share = Math.min(100, Math.max(0, percent));
    const limit = (total * share) / 100 + total * VALUE_AREA_ROUNDING;

    let low = poc;
    let high = poc;
    let volume = this.rowTotal(poc);
    for (;;) {
      const above = high + 1 < this.grid.rowCount ? high + 1 : undefined;
      const below = low - 1 >= 0 ? low - 1 : undefined;
      const chosen = this.chooseRow(poc, above, below);
      if (chosen === undefined) {
        break;
      }
      const chosenVolume = this.rowTotal(chosen);
      if (volume + chosenVolume > limit) {
        break;
      }
      volume += chosenVolume;
      if (chosen === above) {
        high = chosen;
      } else {
        low = chosen;
      }
    }
    return { poc, low, high, volume };
  }

  private chooseRow(
    poc: number,
    above: number | undefined,
    below: number | undefined
  ): number | undefined {
    if (above === undefined) {
      return below;
    }
    if (below === undefined) {
      return above;
    }
    const aboveVolume = this.rowTotal(above);
    const belowVolume = this.rowTotal(below);
    if (aboveVolume !== belowVolume) {
      return aboveVolume > belowVolume ? above : below;
    }
    const aboveDistance = above - poc;
    const belowDistance = poc - below;
    if (aboveDistance !== belowDistance) {
      return aboveDistance < belowDistance ? above : below;
    }
    return above;
  }

  private rowTotal(index: number): number {
    return (this.upVolume[index] ?? 0) + (this.downVolume[index] ?? 0);
  }

  private addToRow(index: number, up: number, down: number): void {
    this.upVolume[index] = (this.upVolume[index] ?? 0) + up;
    this.downVolume[index] = (this.downVolume[index] ?? 0) + down;
  }

  private isUpBar(bar: VolumeProfileBar): boolean {
    switch (this.upBarRule) {
      case "closeAtOrAboveOpen":
        return bar.close >= bar.open;
      case "closeAboveOpen":
        return bar.close > bar.open;
      default: {
        const unhandled: never = this.upBarRule;
        throw new Error(`Unhandled up-bar rule: ${String(unhandled)}`);
      }
    }
  }
}

/**
 * The profile of `bars`: rows from the lowest low to the highest high by the
 * layout, every bar added with the up-bar rule. Undefined without bars or
 * when the rows cannot be built (see `volumeProfileGrid`).
 */
export function volumeProfileFromBars(
  bars: readonly VolumeProfileBar[],
  options: VolumeProfileOptions
): VolumeProfile | undefined {
  let bottom = Number.POSITIVE_INFINITY;
  let top = Number.NEGATIVE_INFINITY;
  for (const bar of bars) {
    bottom = Math.min(bottom, bar.low);
    top = Math.max(top, bar.high);
  }
  const grid = volumeProfileGrid(bottom, top, options.layout, options.tickSize);
  if (grid === undefined) {
    return undefined;
  }
  const profile = new VolumeProfile(grid, options.upBarRule);
  for (const bar of bars) {
    profile.next(bar);
  }
  return profile;
}
