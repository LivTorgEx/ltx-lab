import { registerIndicator } from "klinecharts";
import {
  AUTO_FIB_LEVELS,
  AutoFibExtension,
  autoFibExtensionPrice,
  type AutoFibExtensionOutput,
  type ZigZagPivotPoint,
} from "@ltx-lab/ta";

import { calcFlag, calcParam, themeToneColor } from "./indicatorSeries";
import { drawFibLevels, fibLevelOptions } from "./fibLevelLines";

type AutoFibExtensionValue = { extension: AutoFibExtensionOutput | undefined };

// Inputs: Depth, Reverse, Extend (None / Left / Right / Both as 0–3), Show
// prices, Show levels, Levels format (Values / Percent as 0 / 1), Labels
// position (Left / Right as 0 / 1), Background transparency, then each of
// the 22 levels as a pair (show, value) in TradingView's order. The
// extension is found on the last bar, so only the last row carries it.
registerIndicator<AutoFibExtensionValue, number>({
  name: "Auto fib extension",
  shortName: "Auto fib extension",
  series: "price",
  calcParams: [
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
    const fib = new AutoFibExtension(
      Math.max(2, Math.floor(calcParam(indicator.calcParams, 0, 10)))
    );
    for (const bar of dataList) {
      fib.next(bar);
    }
    const extension = fib.result();
    return dataList.map(
      (_, index): AutoFibExtensionValue => ({
        extension: index === dataList.length - 1 ? extension : undefined,
      })
    );
  },
  draw: (params) => {
    const { ctx, chart, indicator, bounding, xAxis, yAxis } = params;
    const extension = indicator.result[indicator.result.length - 1]?.extension;
    if (extension === undefined) {
      return false;
    }
    const calcParams = indicator.calcParams;
    const reverse = calcFlag(calcParams, 1, false);
    const leg = (
      start: ZigZagPivotPoint,
      end: ZigZagPivotPoint,
      color: string
    ) => {
      ctx.save();
      ctx.strokeStyle = color;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(
        xAxis.convertToPixel(start.index),
        yAxis.convertToPixel(start.price)
      );
      ctx.lineTo(
        xAxis.convertToPixel(end.index),
        yAxis.convertToPixel(end.price)
      );
      ctx.stroke();
      ctx.restore();
    };
    // The measured leg (TradingView's red) and the leg the levels span.
    leg(
      extension.firstLeg.start,
      extension.firstLeg.end,
      themeToneColor(chart, "down")
    );
    leg(
      extension.secondLeg.start,
      extension.secondLeg.end,
      themeToneColor(chart, "up")
    );
    drawFibLevels(params, bounding.width, {
      ...fibLevelOptions(calcParams, 2),
      from: extension.secondLeg.start.index,
      to: extension.secondLeg.end.index,
      lastIndex: chart.getDataList().length - 1,
      levels: AUTO_FIB_LEVELS.map((level, index) => ({
        shown: calcFlag(calcParams, 8 + index * 2, level.shown),
        value: calcParam(calcParams, 9 + index * 2, level.value),
      })),
      priceAt: (value) => autoFibExtensionPrice(extension, value, reverse),
    });
    return false;
  },
});
