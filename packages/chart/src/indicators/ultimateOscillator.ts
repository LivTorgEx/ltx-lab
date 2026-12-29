import { registerIndicator } from "klinecharts";
import { UltimateOscillator } from "@ltx-lab/ta";

import { calcParam } from "./indicatorSeries";

type UltimateOscillatorValue = { uo?: number };

// Inputs: Fast length, Middle length, Slow length.
registerIndicator<UltimateOscillatorValue, number>({
  name: "Ultimate oscillator",
  shortName: "UO",
  calcParams: [7, 14, 28],
  figures: [{ key: "uo", title: "Oscillator: ", type: "line" }],
  calc: (dataList, indicator) => {
    const params = indicator.calcParams;
    const ultimateOscillator = new UltimateOscillator(
      calcParam(params, 0, 7),
      calcParam(params, 1, 14),
      calcParam(params, 2, 28)
    );
    return dataList.map(
      (bar): UltimateOscillatorValue => ({ uo: ultimateOscillator.next(bar) })
    );
  },
});
