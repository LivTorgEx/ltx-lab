import { registerIndicator } from "klinecharts";
import { ChaikinOscillator } from "@ltx-lab/ta";

import { calcParam, drawLevels } from "./indicatorSeries";

type ChaikinOscillatorValue = { osc?: number };

// Inputs: Fast length, Slow length.
registerIndicator<ChaikinOscillatorValue, number>({
  name: "Chaikin oscillator",
  shortName: "Chaikin osc",
  series: "volume",
  calcParams: [3, 10],
  figures: [{ key: "osc", title: "Chaikin oscillator: ", type: "line" }],
  calc: (dataList, indicator) => {
    const params = indicator.calcParams;
    const chaikinOscillator = new ChaikinOscillator(
      calcParam(params, 0, 3),
      calcParam(params, 1, 10)
    );
    return dataList.map(
      (bar): ChaikinOscillatorValue => ({ osc: chaikinOscillator.next(bar) })
    );
  },
  draw: (params) => {
    drawLevels(params, [0]);
    return false;
  },
});
