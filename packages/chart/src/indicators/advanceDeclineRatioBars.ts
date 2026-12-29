import { registerIndicator } from "klinecharts";
import { AdvanceDeclineRatioBars } from "@ltx-lab/ta";

import { calcParam, drawLevels } from "./indicatorSeries";

type AdvanceDeclineRatioBarsValue = { ratio?: number };

// Inputs: Length.
registerIndicator<AdvanceDeclineRatioBarsValue, number>({
  name: "Advance-decline ratio (bars)",
  shortName: "ADR (bars)",
  precision: 2,
  calcParams: [9],
  figures: [{ key: "ratio", title: "ADR_B: ", type: "line" }],
  calc: (dataList, indicator) => {
    const params = indicator.calcParams;
    const advanceDeclineRatioBars = new AdvanceDeclineRatioBars(
      calcParam(params, 0, 9)
    );
    return dataList.map(
      (bar): AdvanceDeclineRatioBarsValue => ({
        ratio: advanceDeclineRatioBars.next(bar),
      })
    );
  },
  draw: (params) => {
    drawLevels(params, [1]);
    return false;
  },
});
