import { registerIndicator } from "klinecharts";
import { AroonOscillator } from "@ltx-lab/ta";

import { barToneStyle, calcParam, drawLevels } from "./indicatorSeries";

type AroonOscillatorValue = { osc?: number };

// Inputs: Length. The line is up-coloured at or above 0, down-coloured below.
registerIndicator<AroonOscillatorValue, number>({
  name: "Aroon oscillator",
  shortName: "Aroon osc",
  calcParams: [14],
  figures: [
    {
      key: "osc",
      title: "Oscillator: ",
      type: "line",
      styles: ({ data, defaultStyles }) => {
        const osc = data.current?.osc;
        return osc === undefined
          ? {}
          : barToneStyle(defaultStyles, osc >= 0 ? "up" : "down");
      },
    },
  ],
  calc: (dataList, indicator) => {
    const aroon = new AroonOscillator(calcParam(indicator.calcParams, 0, 14));
    return dataList.map(
      (bar): AroonOscillatorValue => ({ osc: aroon.next(bar) })
    );
  },
  draw: (params) => {
    drawLevels(params, [0, 90, -90]);
    return false;
  },
});
