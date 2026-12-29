import { registerIndicator } from "klinecharts";
import { FisherTransform, type FisherTransformOutput } from "@ltx-lab/ta";

import { calcParam, drawLevels } from "./indicatorSeries";

// Inputs: Length (of hl2).
registerIndicator<FisherTransformOutput, number>({
  name: "Fisher transform",
  shortName: "Fisher",
  calcParams: [9],
  figures: [
    { key: "fisher", title: "Fisher: ", type: "line" },
    { key: "trigger", title: "Trigger: ", type: "line" },
  ],
  calc: (dataList, indicator) => {
    const params = indicator.calcParams;
    const fisherTransform = new FisherTransform(calcParam(params, 0, 9));
    return dataList.map((bar) =>
      fisherTransform.next((bar.high + bar.low) / 2)
    );
  },
  draw: (params) => {
    drawLevels(params, [1.5, 0.75, 0, -0.75, -1.5]);
    return false;
  },
});
