// Volume footprint (TradingView chart type, support article 43000726164): each chart bar's
// volume by price row from its intrabars (or, for bars formed since the chart loaded, from
// the live trades), with POC, value area, imbalances, stacked imbalances and unfinished
// auctions, and the shapes the main series paints.
import {
  AverageTrueRange,
  VolumeProfile,
  type VolumeProfileGrid,
} from "@ltx-lab/ta";

import type {
  ChartFootprintTypeStyle,
  ChartRowSize,
} from "../types/client/chart";
import type { ChartColor } from "../types/client/color";
import type { SeriesPrimitive } from "./seriesGeometry";
import {
  footprintTimeframes,
  formatProfileVolume,
  intrabarWindow,
  type IntrabarFrame,
  type IntrabarRequest,
  type IntrabarView,
} from "./lowerTimeframes";

/**
 * Volume traded between two prices, split by the taker side: an intrabar (its low-high
 * range, buy = taker buy quantity, sell = taker sell quantity) or the trades at one price.
 */
export type FootprintVolume = {
  low: number;
  high: number;
  buy: number;
  sell: number;
};

/**
 * One gradient band of a cell: 0 (least volume) to 3 (most) (TradingView docs: four colour
 * bands).
 */
export type FootprintShade = 0 | 1 | 2 | 3;

/** One price row of a footprint. */
export type FootprintCell = {
  low: number;
  high: number;
  buy: number;
  sell: number;
  /** Buy volume beats the sell volume of the row below by the imbalance rule. */
  buyImbalance: boolean;
  /** Sell volume beats the buy volume of the row above by the imbalance rule. */
  sellImbalance: boolean;
  buyShade: FootprintShade;
  sellShade: FootprintShade;
  deltaShade: FootprintShade;
  totalShade: FootprintShade;
  inValueArea: boolean;
};

/** Consecutive imbalanced rows on one side (a stacked imbalance). */
export type FootprintZone = { side: "buy" | "sell"; low: number; high: number };

/** Prices of the chart bar a footprint belongs to. */
export type FootprintChartBar = {
  timestamp: number;
  open: number;
  high: number;
  low: number;
  close: number;
};

export type FootprintBar = FootprintChartBar & {
  rowHeight: number;
  /** Rows from the bottom up. */
  cells: FootprintCell[];
  /** Index of the row with the most volume ("the level with the highest volume in the bar"). */
  poc: number | null;
  /** Value area prices (VAL at the bottom, VAH at the top). */
  valueArea: { low: number; high: number } | null;
  buy: number;
  sell: number;
  delta: number;
  total: number;
  /** Sell volume at the bar's high: the auction is unfinished there. */
  unfinishedHigh: boolean;
  /** Buy volume at the bar's low. */
  unfinishedLow: boolean;
  stacked: FootprintZone[];
  /** Where the volumes came from. */
  source: "intrabar" | "ticks";
};

/** Share of a row a price may sit below its border and still belong to the upper row. */
const ROW_EPSILON = 1e-9;

/**
 * The row size in price units: Manual = ticks per row × tick size; Auto = "0.2 *
 * NormalizedATR" of the latest ATR(length) of the chart bars (TradingView docs), the ATR
 * normalised to whole ticks (at least one). `null` without a tick size or bars.
 */
export function footprintRowHeight(
  rowSize: ChartRowSize,
  bars: readonly { high: number; low: number; close: number }[],
  tickSize: number | null
): number | null {
  if (tickSize === null || !(tickSize > 0)) {
    return null;
  }
  switch (rowSize.kind) {
    case "ticks":
      return Math.max(1, Math.round(rowSize.ticksPerRow)) * tickSize;
    case "auto": {
      const atr = new AverageTrueRange(
        Math.max(1, Math.round(rowSize.atrLength))
      );
      let latest: number | null = null;
      for (const bar of bars) {
        const value = atr.next(bar);
        if (Number.isFinite(value)) {
          latest = value;
        }
      }
      return latest === null
        ? null
        : Math.max(1, Math.round((0.2 * latest) / tickSize)) * tickSize;
    }
  }
}

/**
 * Gradient band of `value` between the side's `min` and `max` (TradingView docs: < 0.25,
 * < 0.5, < 0.75, else).
 */
export function footprintShade(
  value: number,
  min: number,
  max: number
): FootprintShade {
  if (max <= min) {
    return value > 0 ? 3 : 0;
  }
  const ratio = (value - min) / (max - min);
  if (ratio < 0.25) {
    return 0;
  }
  if (ratio < 0.5) {
    return 1;
  }
  return ratio < 0.75 ? 2 : 3;
}

function shades(values: readonly number[]): FootprintShade[] {
  const min = Math.min(...values);
  const max = Math.max(...values);
  return values.map((value) => footprintShade(value, min, max));
}

/**
 * Whether `dominant` volume is an imbalance against `other` (TradingView docs): "max (buy, sell) >
 * (imbalance percentage / 100) * min (buy, sell)", and it beats the minimal volume; with
 * "Ignore zeros" a pair with a zero volume is not compared.
 */
function isImbalance(
  dominant: number,
  other: number,
  style: Pick<
    ChartFootprintTypeStyle,
    "imbalance" | "minimalVolume" | "ignoreZeros"
  >
): boolean {
  if (style.ignoreZeros && (dominant === 0 || other === 0)) {
    return false;
  }
  return (
    dominant > (style.imbalance.percent / 100) * other &&
    dominant > Math.max(0, style.minimalVolume)
  );
}

function stackedZones(
  cells: readonly FootprintCell[],
  side: "buy" | "sell",
  count: number
): FootprintZone[] {
  const zones: FootprintZone[] = [];
  let start = -1;
  const close = (end: number) => {
    const first = cells[start];
    const last = cells[end];
    if (
      start >= 0 &&
      end - start + 1 >= count &&
      first !== undefined &&
      last !== undefined
    ) {
      zones.push({ side, low: first.low, high: last.high });
    }
    start = -1;
  };
  cells.forEach((cell, index) => {
    const imbalanced = side === "buy" ? cell.buyImbalance : cell.sellImbalance;
    if (imbalanced) {
      if (start < 0) {
        start = index;
      }
    } else if (start >= 0) {
      close(index - 1);
    }
  });
  if (start >= 0) {
    close(cells.length - 1);
  }
  return zones;
}

/**
 * The footprint of one chart bar from `volumes`, on rows of `rowHeight` that sit on whole
 * multiples of it (so the rows of neighbouring bars line up). A volume range is spread over
 * the rows it covers by overlap (TradingView charting library docs: "in proportion to the
 * price overlap"); a single price goes to its row. `null` without volumes or row size.
 */
export function footprintBar(
  bar: FootprintChartBar,
  volumes: readonly FootprintVolume[],
  rowHeight: number,
  style: ChartFootprintTypeStyle,
  source: "intrabar" | "ticks"
): FootprintBar | null {
  if (volumes.length === 0 || !(rowHeight > 0)) {
    return null;
  }
  let low = bar.low;
  let high = bar.high;
  for (const volume of volumes) {
    low = Math.min(low, volume.low);
    high = Math.max(high, volume.high);
  }
  const bottom = Math.floor(low / rowHeight + ROW_EPSILON) * rowHeight;
  const rowCount = Math.max(
    1,
    Math.floor((high - bottom) / rowHeight + ROW_EPSILON) + 1
  );
  const grid: VolumeProfileGrid = {
    bottom,
    top: bottom + rowCount * rowHeight,
    rowHeight,
    rowCount,
  };
  const profile = new VolumeProfile(grid, "closeAtOrAboveOpen");
  for (const volume of volumes) {
    profile.addVolume(volume.low, volume.high, volume.buy, volume.sell);
  }
  const rows = profile.rows();
  const valueArea = profile.valueArea(style.valueArea.percent);
  const buyShades = shades(rows.map(({ up }) => up));
  const sellShades = shades(rows.map(({ down }) => down));
  const deltaShades = shades(rows.map(({ up, down }) => Math.abs(up - down)));
  const totalShades = shades(rows.map(({ up, down }) => up + down));

  const cells: FootprintCell[] = rows.map((row, index) => {
    const below = rows[index - 1];
    const above = rows[index + 1];
    return {
      low: row.low,
      high: row.high,
      buy: row.up,
      sell: row.down,
      buyImbalance:
        below !== undefined && isImbalance(row.up, below.down, style),
      sellImbalance:
        above !== undefined && isImbalance(row.down, above.up, style),
      buyShade: buyShades[index] ?? 0,
      sellShade: sellShades[index] ?? 0,
      deltaShade: deltaShades[index] ?? 0,
      totalShade: totalShades[index] ?? 0,
      inValueArea:
        valueArea !== undefined &&
        index >= valueArea.low &&
        index <= valueArea.high,
    };
  });

  const buy = cells.reduce((sum, cell) => sum + cell.buy, 0);
  const sell = cells.reduce((sum, cell) => sum + cell.sell, 0);
  const top = cells[cells.length - 1];
  const first = cells[0];
  const count = Math.max(1, Math.round(style.stackedLevels.count));
  const vaLow = valueArea === undefined ? undefined : cells[valueArea.low];
  const vaHigh = valueArea === undefined ? undefined : cells[valueArea.high];

  return {
    timestamp: bar.timestamp,
    open: bar.open,
    high: bar.high,
    low: bar.low,
    close: bar.close,
    rowHeight,
    cells,
    poc: profile.pointOfControl() ?? null,
    valueArea:
      vaLow === undefined || vaHigh === undefined
        ? null
        : { low: vaLow.low, high: vaHigh.high },
    buy,
    sell,
    delta: buy - sell,
    total: buy + sell,
    unfinishedHigh: top !== undefined && top.sell > 0,
    unfinishedLow: first !== undefined && first.buy > 0,
    stacked: [
      ...stackedZones(cells, "buy", count),
      ...stackedZones(cells, "sell", count),
    ],
    source,
  };
}

/** Live trades of one chart bar: buy and sell quantity at each exact price. */
export type FootprintTradeLadder = Map<number, { buy: number; sell: number }>;

/** Adds a trade to its bar's ladder; a buyer-taker trade is a buy. */
export function addFootprintTrade(
  ladders: Map<number, FootprintTradeLadder>,
  barTime: number,
  price: number,
  quantity: number,
  isBuy: boolean
): void {
  const ladder = ladders.get(barTime) ?? new Map();
  const level = ladder.get(price) ?? { buy: 0, sell: 0 };
  ladder.set(price, {
    buy: level.buy + (isBuy ? quantity : 0),
    sell: level.sell + (isBuy ? 0 : quantity),
  });
  ladders.set(barTime, ladder);
}

/** A ladder as footprint volumes: each price with its exact quantities. */
export function footprintTradeVolumes(
  ladder: ReadonlyMap<number, { buy: number; sell: number }>
): FootprintVolume[] {
  return [...ladder.entries()].map(([price, { buy, sell }]) => ({
    low: price,
    high: price,
    buy,
    sell,
  }));
}

/**
 * An intrabar as a footprint volume: its range and the exchange's taker split of the bar
 * (`qty_buy`, `qty_sell` as the chart bar's `buy` and `sell`; `sell` may be signed):
 * the exact split instead of TradingView's estimate from the intrabar direction.
 */
export function intrabarVolume(bar: {
  high: number;
  low: number;
  buy?: number;
  sell?: number;
}): FootprintVolume {
  return {
    low: bar.low,
    high: bar.high,
    buy: bar.buy ?? 0,
    sell: Math.abs(bar.sell ?? 0),
  };
}

/** A level a footprint projects to the right until a later bar trades through it. */
export type FootprintLevel = {
  kind: "stacked_buy" | "stacked_sell" | "unfinished_high" | "unfinished_low";
  /** Time of the bar it starts at. */
  from: number;
  /** Time of the first later bar that crosses it; `null` while none has. */
  to: number | null;
  low: number;
  high: number;
};

/**
 * Stacked imbalance zones and unfinished auction levels, each "projected forward until later
 * prices cross those levels" (TradingView docs): until the first later bar whose range overlaps it.
 * `bars` is the chart's data list (oldest first), `footprints` its bars' footprints by time.
 */
export function footprintLevels(
  bars: readonly { timestamp: number; high: number; low: number }[],
  footprints: ReadonlyMap<number, FootprintBar>,
  style: Pick<ChartFootprintTypeStyle, "stackedLevels" | "unfinishedAuction">
): FootprintLevel[] {
  const levels: FootprintLevel[] = [];
  bars.forEach((bar, index) => {
    const footprint = footprints.get(bar.timestamp);
    if (footprint === undefined) {
      return;
    }
    const starts: Omit<FootprintLevel, "to">[] = [];
    if (style.stackedLevels.visible) {
      for (const zone of footprint.stacked) {
        starts.push({
          kind: zone.side === "buy" ? "stacked_buy" : "stacked_sell",
          from: bar.timestamp,
          low: zone.low,
          high: zone.high,
        });
      }
    }
    if (style.unfinishedAuction) {
      if (footprint.unfinishedHigh) {
        starts.push({
          kind: "unfinished_high",
          from: bar.timestamp,
          low: bar.high,
          high: bar.high,
        });
      }
      if (footprint.unfinishedLow) {
        starts.push({
          kind: "unfinished_low",
          from: bar.timestamp,
          low: bar.low,
          high: bar.low,
        });
      }
    }
    for (const level of starts) {
      let to: number | null = null;
      for (
        let later = index + 1;
        later < bars.length && to === null;
        later += 1
      ) {
        const bar = bars[later];
        if (
          bar !== undefined &&
          bar.low <= level.high &&
          bar.high >= level.low
        ) {
          to = bar.timestamp;
        }
      }
      levels.push({ ...level, to });
    }
  });
  return levels;
}

/**
 * Bar widths of the footprint views (unverified, kept in one table): cells from `cells` px, the
 * compact candle below it, and without the value-area lines below `lines` px ("When zoomed out
 * even further, the VAH/VAL lines are hidden too").
 */
export const FOOTPRINT_BAR_SPACE = { cells: 36, lines: 3 } as const;

/** Opacity of the four gradient bands, and of a cell without the gradient (unverified). */
const SHADE_OPACITY: readonly number[] = [0.2, 0.4, 0.6, 0.85];
const FLAT_OPACITY = 0.5;
/** Smallest cell height and column width in px that hold a value text. */
const TEXT_MIN_HEIGHT = 10;
const TEXT_MIN_WIDTH = 16;
/** Share of the bar width the candle of the cells view takes (unverified). */
const CANDLE_SHARE = 0.12;
/** Height of one summary line in px. */
const SUMMARY_LINE = 14;

function withOpacity(color: ChartColor, factor: number): ChartColor {
  return { ...color, opacity: color.opacity * factor };
}

function shadeColor(
  color: ChartColor,
  shade: FootprintShade,
  gradient: boolean
): ChartColor {
  return withOpacity(
    color,
    gradient ? (SHADE_OPACITY[shade] ?? 1) : FLAT_OPACITY
  );
}

function candleShapes(
  footprint: FootprintChartBar,
  x: number,
  width: number,
  frame: IntrabarFrame,
  style: ChartFootprintTypeStyle
): SeriesPrimitive[] {
  const color = footprint.close >= footprint.open ? style.buy : style.sell;
  const top = frame.toY(Math.max(footprint.open, footprint.close));
  const bottom = frame.toY(Math.min(footprint.open, footprint.close));
  const center = Math.round(x) + 0.5;
  return [
    {
      kind: "polyline",
      points: [
        { x: center, y: frame.toY(footprint.high) },
        { x: center, y: frame.toY(footprint.low) },
      ],
      color,
      width: 1,
      dash: [],
    },
    {
      kind: "rect",
      x: x - width / 2,
      y: top,
      width: Math.max(1, width),
      height: Math.max(1, bottom - top),
      fill: color,
      stroke: null,
    },
  ];
}

function horizontal(
  y: number,
  from: number,
  to: number,
  color: ChartColor,
  dash: number[] = []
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

/** Cell texts and fills of one column of the cells view. */
type Column = {
  left: number;
  width: number;
  value: (cell: FootprintCell) => number;
  fill: (cell: FootprintCell) => ChartColor | null;
  /** Bar-wide largest value, for the Profile display's widths. */
  max: number;
  /** Text colour of an imbalanced cell; `null` when it is not. */
  highlight: (cell: FootprintCell) => ChartColor | null;
  /** Profile cells grow from this side. */
  anchor: "left" | "right";
};

function columns(
  footprint: FootprintBar,
  x: number,
  gapBar: number,
  style: ChartFootprintTypeStyle
): { candleX: number; candleWidth: number; columns: Column[] } {
  const candleWidth = Math.max(1, gapBar * CANDLE_SHARE);
  const left = x - gapBar / 2;
  const imbalanceOn = style.imbalance.visible;
  const buyHighlight = (cell: FootprintCell) =>
    imbalanceOn && cell.buyImbalance ? style.buy : null;
  const sellHighlight = (cell: FootprintCell) =>
    imbalanceOn && cell.sellImbalance ? style.sell : null;
  const maxOf = (value: (cell: FootprintCell) => number) =>
    Math.max(0, ...footprint.cells.map(value));
  const buyValue = (cell: FootprintCell) => cell.buy;
  const sellValue = (cell: FootprintCell) => cell.sell;
  const side = (gapBar - candleWidth) / 2;

  switch (style.type) {
    case "buy_and_sell":
    case "ladder": {
      const ladder = style.type === "ladder";
      return {
        candleX: x,
        candleWidth,
        columns: [
          {
            left,
            width: side,
            value: sellValue,
            fill: (cell) =>
              ladder && cell.sell < cell.buy
                ? null
                : shadeColor(style.sell, cell.sellShade, style.gradient),
            max: maxOf(sellValue),
            highlight: sellHighlight,
            anchor: "right",
          },
          {
            left: x + candleWidth / 2,
            width: side,
            value: buyValue,
            fill: (cell) =>
              ladder && cell.buy < cell.sell
                ? null
                : shadeColor(style.buy, cell.buyShade, style.gradient),
            max: maxOf(buyValue),
            highlight: buyHighlight,
            anchor: "left",
          },
        ],
      };
    }
    case "delta":
    case "total": {
      const delta = style.type === "delta";
      const value = delta
        ? (cell: FootprintCell) => cell.buy - cell.sell
        : (cell: FootprintCell) => cell.buy + cell.sell;
      return {
        candleX: left + candleWidth / 2 + 1,
        candleWidth,
        columns: [
          {
            left: left + candleWidth + 2,
            width: Math.max(1, gapBar - candleWidth - 2),
            value,
            fill: (cell) =>
              shadeColor(
                cell.buy >= cell.sell ? style.buy : style.sell,
                delta ? cell.deltaShade : cell.totalShade,
                style.gradient
              ),
            max: maxOf((cell) => Math.abs(value(cell))),
            highlight: (cell) => buyHighlight(cell) ?? sellHighlight(cell),
            anchor: "left",
          },
        ],
      };
    }
  }
}

function cellShapes(
  footprint: FootprintBar,
  x: number,
  frame: IntrabarFrame,
  style: ChartFootprintTypeStyle,
  textColor: ChartColor
): SeriesPrimitive[] {
  const layout = columns(footprint, x, frame.gapBar, style);
  const shapes: SeriesPrimitive[] = candleShapes(
    footprint,
    layout.candleX,
    layout.candleWidth,
    frame,
    style
  );
  const visibleCells = footprint.cells.filter(
    (cell) => !(style.ignoreZeros && cell.buy === 0 && cell.sell === 0)
  );
  for (const column of layout.columns) {
    for (const cell of visibleCells) {
      const top = frame.toY(cell.high);
      const height = Math.max(1, frame.toY(cell.low) - top);
      const value = column.value(cell);
      const width =
        style.display === "profile" && column.max > 0
          ? Math.max(1, (column.width * Math.abs(value)) / column.max)
          : column.width;
      const left =
        column.anchor === "right"
          ? column.left + column.width - width
          : column.left;
      const fill = column.fill(cell);
      const highlight = column.highlight(cell);
      shapes.push({
        kind: "rect",
        x: left,
        y: top,
        width,
        height,
        fill,
        stroke: highlight,
      });
      if (
        height >= TEXT_MIN_HEIGHT &&
        column.width >= TEXT_MIN_WIDTH &&
        value !== 0
      ) {
        shapes.push({
          kind: "text",
          x: column.left + column.width / 2,
          y: top + height / 2 + 5,
          text: formatProfileVolume(value),
          color: highlight ?? textColor,
          baseline: "bottom",
        });
      }
    }
  }
  const poc =
    footprint.poc === null ? undefined : footprint.cells[footprint.poc];
  if (style.poc && poc !== undefined) {
    const top = frame.toY(poc.high);
    shapes.push({
      kind: "rect",
      x: x - frame.gapBar / 2,
      y: top,
      width: frame.gapBar,
      height: Math.max(1, frame.toY(poc.low) - top),
      fill: null,
      stroke: style.pocColor,
    });
  }
  return shapes;
}

function valueAreaShapes(
  footprint: FootprintBar,
  x: number,
  frame: IntrabarFrame,
  style: ChartFootprintTypeStyle
): SeriesPrimitive[] {
  if (!style.valueArea.visible || footprint.valueArea === null) {
    return [];
  }
  const from = x - frame.gapBar / 2;
  const to = x + frame.gapBar / 2;
  const color = withOpacity(style.pocColor, 0.7);
  return [
    horizontal(frame.toY(footprint.valueArea.high), from, to, color, [3, 2]),
    horizontal(frame.toY(footprint.valueArea.low), from, to, color, [3, 2]),
  ];
}

function summaryShapes(
  footprint: FootprintBar,
  x: number,
  frame: IntrabarFrame,
  textColor: ChartColor
): SeriesPrimitive[] {
  const y = frame.toY(footprint.low) + 4;
  return [
    {
      kind: "text",
      x,
      y,
      text: formatProfileVolume(footprint.total),
      color: textColor,
      baseline: "top",
    },
    {
      kind: "text",
      x,
      y: y + SUMMARY_LINE,
      text: formatProfileVolume(footprint.delta),
      color: textColor,
      baseline: "top",
    },
  ];
}

function levelShapes(
  levels: readonly FootprintLevel[],
  frame: IntrabarFrame,
  style: ChartFootprintTypeStyle
): SeriesPrimitive[] {
  return levels.flatMap((level): SeriesPrimitive[] => {
    const from = frame.timeToX(level.from) + frame.halfGapBar;
    const to = level.to === null ? frame.width : frame.timeToX(level.to);
    if (to <= from || to < 0 || from > frame.width) {
      return [];
    }
    switch (level.kind) {
      case "stacked_buy":
      case "stacked_sell": {
        const color = level.kind === "stacked_buy" ? style.buy : style.sell;
        const top = frame.toY(level.high);
        return [
          {
            kind: "rect",
            x: from,
            y: top,
            width: to - from,
            height: Math.max(1, frame.toY(level.low) - top),
            fill: withOpacity(color, 0.25),
            stroke: null,
          },
        ];
      }
      case "unfinished_high":
      case "unfinished_low":
        return [
          horizontal(
            Math.round(frame.toY(level.low)) + 0.5,
            from,
            to,
            level.kind === "unfinished_high" ? style.sell : style.buy
          ),
        ];
    }
  });
}

/**
 * The shapes of the footprint over `frame`: cells (sell left and buy right of a thin candle,
 * or one delta or total column right of it; equal widths for Cluster, widths by volume for
 * Profile; gradient bands; imbalanced cells outlined in their side's colour; the POC row
 * outlined), the value area lines and the summary box; on narrow bars the compact candle
 * with its POC tick. Stacked zones and unfinished levels are drawn in every view. A bar
 * without a footprint (its intrabars are loading) is drawn as a candle.
 */
export function footprintGeometry(
  frame: IntrabarFrame,
  footprints: ReadonlyMap<number, FootprintBar>,
  levels: readonly FootprintLevel[],
  style: ChartFootprintTypeStyle,
  textColor: ChartColor
): SeriesPrimitive[] {
  const shapes: SeriesPrimitive[] = levelShapes(levels, frame, style);
  const cellsView = frame.gapBar >= FOOTPRINT_BAR_SPACE.cells;
  for (const bar of frame.bars) {
    const footprint = footprints.get(bar.timestamp);
    if (footprint === undefined) {
      shapes.push(...candleShapes(bar, bar.x, frame.gapBar, frame, style));
      continue;
    }
    if (cellsView) {
      shapes.push(...cellShapes(footprint, bar.x, frame, style, textColor));
    } else {
      shapes.push(
        ...candleShapes(footprint, bar.x, frame.gapBar, frame, style)
      );
      const poc =
        footprint.poc === null ? undefined : footprint.cells[footprint.poc];
      if (style.poc && poc !== undefined) {
        shapes.push(
          horizontal(
            frame.toY((poc.low + poc.high) / 2),
            bar.x - frame.halfGapBar,
            bar.x + frame.halfGapBar,
            style.pocColor
          )
        );
      }
    }
    if (frame.gapBar >= FOOTPRINT_BAR_SPACE.lines) {
      shapes.push(...valueAreaShapes(footprint, bar.x, frame, style));
    }
    if (style.summaryInfo && cellsView) {
      shapes.push(...summaryShapes(footprint, bar.x, frame, textColor));
    }
  }
  return shapes;
}

/**
 * The intrabars the footprint needs: TradingView's timeframe sequence over the visible bars
 * plus one screen on each side.
 */
export function footprintIntrabarRequest(
  view: IntrabarView,
  supported: readonly number[]
): IntrabarRequest | null {
  const window = intrabarWindow(view);
  return window === null
    ? null
    : { timeframes: footprintTimeframes(view.timeframe, supported), ...window };
}
