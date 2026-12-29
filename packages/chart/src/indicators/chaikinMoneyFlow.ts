import { registerIndicator } from "klinecharts";
import { ChaikinMoneyFlow } from "@ltx-lab/ta";

import { calcParam, drawLevels } from "./indicatorSeries";

type ChaikinMoneyFlowValue = { cmf?: number };

// Inputs: Length.
registerIndicator<ChaikinMoneyFlowValue, number>({
  name: "Chaikin money flow",
  shortName: "CMF",
  precision: 2,
  calcParams: [20],
  figures: [{ key: "cmf", title: "CMF: ", type: "line" }],
  calc: (dataList, indicator) => {
    const params = indicator.calcParams;
    const chaikinMoneyFlow = new ChaikinMoneyFlow(calcParam(params, 0, 20));
    return dataList.map(
      (bar): ChaikinMoneyFlowValue => ({ cmf: chaikinMoneyFlow.next(bar) })
    );
  },
  draw: (params) => {
    drawLevels(params, [0]);
    return false;
  },
});
