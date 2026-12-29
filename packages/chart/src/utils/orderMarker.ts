import { OrderSide } from "../types/client/direction";
import {
  clearOfLegend,
  topBelowLegend,
  type LabelSize,
  type PaneBox,
  type PlacedLabel,
} from "../legend/legendArea";

/** A canvas point (y grows downwards). */
export type OrderMarkerPoint = { x: number; y: number };

/** Triangle size: half the base width and the tip-to-base height, in px. */
export type OrderMarkerSize = { halfWidth: number; height: number };

export type OrderMarker = {
  /** Tip, left base corner, right base corner. */
  points: [OrderMarkerPoint, OrderMarkerPoint, OrderMarkerPoint];
  /** y of the base: below the price for a buy, above it for a sell. */
  baseY: number;
};

/** +1 (down the canvas) for a buy, -1 (up) for a sell: the side the base is on. */
function baseDirection(side: OrderSide): number {
  return side === OrderSide.BUY ? 1 : -1;
}

/**
 * Triangle marking an order at its price point `(x, y)`: the tip is the price,
 * a buy points up from it (base below), a sell points down from it (base above).
 */
export function orderMarker(
  side: OrderSide,
  x: number,
  y: number,
  size: OrderMarkerSize
): OrderMarker {
  const baseY = y + baseDirection(side) * size.height;
  return {
    points: [
      { x, y },
      { x: x - size.halfWidth, y: baseY },
      { x: x + size.halfWidth, y: baseY },
    ],
    baseY,
  };
}

/** y of a label `gap` px beyond the marker's base, away from the price. */
export function orderMarkerLabelY(
  side: OrderSide,
  marker: OrderMarker,
  gap: number
): number {
  return marker.baseY + baseDirection(side) * gap;
}

/** The pane a marker is drawn in: its drawing area's size, px. */
export type OrderMarkerPane = { width: number; height: number };

/** A marker's label as it is drawn: the centre of its text box, and the box it takes. */
export type PlacedOrderMarkerLabel = OrderMarkerPoint & PlacedLabel;

/** `value` kept within `min` to `max`; `min` when `max` is below it. */
function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/**
 * Where the label of a marker is drawn, centred on the point it gets: a text box of `size`
 * (padding included) in `pane`, with the price pane legend's texts and icons `legend` (pane
 * pixels; the HTML legend covers the canvas). A marker whose tip is in the pane gets a label
 * that is whole in the pane: centred on the marker, moved sideways just enough to keep it in
 * the pane (its start stays in view when it is wider than the pane), and placed
 * 1. `gap` px beyond the base (`orderMarkerLabelY`) when it is in the pane and clear of the
 *    legend;
 * 2. else `gap` px beyond the tip, on the price's other side, when that is in the pane and
 *    clear;
 * 3. else beyond the base, kept in the pane and moved down under the legend texts it would
 *    touch, when it still fits above the pane's bottom; else only kept in the pane.
 * A marker whose tip is outside the pane keeps its label centred `gap` px beyond its base.
 */
export function placeOrderMarkerLabel(
  side: OrderSide,
  marker: OrderMarker,
  gap: number,
  size: LabelSize,
  pane: OrderMarkerPane,
  legend: readonly PaneBox[]
): PlacedOrderMarkerLabel {
  const [tip] = marker.points;
  const halfWidth = size.width / 2;
  const halfHeight = size.height / 2;
  const tipInPane =
    tip.x >= 0 && tip.x <= pane.width && tip.y >= 0 && tip.y <= pane.height;
  const x = tipInPane ? clamp(tip.x, halfWidth, pane.width - halfWidth) : tip.x;
  const at = (y: number): PlacedOrderMarkerLabel => ({
    x,
    y,
    box: {
      left: x - halfWidth,
      top: y - halfHeight,
      right: x + halfWidth,
      bottom: y + halfHeight,
    },
  });
  const beyondBase = at(orderMarkerLabelY(side, marker, gap));
  if (!tipInPane) {
    return beyondBase;
  }
  const free = ({ box }: PlacedOrderMarkerLabel) =>
    box.top >= 0 && box.bottom <= pane.height && clearOfLegend(box, legend);
  if (free(beyondBase)) {
    return beyondBase;
  }
  const beyondTip = at(tip.y - baseDirection(side) * gap);
  if (free(beyondTip)) {
    return beyondTip;
  }
  const inPane = at(clamp(beyondBase.y, halfHeight, pane.height - halfHeight));
  const top = topBelowLegend(inPane.box, legend, pane.height);
  return top === null ? inPane : at(top + halfHeight);
}
