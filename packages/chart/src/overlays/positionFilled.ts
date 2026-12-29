import { registerOverlay } from "klinecharts";

import { formatBigNumber } from "../utils/number";
import { isTruthy } from "../utils/filter";
import { PositionDirection } from "../types/client/direction";

type ExtendData = {
  side: PositionDirection;
  pnl: number;
  showInfo?: boolean;
};

registerOverlay<ExtendData>({
  name: "positionFilled",
  totalStep: 2,
  lock: true,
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
  createPointFigures: ({ coordinates, overlay }) => {
    const point = coordinates[0];
    if (point === undefined) return [];
    const data = overlay.extendData;
    const side = data.side === PositionDirection.LONG ? "Long" : "Short";
    return [
      {
        type: "circle",
        styles: {
          color: data.pnl > 0 ? "#22c55e" : "#ef4444",
        },
        attrs: [
          {
            x: point.x,
            y: point.y,
            r: 5,
          },
        ],
      },
      coordinates.length === 2 && {
        type: "line",
        styles: {
          color: data.pnl > 0 ? "#22c55e" : "#ef4444",
          size: 2,
          style: "dashed",
          dashedValue: [2, 2],
        },
        attrs: [{ coordinates }],
      },
      data.showInfo && {
        type: "text",
        ignoreEvent: true,
        zLevel: 30,
        styles: {
          backgroundColor: data.pnl > 0 ? "#22c55e" : "#ef4444",
        },
        attrs: [
          {
            x: point.x,
            y: point.y - 30,
            text: `${side} ${formatBigNumber(data.pnl)}`,
            baseline: "center",
            align: "center",
          },
        ],
      },
    ].filter(isTruthy);
  },
});
