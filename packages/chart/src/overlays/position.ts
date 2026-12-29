import { registerOverlay, type Chart } from "klinecharts";
import { formatBigNumber } from "../utils/number";
import { setTradingRow, tradingRowBox } from "../navigation/navigationArea";
import {
  holdLineUnderQuickAddButton,
  releaseLineUnderQuickAddButton,
} from "./quickAddButton";
import { tradingLabelHeight } from "./tradeOrder";

/** Where the line and its label start, as a share of the pane's width. */
const LABEL_START_SHARE = 0.2;

export type KLineChartPositionData = {
  qty: number;
  totalProfit: number;
  fee: number;
  pnl: number;
  entryPrice: number;
};

/** Whether the `position` overlay `id` already draws `data`. */
export function isPositionOverlayCurrent(
  chart: Chart,
  id: string,
  data: KLineChartPositionData
): boolean {
  const shown = chart.getOverlays({ id })[0]?.extendData;
  return (
    typeof shown === "object" &&
    shown !== null &&
    "qty" in shown &&
    shown.qty === data.qty &&
    "pnl" in shown &&
    shown.pnl === data.pnl &&
    "fee" in shown &&
    shown.fee === data.fee &&
    "totalProfit" in shown &&
    shown.totalProfit === data.totalProfit &&
    "entryPrice" in shown &&
    shown.entryPrice === data.entryPrice
  );
}

registerOverlay<KLineChartPositionData>({
  name: "position",
  totalStep: 2,
  zLevel: 50,
  lock: false,
  needDefaultPointFigure: false,
  needDefaultXAxisFigure: true,
  needDefaultYAxisFigure: true,

  onRemoved: ({ chart, overlay }) => {
    setTradingRow(chart, overlay, null);
  },

  onPressedMoveStart: (press) => {
    holdLineUnderQuickAddButton(press);
    return true;
  },

  onPressedMoveEnd: ({ chart, overlay }) => {
    releaseLineUnderQuickAddButton(chart, overlay);
    return true;
  },

  createPointFigures: ({ coordinates, bounding, overlay, chart }) => {
    const point = coordinates[0];
    if (point === undefined) return [];
    const labelX = bounding.width * LABEL_START_SHARE;
    // The navigation buttons keep clear of the line's row, from its start to the pane's right
    // edge, as tall as its label.
    setTradingRow(
      chart,
      overlay,
      tradingRowBox(labelX, bounding.width, point.y, tradingLabelHeight(chart))
    );
    const defaultStyles = chart.getStyles().overlay;
    const position = overlay.extendData;
    const realizedProfit = position.totalProfit - position.fee;
    return [
      {
        type: "line",
        zLevel: 50,
        attrs: {
          coordinates: [
            { x: labelX, y: point.y },
            { x: bounding.width, y: point.y },
          ],
        },
      },
      {
        type: "text",
        zLevel: 50,
        ignoreEvent: true,
        styles: {
          backgroundColor:
            position.qty < 0 ? "#ff0000" : defaultStyles.text.backgroundColor,
        },
        attrs: {
          x: labelX,
          y: point.y,
          text: `${position.qty} | ${formatBigNumber(realizedProfit)} + ${formatBigNumber(position.pnl)} = ${formatBigNumber(realizedProfit + position.pnl)}`,
          baseline: "center",
        },
      },
    ];
  },
});
