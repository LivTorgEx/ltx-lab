import { registerIndicator } from "klinecharts";
import { KnowSureThing, type KnowSureThingOutput } from "@ltx-lab/ta";

import { calcParam, drawLevels } from "./indicatorSeries";

// Inputs: ROC length #1 to #4, SMA length #1 to #4, Signal line length.
registerIndicator<KnowSureThingOutput, number>({
  name: "Know sure thing",
  shortName: "KST",
  calcParams: [10, 15, 20, 30, 10, 10, 10, 15, 9],
  figures: [
    { key: "kst", title: "KST: ", type: "line" },
    { key: "signal", title: "Signal: ", type: "line" },
  ],
  calc: (dataList, indicator) => {
    const params = indicator.calcParams;
    const knowSureThing = new KnowSureThing(
      [
        calcParam(params, 0, 10),
        calcParam(params, 1, 15),
        calcParam(params, 2, 20),
        calcParam(params, 3, 30),
      ],
      [
        calcParam(params, 4, 10),
        calcParam(params, 5, 10),
        calcParam(params, 6, 10),
        calcParam(params, 7, 15),
      ],
      calcParam(params, 8, 9)
    );
    return dataList.map((bar) => knowSureThing.next(bar.close));
  },
  draw: (params) => {
    drawLevels(params, [0]);
    return false;
  },
});
