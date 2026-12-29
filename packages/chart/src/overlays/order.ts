import { registerOverlay, type OverlayFigure } from "klinecharts";
import { formatBigNumber } from "../utils/number";
import type { PositionOrder } from "../types/client/order";
import { setTradingRow, tradingRowBox } from "../navigation/navigationArea";
import {
  holdLineUnderQuickAddButton,
  releaseLineUnderQuickAddButton,
} from "./quickAddButton";
import { tradingLabelHeight } from "./tradeOrder";

/** Where the line and its label start, as a share of the pane's width. */
const LABEL_START_SHARE = 0.2;
/** How far the ✖ button's centre sits left of the label's start, px. */
const DELETE_BUTTON_OFFSET = 12;
/** The ✖ button's box, px. */
const DELETE_BUTTON_SIZE = { width: 18, height: 22 };

type ExtendData = Pick<
  PositionOrder,
  "qty" | "id" | "price" | "client_id" | "original_id"
> & {
  order_type: string;
  pnl?: number;
};

/** Whether `figure` is an order line's ✖ button. */
function isDeleteButton(figure: OverlayFigure | undefined): boolean {
  const attrs = figure?.attrs;
  return (
    typeof attrs === "object" &&
    attrs !== null &&
    "role" in attrs &&
    attrs.role === "delete-button"
  );
}

registerOverlay<ExtendData>({
  name: "order",
  totalStep: 2,
  lock: false,
  zLevel: 40,
  needDefaultPointFigure: false,
  needDefaultXAxisFigure: true,
  needDefaultYAxisFigure: true,

  onPressedMoveStart: (press) => {
    holdLineUnderQuickAddButton(press);
    return true;
  },

  onPressedMoveEnd: ({ chart, overlay }) => {
    if (releaseLineUnderQuickAddButton(chart, overlay)) {
      return true;
    }
    const points = overlay.points;
    if (points && points[0]) {
      const newPrice = points[0].value;
      const event = new CustomEvent("manual-order-dragged", {
        detail: {
          orderId:
            overlay.extendData.client_id ??
            overlay.extendData.original_id ??
            overlay.extendData.id,
          oldPrice: overlay.extendData.price,
          newPrice: newPrice,
        },
      });
      window.dispatchEvent(event);
    }
    return true;
  },

  onClick: ({ overlay, figure }) => {
    if (isDeleteButton(figure)) {
      const orderId =
        overlay.extendData.client_id ??
        overlay.extendData.original_id ??
        overlay.extendData.id;
      const event = new CustomEvent("manual-order-delete", {
        detail: { orderId },
      });
      window.dispatchEvent(event);
    }
    return true;
  },

  onRemoved: ({ chart, overlay }) => {
    setTradingRow(chart, overlay, null);
  },

  createPointFigures: ({ chart, coordinates, bounding, overlay }) => {
    const point = coordinates[0];
    if (point === undefined) return [];
    const labelX = bounding.width * LABEL_START_SHARE;
    const deleteX = labelX - DELETE_BUTTON_OFFSET;
    // The navigation buttons keep clear of the line's row, from its ✖ button to the pane's
    // right edge, as tall as its label or button.
    setTradingRow(
      chart,
      overlay,
      tradingRowBox(
        deleteX - DELETE_BUTTON_SIZE.width / 2,
        bounding.width,
        point.y,
        Math.max(tradingLabelHeight(chart), DELETE_BUTTON_SIZE.height)
      )
    );
    const order = overlay.extendData;
    const orderType =
      order.order_type.slice(0, 1) +
      order.order_type.slice(1).toLowerCase().replaceAll("_", " ");

    const parts = [];
    if (order.qty) {
      parts.push(formatBigNumber(order.qty, ""));
    }
    if (order.pnl) {
      parts.push(formatBigNumber(order.pnl, "$"));
    }
    parts.push(orderType);

    const btnFill = order.qty < 0 ? "#991b1b" : "#15803d";

    return [
      // Main price line
      {
        type: "line",
        zLevel: 40,
        styles: {
          color: order.qty < 0 ? "#991b1b" : "#15803d",
        },
        attrs: {
          coordinates: [
            { x: labelX, y: point.y },
            { x: bounding.width, y: point.y },
          ],
        },
      },
      // Order info text
      {
        type: "text",
        zLevel: 40,
        ignoreEvent: true,
        styles: {
          backgroundColor: order.qty < 0 ? "#991b1b" : "#15803d",
        },
        attrs: {
          x: labelX,
          y: point.y,
          text: parts.join(" | "),
          baseline: "center",
        },
      },
      // cross text
      {
        type: "text",
        zLevel: 52,
        ignoreEvent: false,
        styles: {
          color: "#ffffff",
          size: 14,
          weight: "bold",
          backgroundColor: btnFill,
        },
        attrs: {
          x: deleteX,
          y: point.y,
          width: DELETE_BUTTON_SIZE.width,
          height: DELETE_BUTTON_SIZE.height,
          text: "✖",
          align: "center",
          baseline: "middle",
          role: "delete-button",
          orderId:
            overlay.extendData.client_id ??
            overlay.extendData.original_id ??
            overlay.extendData.id,
        },
      },
    ];
  },
});
