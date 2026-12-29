import { registerIndicator } from "klinecharts";
import {
  TRADING_SESSIONS,
  tradingSessionBoxes,
  type TradingSessionBox,
} from "@ltx-lab/ta";

import {
  calcFlag,
  chartTimeframe,
  drawPixelBox,
  drawPlainText,
  fillPixelLines,
  strokePixelLine,
  themeLineColor,
} from "./indicatorSeries";

const DAY = 86_400_000;

type TradingSessionsValue = {
  /** Each box with the index of its session in `TRADING_SESSIONS`. */
  boxes: readonly (TradingSessionBox & { color: number })[] | undefined;
};

// Inputs: Show session names, Draw session open and close lines, Show tick
// range for each session, Show average price per session, then Show session
// for Tokyo, London and New York (TradingView's default names, times and
// time zones). Session colours are the theme's line colours at
// TradingView's 85 % transparency. Intraday charts only: on daily and
// longer charts nothing is drawn.
registerIndicator<TradingSessionsValue, number>({
  name: "Trading sessions",
  shortName: "Trading sessions",
  series: "price",
  calcParams: [1, 1, 1, 1, 1, 1, 1],
  figures: [],
  calc: (dataList, indicator) => {
    const params = indicator.calcParams;
    const enabled = TRADING_SESSIONS.flatMap((session, index) =>
      calcFlag(params, 4 + index, true) ? [{ session, index }] : []
    );
    const boxes =
      chartTimeframe(dataList) >= DAY
        ? []
        : tradingSessionBoxes(
            dataList,
            enabled.map((entry) => entry.session)
          ).map((box) => ({
            ...box,
            color: enabled[box.session]?.index ?? box.session,
          }));
    return dataList.map(
      (_, index): TradingSessionsValue => ({
        boxes: index === dataList.length - 1 ? boxes : undefined,
      })
    );
  },
  draw: (params) => {
    const { ctx, chart, indicator, bounding, xAxis, yAxis } = params;
    const boxes = indicator.result[indicator.result.length - 1]?.boxes ?? [];
    const calcParams = indicator.calcParams;
    const showNames = calcFlag(calcParams, 0, true);
    const showOpenClose = calcFlag(calcParams, 1, true);
    const showRange = calcFlag(calcParams, 2, true);
    const showAverage = calcFlag(calcParams, 3, true);
    const precision = chart.getSymbol()?.pricePrecision ?? 2;
    const tick = 10 ** -precision;
    const { from, to } = chart.getVisibleRange();
    const width = bounding.width;
    for (const box of boxes) {
      if (box.right >= from && box.left <= to) {
        const color = themeLineColor(chart, box.color);
        const left = xAxis.convertToPixel(box.left);
        const right = xAxis.convertToPixel(box.right);
        const high = yAxis.convertToPixel(box.high);
        const low = yAxis.convertToPixel(box.low);
        drawPixelBox(
          ctx,
          { left, right, top: high, bottom: low },
          { color, alpha: 0.15 },
          undefined
        );
        if (showOpenClose) {
          const open = yAxis.convertToPixel(box.open);
          const close = yAxis.convertToPixel(box.close);
          const openLine = {
            x1: left,
            y1: open,
            x2: right,
            y2: open,
            extend: "none" as const,
          };
          const closeLine = { ...openLine, y1: close, y2: close };
          fillPixelLines(ctx, width, openLine, closeLine, color, 0.15);
          strokePixelLine(ctx, width, openLine, color, { style: "dashed" });
          strokePixelLine(ctx, width, closeLine, color, { style: "dashed" });
        }
        if (showAverage) {
          const average = yAxis.convertToPixel(box.average);
          strokePixelLine(
            ctx,
            width,
            { x1: left, y1: average, x2: right, y2: average, extend: "none" },
            color,
            { lineWidth: 2, style: "dotted" }
          );
        }
        const lines = [
          ...(showRange
            ? [`Range: ${((box.high - box.low) / tick).toFixed(precision)}`]
            : []),
          ...(showAverage ? [`Avg: ${box.average.toFixed(precision)}`] : []),
          ...(showNames ? [TRADING_SESSIONS[box.color]?.name ?? ""] : []),
        ];
        if (lines.length > 0) {
          drawPlainText(
            ctx,
            chart,
            left,
            low + 2,
            lines.join("\n"),
            color,
            "left",
            "top"
          );
        }
      }
    }
    return false;
  },
});
