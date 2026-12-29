import { registerOverlay, type OverlayEvent } from "klinecharts";

import { formatBigNumber } from "../utils/number";
import type { MarketDecisionOrderBookLevel } from "../types/client/marketDecision";

/** Name of the order book line overlay (`components/orderBookSync.ts`). */
export const ORDER_BOOK_LINE_OVERLAY = "orderBookLine";

/**
 * What `KLineChartOrderBook` gives an order book line (its `extendData`): its side, and the
 * label of every order book line of the chart by overlay id, of which a line draws its own. So
 * one update of the lines' group gives every line its new label.
 */
export type OrderBookLineData = {
  side: "ask" | "bid";
  labels: Readonly<Partial<Record<string, string>>>;
};

/**
 * The amount label of an order book level: its amount, its total amount and its filled amount,
 * and nothing else (the spread has its own block, `overlays/orderBookSpread.ts`).
 */
export function orderBookLabelText({
  price,
  quantity,
  total_amount,
  filled,
}: Pick<
  MarketDecisionOrderBookLevel,
  "price" | "quantity" | "total_amount" | "filled"
>): string {
  const amount = formatBigNumber(price * quantity);
  const totalAmount = formatBigNumber(total_amount);
  const filledAmount = filled && formatBigNumber(price * filled);
  return `${amount} [${totalAmount}] ${filledAmount ? `(${filledAmount})` : ""}`;
}

/**
 * A right-click on an order book line: the chart menu opens and the line stays. klinecharts
 * removes an overlay that is right-clicked unless its `onRightClick` prevents that, and the
 * order book layer sends a line only when its level changes (`components/orderBookSync.ts`), so
 * a removed line would stay gone while its level is in the book.
 */
export function keepOrderBookLineOnRightClick(
  event: Pick<OverlayEvent<OrderBookLineData>, "preventDefault">
): void {
  event.preventDefault?.();
}

registerOverlay<OrderBookLineData>({
  name: ORDER_BOOK_LINE_OVERLAY,
  totalStep: 2,
  lock: true,
  needDefaultPointFigure: false,
  needDefaultXAxisFigure: true,
  needDefaultYAxisFigure: true,
  onRightClick: keepOrderBookLineOnRightClick,

  createPointFigures: ({ coordinates, bounding, overlay }) => {
    const [point] = coordinates;
    if (point === undefined) {
      return [];
    }
    const { side, labels } = overlay.extendData;
    const color = side === "ask" ? "#ef5350" : "#26a69a";

    // The line runs from its level's start time (the point) to the pane's right edge, and the
    // label sits on it at that edge, its bottom on the line. Order book labels get no collision
    // placement: they may cover each other, the legend or the high and low marks.
    return [
      {
        type: "line",
        attrs: {
          color,
          coordinates: [point, { x: bounding.width, y: point.y }],
        },
      },
      {
        type: "text",
        ignoreEvent: true,
        attrs: {
          x: bounding.width,
          y: point.y,
          text: labels[overlay.id] ?? "",
          color,
          align: "end",
          baseline: "bottom",
        },
      },
    ];
  },
});
