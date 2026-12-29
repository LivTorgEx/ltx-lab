import { registerOverlay } from "klinecharts";

import type { TradeOrder } from "../types/client/trade";
import { formatBigNumber } from "../utils/number";

type TradeOrderHistoryOverlayData = TradeOrder & {
  start_price: number;
  end_price: number;
};

registerOverlay<TradeOrderHistoryOverlayData>({
  name: "tradeOrderHistory",
  totalStep: 2,
  lock: true,
  zLevel: 18,
  needDefaultPointFigure: false,
  needDefaultXAxisFigure: false,
  needDefaultYAxisFigure: false,

  createPointFigures: ({ coordinates, overlay }) => {
    const [start, end] = coordinates;
    if (start === undefined || end === undefined) return [];

    const order = overlay.extendData;
    const hasFill = order.filled_quantity > 0;
    const color = hasFill
      ? order.side === "buy"
        ? "#22c55e"
        : "#ef4444"
      : "#6b7280";
    const filledQuantity = formatBigNumber(order.filled_quantity, "");
    const quantity = formatBigNumber(order.quantity, "");
    const status = order.status.replaceAll("_", " ");
    const text = `${order.side.toUpperCase()} ${status} ${filledQuantity}/${quantity} @ ${formatBigNumber(order.end_price, "")}`;

    return [
      {
        type: "line",
        zLevel: 18,
        styles: { color, style: "dashed", dashedValue: [3, 3] },
        attrs: { coordinates: [start, end] },
      },
      {
        type: "circle",
        zLevel: 19,
        styles: { color },
        attrs: { x: start.x, y: start.y, r: 4 },
      },
      {
        type: "circle",
        zLevel: 19,
        styles: { color },
        attrs: { x: end.x, y: end.y, r: 5 },
      },
      {
        type: "text",
        zLevel: 20,
        ignoreEvent: true,
        styles: { backgroundColor: color },
        attrs: {
          x: end.x,
          y: end.y,
          text,
          baseline: "bottom",
          align: "center",
        },
      },
    ];
  },
});
