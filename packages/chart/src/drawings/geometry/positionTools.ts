import type { Coordinate, Point } from "klinecharts";

import type { ChartColor } from "../../types/client/color";
import type { DrawingPrimitive } from "../figures";
import type { DrawingFill, PositionTool, RiskRewardProperties } from "../types";
import type { PaneBox, TextMeasure } from "./lines";
import { textBoxPrimitives, type TextBoxPlacement } from "./measurers";

// ---------------------------------------------------------------------------------------------
// Long and short position: sizing (formulas from the TradingView docs)
// ---------------------------------------------------------------------------------------------

/**
 * Value of a price move of 1 for one unit: the symbol API exposes no contract multiplier, so
 * the position tools count with 1.
 */
export const POSITION_POINT_VALUE = 1;

/** The three prices of a position: entry, profit level and stop level. */
export type PositionLevels = { entry: number; profit: number; stop: number };

type PositionInputs = RiskRewardProperties["inputs"];

/**
 * The money at risk (TradingView docs): Account size × Risk / 100 with the risk in percents,
 * the Risk itself with the risk in money.
 */
export function positionRiskAmount(inputs: PositionInputs): number {
  switch (inputs.riskDisplayMode) {
    case "percents":
      return (inputs.accountSize * inputs.risk) / 100;
    case "money":
      return inputs.risk;
  }
}

/** The quantity of a position and the two limits it is the smaller of. */
export type PositionQuantity = {
  qty: number;
  /** RiskSize / (|Entry − Stop| · PointValue) / LotSize; infinite at a zero stop distance. */
  byRisk: number;
  /** Account · Leverage / (Entry · PointValue) / LotSize; `null` without a leverage. */
  byLeverage: number | null;
};

/**
 * Qty = min(QtyRisk, QtyLvg) (TradingView docs): the quantity that loses the risk at the
 * stop, capped by what the account buys with the leverage. "Qty precision" rounds it down to
 * that many decimals (unverified: down, so the loss at the stop stays within the risk); 0
 * when neither limit gives a finite quantity.
 */
export function positionQuantity(
  levels: PositionLevels,
  inputs: PositionInputs
): PositionQuantity {
  const distance = Math.abs(levels.entry - levels.stop) * POSITION_POINT_VALUE;
  const byRisk =
    distance > 0
      ? positionRiskAmount(inputs) / distance / inputs.lotSize
      : Number.POSITIVE_INFINITY;
  const byLeverage =
    inputs.leverage === null
      ? null
      : levels.entry > 0
        ? (inputs.accountSize * inputs.leverage) /
          (levels.entry * POSITION_POINT_VALUE) /
          inputs.lotSize
        : Number.POSITIVE_INFINITY;
  const capped = Math.min(byRisk, byLeverage ?? Number.POSITIVE_INFINITY);
  const finite = Number.isFinite(capped) ? Math.max(0, capped) : 0;
  return {
    qty: roundQty(finite, inputs.qtyPrecision),
    byRisk,
    byLeverage,
  };
}

/** Rounding slack of the quantity, so 0.3 / 0.1 rounds down to 3 and not 2.99… */
const QTY_ROUNDING = 1e-9;

function roundQty(qty: number, precision: number | null): number {
  if (precision === null) {
    return qty;
  }
  const scale = 10 ** precision;
  return Math.floor(qty * scale + QTY_ROUNDING) / scale;
}

/** Signed price move in the position's favour (long: up, short: down). */
function favourable(tool: PositionTool, from: number, to: number): number {
  switch (tool) {
    case "longPosition":
      return to - from;
    case "shortPosition":
      return from - to;
  }
}

/** The P&L of closing the position of `qty` at `exit`: (exit − entry) · Qty · LotSize · PV. */
export function positionPnl(
  tool: PositionTool,
  entry: number,
  exit: number,
  qty: number,
  lotSize: number
): number {
  return favourable(tool, entry, exit) * qty * lotSize * POSITION_POINT_VALUE;
}

/** The stats of the target and stop labels and the centre label's ratio. */
export type PositionStats = {
  qty: number;
  riskAmount: number;
  /** Price distance (absolute), percent of the entry and ticks (`null` without a tick). */
  profitChange: number;
  profitPercent: number | null;
  profitTicks: number | null;
  /** P&L at the profit level, and the account balance after it. */
  profitAmount: number;
  profitBalance: number;
  stopChange: number;
  stopPercent: number | null;
  stopTicks: number | null;
  /** Loss at the stop level (positive for a stop on the losing side), and the balance after. */
  stopAmount: number;
  stopBalance: number;
  /** |Profit − Entry| / |Entry − Stop|; `null` at a zero stop distance. */
  riskReward: number | null;
};

export function positionStats(
  tool: PositionTool,
  levels: PositionLevels,
  inputs: PositionInputs,
  tickSize: number | null
): PositionStats {
  const { qty } = positionQuantity(levels, inputs);
  const profitChange = Math.abs(levels.profit - levels.entry);
  const stopChange = Math.abs(levels.entry - levels.stop);
  const percent = (change: number) =>
    levels.entry === 0 ? null : (change / Math.abs(levels.entry)) * 100;
  const ticks = (change: number) =>
    tickSize === null || tickSize <= 0 ? null : Math.round(change / tickSize);
  const profitAmount = positionPnl(
    tool,
    levels.entry,
    levels.profit,
    qty,
    inputs.lotSize
  );
  const stopAmount = -positionPnl(
    tool,
    levels.entry,
    levels.stop,
    qty,
    inputs.lotSize
  );
  return {
    qty,
    riskAmount: positionRiskAmount(inputs),
    profitChange,
    profitPercent: percent(profitChange),
    profitTicks: ticks(profitChange),
    profitAmount,
    profitBalance: inputs.accountSize + profitAmount,
    stopChange,
    stopPercent: percent(stopChange),
    stopTicks: ticks(stopChange),
    stopAmount,
    stopBalance: inputs.accountSize - stopAmount,
    riskReward: stopChange > 0 ? profitChange / stopChange : null,
  };
}

// ---------------------------------------------------------------------------------------------
// Long and short position: the walk over the bars
// ---------------------------------------------------------------------------------------------

/** A bar the position walks (a klinecharts `KLineData` fits it). */
export type PositionBar = {
  timestamp: number;
  high: number;
  low: number;
  close: number;
};

/** Which level a bar touches first; `null` for neither. */
export type PositionTouch = "profit" | "stop" | null;

/**
 * The level one bar touches. A bar that reaches both levels counts as the stop (unverified:
 * one bar does not tell which price came first; the stop is the cautious answer); this is the
 * one place to change.
 */
export function firstTouch(
  tool: PositionTool,
  levels: PositionLevels,
  bar: PositionBar
): PositionTouch {
  const profit =
    tool === "longPosition"
      ? bar.high >= levels.profit
      : bar.low <= levels.profit;
  const stop =
    tool === "longPosition" ? bar.low <= levels.stop : bar.high >= levels.stop;
  if (stop) {
    return "stop";
  }
  return profit ? "profit" : null;
}

/**
 * How the position ends on the chart's bars: closed at the first level a bar touches, or
 * open at the last bar's close (`price` `null` while no bar is past the entry).
 */
export type PositionOutcome =
  | { kind: "profit" | "stop"; price: number; timestamp: number }
  | { kind: "open"; price: number | null; timestamp: number | null };

/**
 * The walk of the bars after the entry bar up to the end time (TradingView docs): "the first
 * touch of profit or stop closes it". The entry bar itself is not walked (unverified): the
 * position opens at its price. `bars` are oldest first.
 */
export function positionOutcome(
  tool: PositionTool,
  levels: PositionLevels,
  bars: readonly PositionBar[],
  entryTime: number,
  endTime: number
): PositionOutcome {
  let last: PositionBar | null = null;
  for (const bar of bars) {
    if (bar.timestamp <= entryTime) {
      continue;
    }
    if (bar.timestamp > endTime) {
      break;
    }
    const touch = firstTouch(tool, levels, bar);
    if (touch !== null) {
      return {
        kind: touch,
        price: touch === "profit" ? levels.profit : levels.stop,
        timestamp: bar.timestamp,
      };
    }
    last = bar;
  }
  return last === null
    ? { kind: "open", price: null, timestamp: null }
    : { kind: "open", price: last.close, timestamp: last.timestamp };
}

// ---------------------------------------------------------------------------------------------
// Long and short position: labels
// ---------------------------------------------------------------------------------------------

/** The rows of the three labels. */
export type PositionLabels = {
  target: string[];
  stop: string[];
  center: string[];
};

/** A money amount or a ratio as the labels print it (unverified). */
function amountText(value: number): string {
  return value.toFixed(2);
}

/** A quantity: the "Qty precision" decimals, else up to 4 without trailing zeros (unverified). */
export function qtyText(qty: number, precision: number | null): string {
  if (precision !== null) {
    return qty.toFixed(precision);
  }
  const text = qty.toFixed(4);
  return text.includes(".") ? text.replace(/\.?0+$/, "") : text;
}

function levelRow(
  name: string,
  change: number,
  percent: number | null,
  ticks: number | null,
  amount: number,
  formatPrice: (price: number) => string,
  compact: boolean
): string {
  const move = [
    formatPrice(change),
    percent === null ? "" : `(${percent.toFixed(2)}%)`,
    compact || ticks === null ? "" : String(ticks),
  ]
    .filter((part) => part !== "")
    .join(" ");
  return compact
    ? `${move}, ${amountText(amount)}`
    : `${name}: ${move}, Amount: ${amountText(amount)}`;
}

/**
 * The labels of a position (formats unverified): "Target: 5.00 (5.00%) 500, Amount: 50.00"
 * above the profit area, "Stop: …" past the stop area, and in the middle "Open P&L: …, Qty: …"
 * (or "Closed P&L" once a level was touched, with the balance after it) and "Risk/Reward
 * Ratio: …". Compact stats leave out the names, the ticks and the balance.
 */
export function positionLabels(
  stats: PositionStats,
  outcome: PositionOutcome,
  pnl: number,
  accountSize: number,
  inputs: { qtyPrecision: number | null; compact: boolean },
  formatPrice: (price: number) => string
): PositionLabels {
  const { compact } = inputs;
  const closed = outcome.kind !== "open";
  const ratio = stats.riskReward === null ? "—" : amountText(stats.riskReward);
  const qty = qtyText(stats.qty, inputs.qtyPrecision);
  const center = compact
    ? [`${amountText(pnl)}, ${qty}`, ratio]
    : [
        `${closed ? "Closed" : "Open"} P&L: ${amountText(pnl)}, Qty: ${qty}`,
        `Risk/Reward Ratio: ${ratio}`,
        ...(closed ? [`Balance: ${amountText(accountSize + pnl)}`] : []),
      ];
  return {
    target: [
      levelRow(
        "Target",
        stats.profitChange,
        stats.profitPercent,
        stats.profitTicks,
        stats.profitAmount,
        formatPrice,
        compact
      ),
    ],
    stop: [
      levelRow(
        "Stop",
        stats.stopChange,
        stats.stopPercent,
        stats.stopTicks,
        stats.stopAmount,
        formatPrice,
        compact
      ),
    ],
    center,
  };
}

// ---------------------------------------------------------------------------------------------
// Long and short position: geometry
// ---------------------------------------------------------------------------------------------

export type PositionGeometryInput = {
  properties: RiskRewardProperties;
  /** Pixels of the entry, of the profit level at the end time and of the stop level there. */
  entry: Coordinate;
  profit: Coordinate;
  stop: Coordinate;
  /** Pixel of the close (a touched level, or the last bar's close); `null` before any bar. */
  exit: Coordinate | null;
  outcome: PositionOutcome["kind"];
  /** The label rows; `null` while the stats are hidden. */
  labels: PositionLabels | null;
  box: PaneBox;
  measure: TextMeasure;
};

/** The opaque colour of a fill, for its label background. */
function labelFill(fill: DrawingFill): DrawingFill {
  return { visible: true, color: { ...fill.color, opacity: 1 } };
}

/** The opaque colour of the centre label: the touched level's, else the stroke's. */
function centerColor(
  properties: RiskRewardProperties,
  outcome: PositionOutcome["kind"]
): ChartColor {
  switch (outcome) {
    case "profit":
      return { ...properties.profitFill.color, opacity: 1 };
    case "stop":
      return { ...properties.stopFill.color, opacity: 1 };
    case "open":
      return properties.stroke.color;
  }
}

function zone(
  key: string,
  left: number,
  right: number,
  entryY: number,
  levelY: number,
  fill: DrawingFill,
  properties: RiskRewardProperties
): DrawingPrimitive {
  return {
    kind: "polygon",
    key,
    points: [
      { x: left, y: entryY },
      { x: right, y: entryY },
      { x: right, y: levelY },
      { x: left, y: levelY },
    ],
    fill: fill.visible ? fill : null,
    border: properties.drawBorder ? properties.stroke : null,
    events: true,
  };
}

/** Where a level's label goes: past the level's edge, away from the entry. */
function levelPlacement(entryY: number, levelY: number): TextBoxPlacement {
  return levelY <= entryY ? "above" : "below";
}

/**
 * A long or short position (TradingView docs): the profit area from the entry to the profit
 * level and the stop area to the stop level, both from the entry time to the end time; the
 * entry line; a dashed line from the entry to the close once the bars reach past the entry; and
 * the labels (target past the profit edge, stop past the stop edge, P&L in the middle).
 */
export function positionPrimitives(
  input: PositionGeometryInput
): DrawingPrimitive[] {
  const { properties, entry, profit, stop, box, measure } = input;
  const left = Math.min(entry.x, profit.x);
  const right = Math.max(entry.x, profit.x);
  const primitives: DrawingPrimitive[] = [
    zone(
      "profit",
      left,
      right,
      entry.y,
      profit.y,
      properties.profitFill,
      properties
    ),
    zone("stop", left, right, entry.y, stop.y, properties.stopFill, properties),
    {
      kind: "segment",
      key: "entry",
      from: { x: left, y: entry.y },
      to: { x: right, y: entry.y },
      stroke: properties.stroke,
      events: true,
    },
  ];
  if (input.exit !== null) {
    primitives.push({
      kind: "segment",
      key: "trade",
      from: { ...entry },
      to: { ...input.exit },
      stroke: { ...properties.stroke, style: "dashed" },
      events: false,
    });
  }
  const labels = input.labels;
  if (labels === null) {
    return primitives;
  }
  const middle = (left + right) / 2;
  const text = (
    key: string,
    rows: readonly string[],
    at: Coordinate,
    placement: TextBoxPlacement,
    background: DrawingFill
  ) =>
    textBoxPrimitives({
      key,
      rows,
      at,
      placement,
      style: properties.textStyle,
      background: properties.fillLabelBackground ? background : null,
      border: null,
      box,
      measure,
    });
  return [
    ...primitives,
    ...text(
      "label:target",
      labels.target,
      { x: middle, y: profit.y },
      levelPlacement(entry.y, profit.y),
      labelFill(properties.profitFill)
    ),
    ...text(
      "label:stop",
      labels.stop,
      { x: middle, y: stop.y },
      levelPlacement(entry.y, stop.y),
      labelFill(properties.stopFill)
    ),
    ...text(
      "label:center",
      labels.center,
      { x: middle, y: entry.y },
      "middle",
      {
        visible: true,
        color: centerColor(properties, input.outcome),
      }
    ),
  ];
}

// ---------------------------------------------------------------------------------------------
// Long and short position: one-click placement
// ---------------------------------------------------------------------------------------------

/**
 * The size of a position placed with one click (unverified: TradingView's defaults
 * are not documented): it ends `bars` bars after the entry, with the profit and the stop level
 * `priceShare` of the pane's visible price span away from the entry (risk/reward 1).
 */
export const POSITION_PLACEMENT = { bars: 20, priceShare: 0.1 } as const;

/** What a one-click placement reads from the chart: bar times and the visible price span. */
export type PositionPlacementScale = {
  /** Time of the bar at `dataIndex` (extrapolated past the bars); `null` without bars. */
  timeAt: (dataIndex: number) => number | null;
  /** Prices from the bottom to the top of the pane. */
  priceSpan: number;
};

/**
 * A placement scale from the chart's bars (oldest first), one bar (ms; `null` when unknown, so
 * no time past the bars) and the prices from the bottom to the top of the pane: a bar index
 * past the bars counts on by whole bars.
 */
export function positionPlacementScale(
  bars: readonly { timestamp: number }[],
  barMs: number | null,
  priceSpan: number
): PositionPlacementScale {
  return {
    timeAt: (index) => {
      const bar = bars[index];
      if (bar !== undefined) {
        return bar.timestamp;
      }
      const first = bars[0];
      const last = bars[bars.length - 1];
      if (first === undefined || last === undefined || barMs === null) {
        return null;
      }
      return index < 0
        ? first.timestamp + index * barMs
        : last.timestamp + (index - (bars.length - 1)) * barMs;
    },
    priceSpan,
  };
}

/**
 * The three points of a position placed at `entry` (a pointer point with its bar index):
 * the entry, the profit level and the stop level at the end time. `null` when the entry has
 * no bar index or price, or the end time is unknown.
 */
export function placedPositionPoints(
  tool: PositionTool,
  entry: Partial<Point>,
  scale: PositionPlacementScale
): Array<Partial<Point>> | null {
  const { dataIndex, value, timestamp } = entry;
  if (dataIndex === undefined || value === undefined) {
    return null;
  }
  const endIndex = Math.round(dataIndex) + POSITION_PLACEMENT.bars;
  const endTime = scale.timeAt(endIndex);
  if (endTime === null) {
    return null;
  }
  const span = scale.priceSpan * POSITION_PLACEMENT.priceShare;
  const distance = span > 0 ? span : Math.abs(value) * 0.01;
  const up = value + distance;
  const down = value - distance;
  const [profit, stop] = tool === "longPosition" ? [up, down] : [down, up];
  return [
    { dataIndex, value, ...(timestamp === undefined ? {} : { timestamp }) },
    { dataIndex: endIndex, timestamp: endTime, value: profit },
    { dataIndex: endIndex, timestamp: endTime, value: stop },
  ];
}

/**
 * A dragged profit or stop point carries the end time to the other one (the two levels
 * share the end time); the entry moves alone.
 */
export function shareEndTime(
  points: Array<Partial<Point>>,
  movedIndex: number
): void {
  const moved = points[movedIndex];
  const otherIndex = movedIndex === 1 ? 2 : movedIndex === 2 ? 1 : null;
  const other = otherIndex === null ? undefined : points[otherIndex];
  if (moved === undefined || other === undefined) {
    return;
  }
  if (moved.timestamp !== undefined) {
    other.timestamp = moved.timestamp;
  }
  if (moved.dataIndex !== undefined) {
    other.dataIndex = moved.dataIndex;
  }
}
