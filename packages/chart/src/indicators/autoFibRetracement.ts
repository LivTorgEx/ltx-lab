import { registerIndicator } from "klinecharts";
import {
  AUTO_FIB_LEVELS,
  AutoFibRetracement,
  autoFibRetracementPrice,
  type ZigZagPivot,
} from "@ltx-lab/ta";

import { calcFlag, calcParam, themeToneColor } from "./indicatorSeries";
import { drawFibLevels, fibLevelOptions } from "./fibLevelLines";

type AutoFibRetracementValue = { leg: ZigZagPivot | undefined };

// Inputs: Deviation, Depth, Reverse, Extend (None / Left / Right / Both as
// 0–3), Show prices, Show levels, Levels format (Values / Percent as 0 / 1),
// Labels position (Left / Right as 0 / 1), Background transparency, then
// each of the 22 levels as a pair (show, value) in TradingView's order.
registerIndicator<AutoFibRetracementValue, number>({
  name: "Auto fib retracement",
  shortName: "Auto fib retracement",
  series: "price",
  calcParams: [
    3,
    10,
    0,
    2,
    1,
    1,
    0,
    0,
    85,
    ...AUTO_FIB_LEVELS.flatMap((level) => [level.shown ? 1 : 0, level.value]),
  ],
  figures: [],
  calc: (dataList, indicator) => {
    const params = indicator.calcParams;
    const fib = new AutoFibRetracement(
      calcParam(params, 0, 3),
      Math.max(2, Math.floor(calcParam(params, 1, 10)))
    );
    return dataList.map(
      (bar): AutoFibRetracementValue => ({ leg: fib.next(bar) })
    );
  },
  draw: (params) => {
    const { ctx, chart, indicator, bounding, xAxis, yAxis } = params;
    const leg = indicator.result[indicator.result.length - 1]?.leg;
    if (leg === undefined) {
      return false;
    }
    const calcParams = indicator.calcParams;
    const reverse = calcFlag(calcParams, 2, false);
    const options = fibLevelOptions(calcParams, 3);
    // The leg the levels are measured on, as a dashed line.
    ctx.save();
    ctx.strokeStyle = themeToneColor(chart, "noChange");
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(
      xAxis.convertToPixel(leg.start.index),
      yAxis.convertToPixel(leg.start.price)
    );
    ctx.lineTo(
      xAxis.convertToPixel(leg.end.index),
      yAxis.convertToPixel(leg.end.price)
    );
    ctx.stroke();
    ctx.restore();
    drawFibLevels(params, bounding.width, {
      ...options,
      from: leg.start.index,
      to: leg.end.index,
      lastIndex: chart.getDataList().length - 1,
      levels: AUTO_FIB_LEVELS.map((level, index) => ({
        shown: calcFlag(calcParams, 9 + index * 2, level.shown),
        value: calcParam(calcParams, 10 + index * 2, level.value),
      })),
      priceAt: (value) => autoFibRetracementPrice(leg, value, reverse),
    });
    return false;
  },
});
