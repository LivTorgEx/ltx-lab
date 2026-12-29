import { registerIndicator } from "klinecharts";
import { ChoppinessIndex } from "@ltx-lab/ta";

import { calcParam, drawLevels, shiftSeries } from "./indicatorSeries";

type ChoppinessIndexValue = { chop?: number };

// Inputs: Length, Offset.
registerIndicator<ChoppinessIndexValue, number>({
  name: "Choppiness index",
  shortName: "CHOP",
  calcParams: [14, 0],
  figures: [{ key: "chop", title: "CHOP: ", type: "line" }],
  calc: (dataList, indicator) => {
    const params = indicator.calcParams;
    const choppinessIndex = new ChoppinessIndex(calcParam(params, 0, 14));
    const values = dataList.map((bar) => choppinessIndex.next(bar));
    return shiftSeries(values, calcParam(params, 1, 0), undefined).map(
      (value): ChoppinessIndexValue => ({ chop: value })
    );
  },
  draw: (params) => {
    drawLevels(params, [61.8, 50, 38.2]);
    return false;
  },
});
