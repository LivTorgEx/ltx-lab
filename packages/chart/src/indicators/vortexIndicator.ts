import { registerIndicator } from "klinecharts";
import { VortexIndicator, type VortexIndicatorOutput } from "@ltx-lab/ta";

import { calcParam } from "./indicatorSeries";

// Inputs: Length.
registerIndicator<VortexIndicatorOutput, number>({
  name: "Vortex indicator",
  shortName: "VI",
  calcParams: [14],
  figures: [
    { key: "plus", title: "VI +: ", type: "line" },
    { key: "minus", title: "VI -: ", type: "line" },
  ],
  calc: (dataList, indicator) => {
    const params = indicator.calcParams;
    const vortexIndicator = new VortexIndicator(calcParam(params, 0, 14));
    return dataList.map((bar) => vortexIndicator.next(bar));
  },
});
