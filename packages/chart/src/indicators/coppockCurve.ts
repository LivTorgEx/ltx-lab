import { registerIndicator } from "klinecharts";
import { CoppockCurve } from "@ltx-lab/ta";

import { calcParam } from "./indicatorSeries";

type CoppockCurveValue = { curve?: number };

// Inputs: WMA length, Long RoC length, Short RoC length.
registerIndicator<CoppockCurveValue, number>({
  name: "Coppock curve",
  shortName: "Coppock curve",
  calcParams: [10, 14, 11],
  figures: [{ key: "curve", title: "Coppock curve: ", type: "line" }],
  calc: (dataList, indicator) => {
    const params = indicator.calcParams;
    const coppockCurve = new CoppockCurve(
      calcParam(params, 0, 10),
      calcParam(params, 1, 14),
      calcParam(params, 2, 11)
    );
    return dataList.map(
      (bar): CoppockCurveValue => ({ curve: coppockCurve.next(bar.close) })
    );
  },
});
