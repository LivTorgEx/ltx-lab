import { registerIndicator } from "klinecharts";
import { RankCorrelationIndex } from "@ltx-lab/ta";

import {
  barSource,
  calcParam,
  calcSource,
  drawLevels,
} from "./indicatorSeries";

type RciRibbonValue = { short?: number; middle?: number; long?: number };

// Inputs: Source, Short / Middle / Long RCI length.
registerIndicator<RciRibbonValue, number>({
  name: "RCI ribbon",
  shortName: "RCI ribbon",
  precision: 2,
  calcParams: [3, 10, 30, 50],
  figures: [
    { key: "short", title: "Short RCI: ", type: "line" },
    { key: "middle", title: "Middle RCI: ", type: "line" },
    { key: "long", title: "Long RCI: ", type: "line" },
  ],
  calc: (dataList, indicator) => {
    const params = indicator.calcParams;
    const source = calcSource(params, 0, "close");
    const short = new RankCorrelationIndex(calcParam(params, 1, 10));
    const middle = new RankCorrelationIndex(calcParam(params, 2, 30));
    const long = new RankCorrelationIndex(calcParam(params, 3, 50));
    return dataList.map((bar): RciRibbonValue => {
      const value = barSource(bar, source);
      return {
        short: short.next(value),
        middle: middle.next(value),
        long: long.next(value),
      };
    });
  },
  draw: (params) => {
    drawLevels(params, [80, 0, -80]);
    return false;
  },
});
