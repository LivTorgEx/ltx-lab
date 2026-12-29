import { registerIndicator } from "klinecharts";
import { TripleExponentialMovingAverage } from "@ltx-lab/ta";

import { calcParam } from "./indicatorSeries";

type TripleExponentialMovingAverageValue = { tema?: number };

// Inputs: Length (of the close).
registerIndicator<TripleExponentialMovingAverageValue, number>({
  name: "Triple exponential moving average",
  shortName: "TEMA",
  series: "price",
  calcParams: [9],
  figures: [{ key: "tema", title: "TEMA: ", type: "line" }],
  calc: (dataList, indicator) => {
    const tema = new TripleExponentialMovingAverage(
      calcParam(indicator.calcParams, 0, 9)
    );
    return dataList.map(
      (bar): TripleExponentialMovingAverageValue => ({
        tema: tema.next(bar.close),
      })
    );
  },
});
