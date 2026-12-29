import { registerIndicator } from "klinecharts";
import { AverageDirectionalIndex } from "@ltx-lab/ta";

import { calcParam } from "./indicatorSeries";

type AverageDirectionalIndexValue = { adx?: number };

// Inputs: ADX smoothing, DI length.
registerIndicator<AverageDirectionalIndexValue, number>({
  name: "Average directional index",
  shortName: "ADX",
  calcParams: [14, 14],
  figures: [{ key: "adx", title: "ADX: ", type: "line" }],
  calc: (dataList, indicator) => {
    const params = indicator.calcParams;
    const averageDirectionalIndex = new AverageDirectionalIndex(
      calcParam(params, 0, 14),
      calcParam(params, 1, 14)
    );
    return dataList.map(
      (bar): AverageDirectionalIndexValue => ({
        adx: averageDirectionalIndex.next(bar),
      })
    );
  },
});
