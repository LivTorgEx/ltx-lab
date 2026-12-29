// Time price opportunity (TradingView chart type and indicator, support articles
// 43000725590 and 43000713306): per period, a letter for every block of time at every
// price row the block touched, with the TPO point of control, value area, initial balance,
// single prints, poor highs and lows and a volume profile, the price line, and the shapes
// it paints.
import {
  VolumeProfile,
  calendarPeriodEnd,
  calendarPeriodStart,
  type VolumeProfileGrid,
} from "@ltx-lab/ta";

import type { ChartTpoTypeStyle } from "../types/client/chart";
import type { ChartColor } from "../types/client/color";
import {
  lineGeometry,
  type SeriesFrame,
  type SeriesPrimitive,
} from "./seriesGeometry";
import {
  formatProfileVolume,
  intrabarWindow,
  tpoBlockTimeframe,
  type IntrabarFrame,
  type IntrabarRequest,
  type IntrabarView,
} from "./lowerTimeframes";

const DAY_MS = 86_400_000;
const WEEK_MS = 7 * DAY_MS;
const ROW_EPSILON = 1e-9;

/** A bar a TPO reads: block-size bars, or bars of a timeframe that splits the block. */
export type TpoSourceBar = {
  timestamp: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
};

/** One block of time: the prices traded in it. */
export type TpoBlock = {
  start: number;
  open: number;
  high: number;
  low: number;
  close: number;
};

/** The bars grouped into blocks of `blockSize` seconds (UTC aligned), oldest first. */
export function tpoBlocks(
  bars: readonly TpoSourceBar[],
  blockSize: number
): TpoBlock[] {
  const blockMs = blockSize * 1_000;
  const blocks: TpoBlock[] = [];
  for (const bar of bars) {
    const start = Math.floor(bar.timestamp / blockMs) * blockMs;
    const last = blocks[blocks.length - 1];
    if (last !== undefined && last.start === start) {
      last.high = Math.max(last.high, bar.high);
      last.low = Math.min(last.low, bar.low);
      last.close = bar.close;
    } else {
      blocks.push({
        start,
        open: bar.open,
        high: bar.high,
        low: bar.low,
        close: bar.close,
      });
    }
  }
  return blocks;
}

/**
 * Start (UTC) of the TPO period of `time` (TradingView docs: "the length of each profile in
 * days, weeks, or months", one day by default). Several days, weeks or months are counted
 * from the start of the year, so a profile never spans two years (the yearly alignment of
 * the volume profile indicators, TradingView help 43000703071; unverified for TPO).
 */
export function tpoPeriodStart(
  time: number,
  period: ChartTpoTypeStyle["period"],
  periods: number
): number {
  const count = Math.max(1, Math.round(periods));
  const start = calendarPeriodStart(time, period);
  if (count === 1) {
    return start;
  }
  const yearStart = calendarPeriodStart(time, "year");
  switch (period) {
    case "day": {
      const index = Math.floor((start - yearStart) / DAY_MS);
      return yearStart + Math.floor(index / count) * count * DAY_MS;
    }
    case "week": {
      const firstWeek = calendarPeriodStart(yearStart, "week");
      const index = Math.round((start - firstWeek) / WEEK_MS);
      return Math.max(
        yearStart,
        firstWeek + Math.floor(index / count) * count * WEEK_MS
      );
    }
    case "month": {
      const date = new Date(start);
      const month = date.getUTCMonth();
      return Date.UTC(
        date.getUTCFullYear(),
        Math.floor(month / count) * count,
        1
      );
    }
  }
}

/** End (exclusive) of the TPO period that starts at `start`. */
export function tpoPeriodEnd(
  start: number,
  period: ChartTpoTypeStyle["period"],
  periods: number
): number {
  const count = Math.max(1, Math.round(periods));
  const yearEnd = calendarPeriodEnd(calendarPeriodStart(start, "year"), "year");
  let end = calendarPeriodStart(start, period);
  for (let step = 0; step < count; step += 1) {
    end = calendarPeriodEnd(end, period);
  }
  return count === 1 ? end : Math.min(end, yearEnd);
}

const UPPER = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const LOWER = UPPER.toLowerCase();

/**
 * The letter of block `index` of a period (TradingView docs): "The sequence of letters begins with
 * uppercase "A–Z," followed by lowercase "a–z," and repeats as necessary."
 */
export function tpoLetter(index: number): string {
  const letters = UPPER + LOWER;
  return (
    letters[((index % letters.length) + letters.length) % letters.length] ?? "A"
  );
}

/** Bars the Auto row size reads, and the rows it aims at (`tpoStyle`). */
const AUTO_ROW_BARS = 300;
const AUTO_ROW_COUNT = 80;

/**
 * Row height in price units: Ticks per row × tick size, or Auto: (highest high − lowest
 * low of the latest 300 bars) / tick / 80, rounded to whole ticks (at least one). `null`
 * without a tick size or bars.
 */
export function tpoRowHeight(
  rowSize: ChartTpoTypeStyle["rowSize"],
  bars: readonly { high: number; low: number }[],
  tickSize: number | null
): number | null {
  if (tickSize === null || !(tickSize > 0)) {
    return null;
  }
  switch (rowSize.kind) {
    case "ticks":
      return Math.max(1, Math.round(rowSize.ticksPerRow)) * tickSize;
    case "auto": {
      const latest = bars.slice(-AUTO_ROW_BARS);
      if (latest.length === 0) {
        return null;
      }
      const high = Math.max(...latest.map((bar) => bar.high));
      const low = Math.min(...latest.map((bar) => bar.low));
      return (
        Math.max(1, Math.round((high - low) / tickSize / AUTO_ROW_COUNT)) *
        tickSize
      );
    }
  }
}

/** One price row of a TPO profile. */
export type TpoRow = {
  low: number;
  high: number;
  /** Block indexes of the period that touched the row, in time order. */
  blocks: number[];
  /** Volume of the row, up and down by the bars' direction. */
  up: number;
  down: number;
};

export type TpoProfile = {
  start: number;
  end: number;
  rows: TpoRow[];
  /** Blocks of the period. */
  blockCount: number;
  /** Row with the most blocks. */
  poc: number | null;
  /** Value area rows: `percent` of the blocks, grown from the POC (TradingView docs). */
  valueArea: { low: number; high: number } | null;
  /** Price range of the first `initialBalance.blocks` blocks. */
  initialBalance: { low: number; high: number } | null;
  open: number;
  close: number;
  high: number;
  low: number;
  /** "Average level" of the profile (TradingView docs). */
  midpoint: number;
  /** Non-extreme rows with only one block (TradingView docs). */
  singlePrints: number[];
  /** The top (bottom) row holds more than one block (TradingView docs). */
  poorHigh: boolean;
  poorLow: boolean;
  /** POC and value area rows of the volume profile. */
  volumePoc: number | null;
  volumeValueArea: { low: number; high: number } | null;
};

function rowIndex(bottom: number, rowHeight: number, price: number): number {
  return Math.floor((price - bottom) / rowHeight + ROW_EPSILON);
}

function profileOf(
  start: number,
  end: number,
  blocks: readonly TpoBlock[],
  bars: readonly TpoSourceBar[],
  style: ChartTpoTypeStyle,
  rowHeight: number
): TpoProfile | null {
  const first = blocks[0];
  const last = blocks[blocks.length - 1];
  if (first === undefined || last === undefined) {
    return null;
  }
  const high = Math.max(...blocks.map((block) => block.high));
  const low = Math.min(...blocks.map((block) => block.low));
  const bottom = Math.floor(low / rowHeight + ROW_EPSILON) * rowHeight;
  const rowCount = rowIndex(bottom, rowHeight, high) + 1;
  const rows: TpoRow[] = Array.from({ length: rowCount }, (_, index) => ({
    low: bottom + index * rowHeight,
    high: bottom + (index + 1) * rowHeight,
    blocks: [],
    up: 0,
    down: 0,
  }));
  blocks.forEach((block, blockIndex) => {
    const from = rowIndex(bottom, rowHeight, block.low);
    const to = rowIndex(bottom, rowHeight, block.high);
    for (let row = from; row <= to; row += 1) {
      rows[row]?.blocks.push(blockIndex);
    }
  });

  const grid: VolumeProfileGrid = {
    bottom,
    top: bottom + rowCount * rowHeight,
    rowHeight,
    rowCount,
  };
  // Blocks per row, as a profile, gives TradingView's POC and value-area steps.
  const counts = new VolumeProfile(grid, "closeAtOrAboveOpen");
  rows.forEach((row) => {
    const middle = (row.low + row.high) / 2;
    counts.addVolume(middle, middle, row.blocks.length, 0);
  });
  const volume = new VolumeProfile(grid, "closeAtOrAboveOpen");
  for (const bar of bars) {
    volume.next(bar);
  }
  volume.rows().forEach((row, index) => {
    const target = rows[index];
    if (target !== undefined) {
      target.up = row.up;
      target.down = row.down;
    }
  });

  const valueArea = counts.valueArea(style.valueAreaPercent);
  const volumeValueArea = volume.valueArea(style.valueAreaPercent);
  const ibBlocks = blocks.slice(
    0,
    Math.max(1, Math.round(style.initialBalance.blocks))
  );
  const top = rows[rows.length - 1];
  const floor = rows[0];

  return {
    start,
    end,
    rows,
    blockCount: blocks.length,
    poc: counts.pointOfControl() ?? null,
    valueArea:
      valueArea === undefined
        ? null
        : { low: valueArea.low, high: valueArea.high },
    initialBalance: {
      low: Math.min(...ibBlocks.map((block) => block.low)),
      high: Math.max(...ibBlocks.map((block) => block.high)),
    },
    open: first.open,
    close: last.close,
    high,
    low,
    midpoint: (high + low) / 2,
    singlePrints: rows
      .map((row, index) => ({ row, index }))
      .filter(
        ({ row, index }) =>
          index > 0 && index < rows.length - 1 && row.blocks.length === 1
      )
      .map(({ index }) => index),
    poorHigh: top !== undefined && rowCount > 1 && top.blocks.length > 1,
    poorLow: floor !== undefined && rowCount > 1 && floor.blocks.length > 1,
    volumePoc: volume.pointOfControl() ?? null,
    volumeValueArea:
      volumeValueArea === undefined
        ? null
        : { low: volumeValueArea.low, high: volumeValueArea.high },
  };
}

/**
 * The TPO profiles of `bars` (oldest first): one per period of `style.period` ×
 * `style.periods`, blocks of `style.blockSize`, rows of `rowHeight` on multiples of it.
 */
export function tpoProfiles(
  bars: readonly TpoSourceBar[],
  style: ChartTpoTypeStyle,
  rowHeight: number
): TpoProfile[] {
  if (!(rowHeight > 0)) {
    return [];
  }
  const periods = new Map<number, TpoSourceBar[]>();
  for (const bar of bars) {
    const start = tpoPeriodStart(bar.timestamp, style.period, style.periods);
    const list = periods.get(start) ?? [];
    list.push(bar);
    periods.set(start, list);
  }
  const profiles: TpoProfile[] = [];
  for (const [start, periodBars] of periods) {
    const profile = profileOf(
      start,
      tpoPeriodEnd(start, style.period, style.periods),
      tpoBlocks(periodBars, style.blockSize),
      periodBars,
      style,
      rowHeight
    );
    if (profile !== null) {
      profiles.push(profile);
    }
  }
  return profiles.sort((left, right) => left.start - right.start);
}

/** Share of a period's width the volume profile takes, right-aligned (unverified). */
const VOLUME_PROFILE_SHARE = 0.3;
/** Smallest cell in px that holds a letter (else a coloured block is drawn). */
const LETTER_MIN_WIDTH = 7;
const LETTER_MIN_HEIGHT = 9;

function withOpacity(color: ChartColor, factor: number): ChartColor {
  return { ...color, opacity: color.opacity * factor };
}

function line(
  y: number,
  from: number,
  to: number,
  color: ChartColor,
  dash: number[]
): SeriesPrimitive {
  return {
    kind: "polyline",
    points: [
      { x: from, y },
      { x: to, y },
    ],
    color,
    width: 1,
    dash,
  };
}

function rowMiddle(row: TpoRow): number {
  return (row.low + row.high) / 2;
}

/**
 * Where a row's blocks sit: `stacked` from the period's left edge (the chart type, and the
 * indicator's default), `expanded` at each block's own time column ("Expand blocks" of the
 * indicator, TradingView help 43000713306).
 */
export type TpoBlockLayout = "stacked" | "expanded";

function profileShapes(
  profile: TpoProfile,
  frame: IntrabarFrame,
  style: ChartTpoTypeStyle,
  textColor: ChartColor,
  layout: TpoBlockLayout
): SeriesPrimitive[] {
  const left = frame.timeToX(profile.start) - frame.halfGapBar;
  const right = frame.timeToX(profile.end) - frame.halfGapBar;
  if (right <= left || right < 0 || left > frame.width) {
    return [];
  }
  const width = right - left;
  const blocksInPeriod = Math.max(
    1,
    Math.round((profile.end - profile.start) / (style.blockSize * 1_000))
  );
  const column = width / blocksInPeriod;
  const shapes: SeriesPrimitive[] = [];
  const valueArea = profile.valueArea;
  const outsideOpacity = Math.min(
    1,
    Math.max(0, style.nonValueAreaOpacity / 100)
  );

  profile.rows.forEach((row, index) => {
    const top = frame.toY(row.high);
    const height = Math.max(1, frame.toY(row.low) - top);
    const inside =
      valueArea !== null && index >= valueArea.low && index <= valueArea.high;
    const base = inside ? style.valueAreaColor : style.letterColor;
    const color = inside ? base : withOpacity(base, outsideOpacity);
    const fits = column >= LETTER_MIN_WIDTH && height >= LETTER_MIN_HEIGHT;
    row.blocks.forEach((block, position) => {
      const x = left + (layout === "expanded" ? block : position) * column;
      if (style.blocks || !style.letters || !fits) {
        shapes.push({
          kind: "rect",
          x,
          y: top,
          width: Math.max(1, column - (fits ? 1 : 0)),
          height: Math.max(1, height - (height > 2 ? 1 : 0)),
          fill: style.letters && fits ? withOpacity(color, 0.35) : color,
          stroke: null,
        });
      }
      if (style.letters && fits) {
        shapes.push({
          kind: "text",
          x: x + column / 2,
          y: top + height / 2 + 5,
          text: tpoLetter(block),
          color,
          baseline: "bottom",
        });
      }
    });
  });

  const rowAt = (index: number | null) =>
    index === null ? undefined : profile.rows[index];
  const poc = rowAt(profile.poc);
  if (style.levels.poc && poc !== undefined) {
    shapes.push(
      line(frame.toY(rowMiddle(poc)), left, right, style.pocColor, [])
    );
  }
  const vah = rowAt(valueArea?.high ?? null);
  const val = rowAt(valueArea?.low ?? null);
  if (style.levels.vah && vah !== undefined) {
    shapes.push(
      line(frame.toY(vah.high), left, right, style.valueAreaColor, [4, 3])
    );
  }
  if (style.levels.val && val !== undefined) {
    shapes.push(
      line(frame.toY(val.low), left, right, style.valueAreaColor, [4, 3])
    );
  }
  if (style.initialBalance.visible && profile.initialBalance !== null) {
    const x = Math.round(left) - 2.5;
    shapes.push({
      kind: "polyline",
      points: [
        { x, y: frame.toY(profile.initialBalance.high) },
        { x, y: frame.toY(profile.initialBalance.low) },
      ],
      color: style.valueAreaColor,
      width: 2,
      dash: [],
    });
  }
  if (style.levels.poorHighLow) {
    if (profile.poorHigh) {
      shapes.push(
        line(frame.toY(profile.high), left, right, textColor, [2, 2])
      );
    }
    if (profile.poorLow) {
      shapes.push(line(frame.toY(profile.low), left, right, textColor, [2, 2]));
    }
  }
  if (style.levels.singlePrints) {
    for (const index of profile.singlePrints) {
      const row = profile.rows[index];
      if (row !== undefined) {
        const top = frame.toY(row.high);
        shapes.push({
          kind: "rect",
          x: left,
          y: top,
          width,
          height: Math.max(1, frame.toY(row.low) - top),
          fill: withOpacity(style.valueAreaColor, 0.2),
          stroke: null,
        });
      }
    }
  }
  if (style.levels.open) {
    shapes.push(line(frame.toY(profile.open), left - 6, left, textColor, []));
  }
  if (style.levels.close) {
    shapes.push(
      line(frame.toY(profile.close), right - 6, right, textColor, [])
    );
  }
  if (style.levels.midpoint) {
    shapes.push(
      line(frame.toY(profile.midpoint), left, right, textColor, [1, 3])
    );
  }
  if (style.volumeProfile.visible) {
    shapes.push(
      ...volumeShapes(profile, frame, style, right, width, textColor)
    );
  }
  return shapes;
}

function volumeShapes(
  profile: TpoProfile,
  frame: IntrabarFrame,
  style: ChartTpoTypeStyle,
  right: number,
  width: number,
  textColor: ChartColor
): SeriesPrimitive[] {
  const max = Math.max(0, ...profile.rows.map((row) => row.up + row.down));
  if (max <= 0) {
    return [];
  }
  const area = profile.volumeValueArea;
  const shapes: SeriesPrimitive[] = [];
  profile.rows.forEach((row, index) => {
    const total = row.up + row.down;
    if (total <= 0) {
      return;
    }
    const top = frame.toY(row.high);
    const height = Math.max(1, frame.toY(row.low) - top - 1);
    const barWidth = (width * VOLUME_PROFILE_SHARE * total) / max;
    const inside = area !== null && index >= area.low && index <= area.high;
    shapes.push({
      kind: "rect",
      x: right - barWidth,
      y: top,
      width: barWidth,
      height,
      fill: withOpacity(inside ? style.valueAreaColor : style.letterColor, 0.3),
      stroke: null,
    });
    if (style.volumeProfile.values && height >= LETTER_MIN_HEIGHT) {
      shapes.push({
        kind: "text",
        x: right - barWidth / 2,
        y: top + height / 2 + 5,
        text: formatProfileVolume(total),
        color: textColor,
        baseline: "bottom",
      });
    }
  });
  return shapes;
}

/**
 * The shapes of the TPO profiles over `frame` (TradingView docs): each period's blocks stacked
 * from the period's left edge (one column per block of the period, so a full period fills its
 * time span), letters where they fit and coloured blocks otherwise, the value-area rows in its
 * colour and the others at the outside opacity, the levels that are on, the initial balance
 * line left of the period and the volume profile at its right.
 */
export function tpoGeometry(
  frame: IntrabarFrame,
  profiles: readonly TpoProfile[],
  style: ChartTpoTypeStyle,
  textColor: ChartColor,
  layout: TpoBlockLayout = "stacked"
): SeriesPrimitive[] {
  return profiles.flatMap((profile) =>
    profileShapes(profile, frame, style, textColor, layout)
  );
}

/**
 * The chart type's price line over the chart bars of `frame` (TradingView help 43000725590:
 * "Additionally, a price chart is displayed as a line"): the style's price source of each
 * bar joined in its line colour and width. It needs no lower-timeframe bars, so it also
 * shows where no profile reaches (a 1m chart's latest hours lie between the day's letters
 * and its volume profile).
 */
export function tpoPriceLineGeometry(
  frame: SeriesFrame,
  style: Pick<ChartTpoTypeStyle, "priceSource" | "line">
): SeriesPrimitive[] {
  return lineGeometry(frame, {
    priceSource: style.priceSource,
    line: style.line,
    lineStyle: "solid",
  });
}

/**
 * The bars the TPO profiles need: block-size bars (or a timeframe that splits the block)
 * over the whole periods of the visible bars plus one screen on each side; `null` when the
 * symbol has no timeframe that splits the block.
 */
export function tpoIntrabarRequest(
  view: IntrabarView,
  style: ChartTpoTypeStyle,
  supported: readonly number[]
): IntrabarRequest | null {
  const window = intrabarWindow(view);
  const timeframe = tpoBlockTimeframe(style.blockSize, supported);
  if (window === null || timeframe === null) {
    return null;
  }
  const lastStart = tpoPeriodStart(window.to - 1, style.period, style.periods);
  return {
    timeframes: [timeframe],
    from: tpoPeriodStart(window.from, style.period, style.periods),
    to: Math.min(
      view.end,
      tpoPeriodEnd(lastStart, style.period, style.periods)
    ),
  };
}
