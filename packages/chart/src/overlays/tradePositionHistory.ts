import { registerOverlay } from "klinecharts";

import type { PositionDirection } from "../types/client/direction";
import { formatBigNumber } from "../utils/number";
import { isTruthy } from "../utils/filter";

/** Radius of the dot at a span's exit, the larger of its two dots, px. */
const END_DOT_RADIUS = 5;

type TradePositionHistoryOverlayData = {
  position_side: PositionDirection;
  quantity: number;
  realized_profit: number;
  showInfo?: boolean;
};

registerOverlay<TradePositionHistoryOverlayData>({
  name: "tradePositionHistory",
  totalStep: 2,
  drawingMode: "continuous",
  lock: true,
  zLevel: 20,
  needDefaultPointFigure: false,
  needDefaultXAxisFigure: false,
  needDefaultYAxisFigure: false,

  onMouseEnter: ({ overlay }) => {
    overlay.extendData.showInfo = true;
    return true;
  },
  onMouseLeave: ({ overlay }) => {
    overlay.extendData.showInfo = false;
    return true;
  },

  createPointFigures: ({ coordinates, overlay, bounding }) => {
    const [start, end] = coordinates;
    if (start === undefined || end === undefined) return [];
    // A span wholly left or right of the pane, its end dots included, draws nothing.
    if (
      Math.max(start.x, end.x) < -END_DOT_RADIUS ||
      Math.min(start.x, end.x) > bounding.width + END_DOT_RADIUS
    ) {
      return [];
    }

    const position = overlay.extendData;
    const color = position.realized_profit >= 0 ? "#22c55e" : "#ef4444";
    // The hover label, built only while the pointer is on the span.
    const label = () => {
      const summary = `${position.position_side.toUpperCase()} ${formatBigNumber(position.quantity, "")} | PnL ${formatBigNumber(position.realized_profit, "")}`;
      const labelWidth = summary.length * 7;
      const leftRoom = start.x - bounding.left;
      const rightRoom = bounding.width - leftRoom;
      const align: CanvasTextAlign =
        leftRoom >= labelWidth / 2 && rightRoom >= labelWidth / 2
          ? "center"
          : leftRoom >= rightRoom
            ? "right"
            : "left";
      return { summary, align };
    };
    const info = position.showInfo ? label() : null;

    return [
      {
        type: "line",
        zLevel: 20,
        styles: { color, style: "dashed", dashedValue: [4, 3] },
        attrs: { coordinates: [start, end] },
      },
      {
        type: "circle",
        zLevel: 21,
        styles: { color },
        attrs: { x: start.x, y: start.y, r: 4 },
      },
      {
        type: "circle",
        zLevel: 21,
        styles: { color },
        attrs: { x: end.x, y: end.y, r: END_DOT_RADIUS },
      },
      info !== null && {
        type: "text",
        zLevel: 22,
        ignoreEvent: true,
        styles: { backgroundColor: color },
        attrs: {
          x: start.x,
          y: start.y,
          text: info.summary,
          baseline: "bottom",
          align: info.align,
        },
      },
    ].filter(isTruthy);
  },
});
