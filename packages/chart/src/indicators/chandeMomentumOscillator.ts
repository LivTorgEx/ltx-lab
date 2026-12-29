import { registerIndicator } from "klinecharts";
import { ChandeMomentumOscillator } from "@ltx-lab/ta";

import {
  barSource,
  calcParam,
  calcSource,
  drawLevels,
} from "./indicatorSeries";

type ChandeMomentumOscillatorValue = { cmo?: number };

// Inputs: Length, Source.
registerIndicator<ChandeMomentumOscillatorValue, number>({
  name: "Chande momentum oscillator",
  shortName: "ChandeMO",
  calcParams: [9, 3],
  figures: [{ key: "cmo", title: "Chande MO: ", type: "line" }],
  calc: (dataList, indicator) => {
    const params = indicator.calcParams;
    const source = calcSource(params, 1, "close");
    const chandeMomentumOscillator = new ChandeMomentumOscillator(
      calcParam(params, 0, 9)
    );
    return dataList.map(
      (bar): ChandeMomentumOscillatorValue => ({
        cmo: chandeMomentumOscillator.next(barSource(bar, source)),
      })
    );
  },
  draw: (params) => {
    drawLevels(params, [0]);
    return false;
  },
});
