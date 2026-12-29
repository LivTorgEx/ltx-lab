import { registerIndicator } from "klinecharts";
import { DetrendedPriceOscillator } from "@ltx-lab/ta";

import {
  calcFlag,
  calcParam,
  drawLevels,
  shiftSeries,
} from "./indicatorSeries";

type DetrendedPriceOscillatorValue = { dpo?: number };

// Inputs: Length, Centered (0 / 1). A centered DPO is drawn barsBack bars to
// the left.
registerIndicator<DetrendedPriceOscillatorValue, number>({
  name: "Detrended price oscillator",
  shortName: "DPO",
  calcParams: [21, 0],
  figures: [{ key: "dpo", title: "DPO: ", type: "line" }],
  calc: (dataList, indicator) => {
    const params = indicator.calcParams;
    const centered = calcFlag(params, 1, false);
    const dpo = new DetrendedPriceOscillator(
      calcParam(params, 0, 21),
      centered
    );
    const values = dataList.map((bar) => dpo.next(bar.close));
    return shiftSeries(values, centered ? -dpo.barsBack : 0, undefined).map(
      (value): DetrendedPriceOscillatorValue => ({ dpo: value })
    );
  },
  draw: (params) => {
    drawLevels(params, [0]);
    return false;
  },
});
