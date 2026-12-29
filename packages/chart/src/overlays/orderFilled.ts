import { registerOverlay } from "klinecharts";

import { formatBigNumber } from "../utils/number";
import type { PositionOrder } from "../types/client/order";
import { isTruthy } from "../utils/filter";
import { notifyFilledOrderSelected } from "../utils/chartEvents";
import { filledOrderSelection } from "../position/tradingLabels";

type ExtendData = PositionOrder & {
  timestamp?: number;
  timeframe?: number;
  showOrder?: boolean;
};

registerOverlay<ExtendData>({
  name: "orderFilled",
  totalStep: 2,
  lock: true,
  needDefaultPointFigure: false,
  needDefaultXAxisFigure: true,
  needDefaultYAxisFigure: true,

  // The fill details open in the chart's fill popover, at the click.
  onSelected: (event) => {
    notifyFilledOrderSelected(
      filledOrderSelection(event.overlay.extendData, event.chart.id, event)
    );
    return true;
  },
  onMouseEnter: ({ overlay }) => {
    overlay.extendData.showOrder = true;
    return true;
  },
  onMouseLeave: ({ overlay }) => {
    overlay.extendData.showOrder = false;

    return true;
  },
  createPointFigures: ({ coordinates, overlay, chart }) => {
    const point = coordinates[0];
    if (point === undefined) return [];
    const barSpace = chart.getBarSpace();
    const order = overlay.extendData;
    const side = order.qty > 0 ? "Buy" : "Sell";
    const price = order.price || order.stop_price;
    let x = point.x;
    if (order.timeframe && order.timestamp) {
      const tf = order.timeframe * 1000;
      const diff = ((order.timestamp % tf) - tf / 2) / tf;
      x += diff * barSpace.bar;
    }

    return [
      {
        type: "polygon",
        styles: {
          style: "stroke_fill",
          color: order.qty > 0 ? "#166534" : "#ef4444",
        },
        zLevel: 10,
        attrs: {
          coordinates:
            order.qty > 0
              ? [
                  { x, y: point.y },
                  { x: x - 10, y: point.y + 14 },
                  { x: x + 10, y: point.y + 14 },
                ]
              : [
                  { x, y: point.y },
                  { x: x - 10, y: point.y - 14 },
                  { x: x + 10, y: point.y - 14 },
                ],
        },
      },
      order.showOrder && {
        type: "text",
        ignoreEvent: true,
        zLevel: 30,
        styles: {
          backgroundColor: order.qty > 0 ? "#16a34a" : "#ef4444",
        },
        attrs: [
          {
            x,
            y: order.qty > 0 ? point.y + 30 : point.y - 30,
            text: `${side} ${formatBigNumber(order.qty, "")} @ ${price}`,
            baseline: "center",
            align: "center",
          },
        ],
      },
    ].filter(isTruthy);
  },
});
