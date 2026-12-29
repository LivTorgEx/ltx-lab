import { registerIndicator } from "klinecharts";
import { Aroon, type AroonOutput } from "@ltx-lab/ta";

import { calcParam } from "./indicatorSeries";

// Inputs: Length. A 0 to 100 oscillator: 2 decimals (legend, scale, last-value and crosshair
// labels), as RSI.
registerIndicator<AroonOutput, number>({
  name: "Aroon",
  shortName: "Aroon",
  calcParams: [14],
  precision: 2,
  figures: [
    { key: "up", title: "Aroon up: ", type: "line" },
    { key: "down", title: "Aroon down: ", type: "line" },
  ],
  calc: (dataList, indicator) => {
    const params = indicator.calcParams;
    const aroon = new Aroon(calcParam(params, 0, 14));
    return dataList.map((bar) => aroon.next(bar));
  },
});
