import { registerIndicator } from "klinecharts";
import {
  PriceMomentumOscillator,
  type PriceMomentumOscillatorOutput,
} from "@ltx-lab/ta";

import {
  barSource,
  calcParam,
  calcSource,
  drawLevels,
} from "./indicatorSeries";

// Inputs: Source, Length 1, Length 2, Signal length.
registerIndicator<PriceMomentumOscillatorOutput, number>({
  name: "Price momentum oscillator",
  shortName: "PMO",
  calcParams: [3, 35, 20, 10],
  figures: [
    { key: "pmo", title: "PMO: ", type: "line" },
    { key: "signal", title: "Signal: ", type: "line" },
  ],
  calc: (dataList, indicator) => {
    const params = indicator.calcParams;
    const source = calcSource(params, 0, "close");
    const priceMomentumOscillator = new PriceMomentumOscillator(
      calcParam(params, 1, 35),
      calcParam(params, 2, 20),
      calcParam(params, 3, 10)
    );
    return dataList.map((bar) =>
      priceMomentumOscillator.next(barSource(bar, source))
    );
  },
  draw: (params) => {
    drawLevels(params, [0]);
    return false;
  },
});
