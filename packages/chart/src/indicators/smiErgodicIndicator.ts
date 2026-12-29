import { registerIndicator } from "klinecharts";
import { SmiErgodicIndicator, type SmiErgodicOutput } from "@ltx-lab/ta";

import { calcParam } from "./indicatorSeries";

// Inputs: Long length, Short length, Signal line length.
registerIndicator<SmiErgodicOutput, number>({
  name: "SMI ergodic indicator",
  shortName: "SMII",
  calcParams: [20, 5, 5],
  figures: [
    { key: "smi", title: "SMI: ", type: "line" },
    { key: "signal", title: "Signal: ", type: "line" },
  ],
  calc: (dataList, indicator) => {
    const params = indicator.calcParams;
    const smiErgodicIndicator = new SmiErgodicIndicator(
      calcParam(params, 0, 20),
      calcParam(params, 1, 5),
      calcParam(params, 2, 5)
    );
    return dataList.map((bar) => smiErgodicIndicator.next(bar.close));
  },
});
