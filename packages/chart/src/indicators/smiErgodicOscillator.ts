import { registerIndicator } from "klinecharts";
import { SmiErgodicIndicator } from "@ltx-lab/ta";

import { barToneStyle, calcParam } from "./indicatorSeries";

type SmiErgodicOscillatorValue = { osc?: number };

// Inputs: Long length, Short length, Signal line length. One-colour
// histogram (TradingView draws it in its red).
registerIndicator<SmiErgodicOscillatorValue, number>({
  name: "SMI ergodic oscillator",
  shortName: "SMIO",
  precision: 4,
  calcParams: [20, 5, 5],
  figures: [
    {
      key: "osc",
      title: "SMI ergodic oscillator: ",
      type: "bar",
      baseValue: 0,
      styles: ({ defaultStyles }) => barToneStyle(defaultStyles, "down"),
    },
  ],
  calc: (dataList, indicator) => {
    const params = indicator.calcParams;
    const smi = new SmiErgodicIndicator(
      calcParam(params, 0, 20),
      calcParam(params, 1, 5),
      calcParam(params, 2, 5)
    );
    return dataList.map(
      (bar): SmiErgodicOscillatorValue => ({
        osc: smi.next(bar.close).oscillator,
      })
    );
  },
});
