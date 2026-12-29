import { registerIndicator } from "klinecharts";
import { KaufmansAdaptiveMovingAverage } from "@ltx-lab/ta";

import { barSource, calcParam, calcSource } from "./indicatorSeries";

type KaufmansAdaptiveMovingAverageValue = { kama?: number };

// Inputs: Source, ER length, Fast length, Slow length.
registerIndicator<KaufmansAdaptiveMovingAverageValue, number>({
  name: "Kaufman's adaptive moving average",
  shortName: "KAMA",
  series: "price",
  calcParams: [3, 10, 2, 30],
  figures: [{ key: "kama", title: "KAMA: ", type: "line" }],
  calc: (dataList, indicator) => {
    const params = indicator.calcParams;
    const source = calcSource(params, 0, "close");
    const kama = new KaufmansAdaptiveMovingAverage(
      calcParam(params, 1, 10),
      calcParam(params, 2, 2),
      calcParam(params, 3, 30)
    );
    return dataList.map(
      (bar): KaufmansAdaptiveMovingAverageValue => ({
        kama: kama.next(barSource(bar, source)),
      })
    );
  },
});
