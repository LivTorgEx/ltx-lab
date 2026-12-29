// The rows of the trading lines on a chart's panes (open order lines, position lines and alert
// lines, each with its label and buttons), for the navigation buttons at the bottom centre of
// the price pane (`NavigationButtons`). The buttons are HTML over the canvas, so over a line
// they would take the clicks of its cancel button, label and handle. Each line's overlay
// records its row on every draw (`setTradingRow`), and the buttons move up clear of the rows
// they would cover (`navigationButtonsLift`). They keep clear of the price pane's legend and
// pane buttons in the same way (`legend/legendArea.ts`, `legendCovers`): a pane too short for
// them under its legend, such as a collapsed one, has no room for them.

import type { Chart } from "klinecharts";

import type { PaneBox } from "../legend/legendArea";

/** The space the navigation buttons keep below the pane's bottom edge, px. */
export const NAVIGATION_BUTTONS_GAP = 8;

/** The space the navigation buttons keep from a trading line's row and from the legend, px. */
export const TRADING_ROW_CLEARANCE = 2;

/** The size of a box, px. */
export type BoxSize = { width: number; height: number };

/** A trading line's row: the pane it is drawn on and the box it takes there. */
type TradingRow = { paneId: string; box: PaneBox };

type RowArea = {
  rows: Map<string, TradingRow>;
  listeners: Set<() => void>;
};

/** The rows of each chart; a chart is only a key here. */
type RowAreaChart = Pick<Chart, "id">;

const AREAS = new WeakMap<RowAreaChart, RowArea>();

function areaOf(chart: RowAreaChart): RowArea {
  const known = AREAS.get(chart);
  if (known !== undefined) {
    return known;
  }
  const area: RowArea = { rows: new Map(), listeners: new Set() };
  AREAS.set(chart, area);
  return area;
}

function sameBox(a: PaneBox, b: PaneBox): boolean {
  return (
    a.left === b.left &&
    a.top === b.top &&
    a.right === b.right &&
    a.bottom === b.bottom
  );
}

/** Whether `box` comes closer than `TRADING_ROW_CLEARANCE` to `row`. */
function touchesRow(box: PaneBox, row: PaneBox): boolean {
  return (
    box.left < row.right + TRADING_ROW_CLEARANCE &&
    row.left - TRADING_ROW_CLEARANCE < box.right &&
    box.top < row.bottom + TRADING_ROW_CLEARANCE &&
    row.top - TRADING_ROW_CLEARANCE < box.bottom
  );
}

/** The row of a trading line on pixel row `y`: from `left` to `right`, `height` px tall. */
export function tradingRowBox(
  left: number,
  right: number,
  y: number,
  height: number
): PaneBox {
  return { left, top: y - height / 2, right, bottom: y + height / 2 };
}

/**
 * Records the row the trading line `overlay` took in its last draw, in its pane's pixels;
 * `null` when it draws no line (a filled order's marker) or is removed. A changed row tells
 * the chart's subscribers (`subscribeTradingRows`).
 */
export function setTradingRow(
  chart: RowAreaChart,
  overlay: { id: string; paneId: string },
  box: PaneBox | null
): void {
  const area = areaOf(chart);
  const known = area.rows.get(overlay.id);
  if (box === null) {
    if (known === undefined) {
      return;
    }
    area.rows.delete(overlay.id);
  } else {
    if (
      known !== undefined &&
      known.paneId === overlay.paneId &&
      sameBox(known.box, box)
    ) {
      return;
    }
    area.rows.set(overlay.id, { paneId: overlay.paneId, box });
  }
  area.listeners.forEach((listener) => listener());
}

/** The rows of the trading lines drawn on the pane `paneId` of `chart`. */
export function tradingRows(
  chart: RowAreaChart,
  paneId: string
): readonly PaneBox[] {
  return Array.from(areaOf(chart).rows.values()).flatMap((row) =>
    row.paneId === paneId ? [row.box] : []
  );
}

/** Calls `listener` whenever a trading line's row of `chart` changes. Returns the unsubscribe. */
export function subscribeTradingRows(
  chart: RowAreaChart,
  listener: () => void
): () => void {
  const { listeners } = areaOf(chart);
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * How far the navigation buttons (`buttons`) move up from their place at the bottom centre of
 * `pane` (`NAVIGATION_BUTTONS_GAP` above its bottom edge) to keep clear of `boxes`, in the
 * pane's pixels (the trading lines' rows and the price legend's covers): 0 while they cover
 * none, else just above each box they would cover. `null` when they would then leave the pane
 * at its top: there is no room for them (the legend at the pane's top is in their way).
 */
export function navigationButtonsLift(
  pane: BoxSize,
  buttons: BoxSize,
  boxes: readonly PaneBox[]
): number | null {
  const start = pane.height - NAVIGATION_BUTTONS_GAP;
  const left = (pane.width - buttons.width) / 2;
  let bottom = start;
  // Each move ends above the box it touched, so no box is touched twice.
  for (;;) {
    const box: PaneBox = {
      left,
      top: bottom - buttons.height,
      right: left + buttons.width,
      bottom,
    };
    const touched = boxes.find((other) => touchesRow(box, other));
    if (touched === undefined) {
      break;
    }
    bottom = touched.top - TRADING_ROW_CLEARANCE;
  }
  return bottom - buttons.height >= 0 ? start - bottom : null;
}
