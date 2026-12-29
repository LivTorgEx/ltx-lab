import { registerIndicator } from "klinecharts";
import { MassIndex } from "@ltx-lab/ta";

import { calcParam } from "./indicatorSeries";

type MassIndexValue = { mi?: number };

// Inputs: Length.
registerIndicator<MassIndexValue, number>({
  name: "Mass index",
  shortName: "Mass index",
  calcParams: [10],
  figures: [{ key: "mi", title: "Mass index: ", type: "line" }],
  calc: (dataList, indicator) => {
    const params = indicator.calcParams;
    const massIndex = new MassIndex(calcParam(params, 0, 10));
    return dataList.map((bar): MassIndexValue => ({ mi: massIndex.next(bar) }));
  },
});
