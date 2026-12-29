import { registerIndicator } from "klinecharts";
import { TrendStrengthIndex } from "@ltx-lab/ta";

import { calcParam, drawLevels } from "./indicatorSeries";

type TrendStrengthIndexValue = { tsi?: number };

// Inputs: Length.
registerIndicator<TrendStrengthIndexValue, number>({
  name: "Trend strength index",
  shortName: "TSI",
  calcParams: [14],
  figures: [{ key: "tsi", title: "Trend strength index: ", type: "line" }],
  calc: (dataList, indicator) => {
    const params = indicator.calcParams;
    const trendStrengthIndex = new TrendStrengthIndex(calcParam(params, 0, 14));
    return dataList.map(
      (bar): TrendStrengthIndexValue => ({
        tsi: trendStrengthIndex.next(bar.close),
      })
    );
  },
  draw: (params) => {
    drawLevels(params, [0, 1, -1]);
    return false;
  },
});
