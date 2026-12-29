import { registerIndicator } from "klinecharts";
import { PringsSpecialK, type PringsSpecialKOutput } from "@ltx-lab/ta";

import {
  barSource,
  calcParam,
  calcSource,
  drawLevels,
} from "./indicatorSeries";

// Inputs: Source, Signal length 1, Signal length 2.
registerIndicator<PringsSpecialKOutput, number>({
  name: "Pring's special K",
  shortName: "Special K",
  calcParams: [3, 100, 100],
  figures: [
    { key: "specialK", title: "Special K: ", type: "line" },
    { key: "signal", title: "Signal: ", type: "line" },
  ],
  calc: (dataList, indicator) => {
    const params = indicator.calcParams;
    const source = calcSource(params, 0, "close");
    const pringsSpecialK = new PringsSpecialK(
      calcParam(params, 1, 100),
      calcParam(params, 2, 100)
    );
    return dataList.map((bar) => pringsSpecialK.next(barSource(bar, source)));
  },
  draw: (params) => {
    drawLevels(params, [0]);
    return false;
  },
});
