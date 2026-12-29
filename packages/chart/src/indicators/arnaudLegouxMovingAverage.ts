import { registerIndicator } from "klinecharts";
import { ArnaudLegouxMovingAverage } from "@ltx-lab/ta";

import { calcParam } from "./indicatorSeries";

type ArnaudLegouxMovingAverageValue = { alma?: number };

// Inputs: Length, Offset, Sigma (of the close).
registerIndicator<ArnaudLegouxMovingAverageValue, number>({
  name: "Arnaud Legoux moving average",
  shortName: "ALMA",
  series: "price",
  calcParams: [9, 0.85, 6],
  figures: [{ key: "alma", title: "ALMA: ", type: "line" }],
  calc: (dataList, indicator) => {
    const params = indicator.calcParams;
    const alma = new ArnaudLegouxMovingAverage(
      calcParam(params, 0, 9),
      calcParam(params, 1, 0.85),
      calcParam(params, 2, 6)
    );
    return dataList.map(
      (bar): ArnaudLegouxMovingAverageValue => ({ alma: alma.next(bar.close) })
    );
  },
});
