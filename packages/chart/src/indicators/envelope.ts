import { registerIndicator } from "klinecharts";
import { Envelope, type EnvelopeOutput } from "@ltx-lab/ta";

import { barSource, calcFlag, calcParam, calcSource } from "./indicatorSeries";

// Inputs: Length, Percent, Source, Exponential (0 / 1).
registerIndicator<EnvelopeOutput, number>({
  name: "Envelope",
  shortName: "Env",
  series: "price",
  calcParams: [20, 10, 3, 0],
  figures: [
    { key: "basis", title: "Basis: ", type: "line" },
    { key: "upper", title: "Upper: ", type: "line" },
    { key: "lower", title: "Lower: ", type: "line" },
  ],
  calc: (dataList, indicator) => {
    const params = indicator.calcParams;
    const source = calcSource(params, 2, "close");
    const envelope = new Envelope(
      calcParam(params, 0, 20),
      calcParam(params, 1, 10),
      calcFlag(params, 3, false)
    );
    return dataList.map((bar) => envelope.next(barSource(bar, source)));
  },
});
