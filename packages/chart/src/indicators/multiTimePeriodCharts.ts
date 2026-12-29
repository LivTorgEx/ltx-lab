import { registerIndicator } from "klinecharts";
import {
  MULTI_TIME_PERIOD_CALCULATIONS,
  multiTimePeriodAuto,
  multiTimePeriodBoxes,
  type MultiTimePeriod,
  type MultiTimePeriodBox,
} from "@ltx-lab/ta";

import {
  calcFlag,
  calcParam,
  chartTimeframe,
  drawPixelBox,
  themeToneColor,
} from "./indicatorSeries";

/**
 * The "Timeframe" choices, stored as their index: TradingView's minute
 * timeframes and 1D, 1W, 1M, 3M, 12M.
 */
const TIMEFRAMES: readonly MultiTimePeriod[] = [
  ...[1, 3, 5, 15, 30, 45, 60, 120, 180, 240].map(
    (minutes): MultiTimePeriod => ({ kind: "minutes", minutes })
  ),
  { kind: "calendar", period: "day" },
  { kind: "calendar", period: "week" },
  { kind: "calendar", period: "month" },
  { kind: "calendar", period: "quarter" },
  { kind: "calendar", period: "year" },
];

// The index of 1M, TradingView's default "Timeframe".
const DEFAULT_TIMEFRAME = 12;

type MultiTimePeriodChartsValue = {
  boxes: readonly MultiTimePeriodBox[] | undefined;
};

// Inputs: Auto-timeframe, Timeframe (index of TIMEFRAMES), Calculation
// (High-Low / Open-Close / OHLC / True range as 0–3), Display Heikin Ashi
// values. Up boxes in the theme's up colour, down boxes in its down colour
// with TradingView's 70 % transparent body.
registerIndicator<MultiTimePeriodChartsValue, number>({
  name: "Multi-time period charts",
  shortName: "MTPC",
  series: "price",
  calcParams: [1, DEFAULT_TIMEFRAME, 0, 0],
  figures: [],
  calc: (dataList, indicator) => {
    const params = indicator.calcParams;
    const period = calcFlag(params, 0, true)
      ? multiTimePeriodAuto(chartTimeframe(dataList))
      : (TIMEFRAMES[Math.floor(calcParam(params, 1, DEFAULT_TIMEFRAME))] ??
        multiTimePeriodAuto(chartTimeframe(dataList)));
    const boxes = multiTimePeriodBoxes(dataList, {
      period,
      calculation:
        MULTI_TIME_PERIOD_CALCULATIONS[Math.floor(calcParam(params, 2, 0))] ??
        "highLow",
      heikinAshi: calcFlag(params, 3, false),
    });
    return dataList.map(
      (_, index): MultiTimePeriodChartsValue => ({
        boxes: index === dataList.length - 1 ? boxes : undefined,
      })
    );
  },
  draw: (params) => {
    const { ctx, chart, indicator, xAxis, yAxis } = params;
    const boxes = indicator.result[indicator.result.length - 1]?.boxes ?? [];
    const { from, to } = chart.getVisibleRange();
    const up = themeToneColor(chart, "up");
    const down = themeToneColor(chart, "down");
    for (const box of boxes) {
      if (box.right >= from && box.left <= to) {
        const color = box.down ? down : up;
        const left = xAxis.convertToPixel(box.left);
        const right = xAxis.convertToPixel(box.right);
        drawPixelBox(
          ctx,
          {
            left,
            right,
            top: yAxis.convertToPixel(box.top),
            bottom: yAxis.convertToPixel(box.bottom),
          },
          { color, alpha: 0.3 },
          { color }
        );
        if (box.body !== undefined) {
          drawPixelBox(
            ctx,
            {
              left,
              right,
              top: yAxis.convertToPixel(box.body.top),
              bottom: yAxis.convertToPixel(box.body.bottom),
            },
            { color, alpha: 0.3 },
            { color }
          );
        }
      }
    }
    return false;
  },
});
