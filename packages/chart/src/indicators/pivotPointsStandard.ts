import { registerIndicator } from "klinecharts";
import {
  PIVOT_POINT_LEVEL_NAMES,
  PIVOT_POINT_TIMEFRAMES,
  PIVOT_POINT_TYPES,
  pivotPointPeriod,
  pivotPointsStandard,
  type PivotPointSet,
} from "@ltx-lab/ta";

import {
  calcFlag,
  calcParam,
  chartTimeframe,
  drawPlainText,
  lastBarClosed,
  strokePixelLine,
  themeLineColor,
} from "./indicatorSeries";

type PivotPointsStandardValue = { sets: readonly PivotPointSet[] | undefined };

// Inputs: Type (Traditional / Fibonacci / Woodie / Classic / DM / Camarilla
// as 0–5), Pivots timeframe (Auto / Daily / Weekly / Monthly / Quarterly /
// Yearly / Biyearly / Triyearly / Quinquennially / Decennially as 0–9),
// Number of pivots back, Show labels, Show prices, Labels position (Left /
// Right as 0 / 1), Line width, then the show flag of each level in the
// order P, R1, S1, R2, S2 … R5, S5. Levels are drawn in the theme's first
// line colour (TradingView draws them all in one colour).
registerIndicator<PivotPointsStandardValue, number>({
  name: "Pivot points standard",
  shortName: "Pivots",
  series: "price",
  calcParams: [0, 0, 15, 1, 1, 0, 1, ...PIVOT_POINT_LEVEL_NAMES.map(() => 1)],
  figures: [],
  calc: (dataList, indicator) => {
    const params = indicator.calcParams;
    const interval = chartTimeframe(dataList);
    const sets = pivotPointsStandard(dataList, {
      type:
        PIVOT_POINT_TYPES[Math.floor(calcParam(params, 0, 0))] ?? "traditional",
      period: pivotPointPeriod(
        PIVOT_POINT_TIMEFRAMES[Math.floor(calcParam(params, 1, 0))] ?? "auto",
        interval
      ),
      maxSets: Math.max(1, Math.floor(calcParam(params, 2, 15))),
      interval,
      lastBarClosed: lastBarClosed(dataList),
    });
    return dataList.map(
      (_, index): PivotPointsStandardValue => ({
        sets: index === dataList.length - 1 ? sets : undefined,
      })
    );
  },
  draw: (params) => {
    const { ctx, chart, indicator, bounding, xAxis, yAxis } = params;
    const sets = indicator.result[indicator.result.length - 1]?.sets ?? [];
    const calcParams = indicator.calcParams;
    const showLabels = calcFlag(calcParams, 3, true);
    const showPrices = calcFlag(calcParams, 4, true);
    const labelsRight = calcParam(calcParams, 5, 0) === 1;
    const lineWidth = Math.max(1, calcParam(calcParams, 6, 1));
    const precision = chart.getSymbol()?.pricePrecision ?? 2;
    const color = themeLineColor(chart, 0);
    for (const set of sets) {
      const x1 = xAxis.convertTimestampToPixel(set.start);
      const x2 = xAxis.convertTimestampToPixel(set.end);
      if (x2 >= 0 && x1 <= bounding.width) {
        set.levels.forEach((level, index) => {
          if (level === undefined || !calcFlag(calcParams, 7 + index, true)) {
            return;
          }
          const y = yAxis.convertToPixel(level);
          strokePixelLine(
            ctx,
            bounding.width,
            { x1, y1: y, x2, y2: y, extend: "none" },
            color,
            { lineWidth }
          );
          const text =
            (showLabels ? `${PIVOT_POINT_LEVEL_NAMES[index] ?? ""} ` : "") +
            (showPrices ? `(${level.toFixed(precision)})` : "");
          if (text.trim() !== "") {
            drawPlainText(
              ctx,
              chart,
              labelsRight ? x2 + 4 : x1 - 4,
              y,
              text,
              color,
              labelsRight ? "left" : "right",
              "middle"
            );
          }
        });
      }
    }
    return false;
  },
});
