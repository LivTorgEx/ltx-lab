import { registerIndicator } from "klinecharts";
import { BullBearPower } from "@ltx-lab/ta";

import { barToneStyle, calcParam, drawLevels } from "./indicatorSeries";

type BullBearPowerValue = { bbp?: number };

// Inputs: Length. Columns up at or above 0, down below.
registerIndicator<BullBearPowerValue, number>({
  name: "Bull bear power",
  shortName: "BBP",
  calcParams: [13],
  figures: [
    {
      key: "bbp",
      title: "BBPower: ",
      type: "bar",
      baseValue: 0,
      styles: ({ data, defaultStyles }) => {
        const bbp = data.current?.bbp;
        return bbp === undefined
          ? {}
          : barToneStyle(defaultStyles, bbp >= 0 ? "up" : "down");
      },
    },
  ],
  calc: (dataList, indicator) => {
    const power = new BullBearPower(calcParam(indicator.calcParams, 0, 13));
    return dataList.map(
      (bar): BullBearPowerValue => ({ bbp: power.next(bar) })
    );
  },
  draw: (params) => {
    drawLevels(params, [0]);
    return false;
  },
});
