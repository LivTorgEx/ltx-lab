import { registerIndicator } from "klinecharts";
import { AverageDailyRange } from "@ltx-lab/ta";

import { calcParam } from "./indicatorSeries";

type AverageDailyRangeValue = { adr?: number };

// Inputs: Length.
registerIndicator<AverageDailyRangeValue, number>({
  name: "Average daily range",
  shortName: "ADR",
  calcParams: [14],
  figures: [{ key: "adr", title: "ADR: ", type: "line" }],
  calc: (dataList, indicator) => {
    const params = indicator.calcParams;
    const averageDailyRange = new AverageDailyRange(calcParam(params, 0, 14));
    return dataList.map(
      (bar): AverageDailyRangeValue => ({ adr: averageDailyRange.next(bar) })
    );
  },
});
