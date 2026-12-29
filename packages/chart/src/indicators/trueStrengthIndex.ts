import { registerIndicator } from "klinecharts";
import { TrueStrengthIndex, type TrueStrengthIndexOutput } from "@ltx-lab/ta";

import { calcParam, drawLevels } from "./indicatorSeries";

// Inputs: Long length, Short length, Signal length.
registerIndicator<TrueStrengthIndexOutput, number>({
  name: "True strength index",
  shortName: "TSI",
  calcParams: [25, 13, 13],
  figures: [
    { key: "tsi", title: "True strength index: ", type: "line" },
    { key: "signal", title: "Signal: ", type: "line" },
  ],
  calc: (dataList, indicator) => {
    const params = indicator.calcParams;
    const trueStrengthIndex = new TrueStrengthIndex(
      calcParam(params, 0, 25),
      calcParam(params, 1, 13),
      calcParam(params, 2, 13)
    );
    return dataList.map((bar) => trueStrengthIndex.next(bar.close));
  },
  draw: (params) => {
    drawLevels(params, [0]);
    return false;
  },
});
