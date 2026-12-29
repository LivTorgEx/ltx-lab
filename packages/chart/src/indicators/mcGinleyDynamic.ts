import { registerIndicator } from "klinecharts";
import { McGinleyDynamic } from "@ltx-lab/ta";

import { calcParam } from "./indicatorSeries";

type McGinleyDynamicValue = { mg?: number };

// Inputs: Length (of the close).
registerIndicator<McGinleyDynamicValue, number>({
  name: "McGinley dynamic",
  shortName: "McGinley dynamic",
  series: "price",
  calcParams: [14],
  figures: [{ key: "mg", title: "McGinley dynamic: ", type: "line" }],
  calc: (dataList, indicator) => {
    const mg = new McGinleyDynamic(calcParam(indicator.calcParams, 0, 14));
    return dataList.map(
      (bar): McGinleyDynamicValue => ({ mg: mg.next(bar.close) })
    );
  },
});
