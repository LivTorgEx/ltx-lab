import { registerIndicator } from "klinecharts";
import { VolumeIndex, type VolumeIndexOutput } from "@ltx-lab/ta";

import { calcParam } from "./indicatorSeries";

// Inputs: EMA length.
registerIndicator<VolumeIndexOutput, number>({
  name: "Negative volume index",
  shortName: "NVI",
  calcParams: [255],
  figures: [
    { key: "index", title: "NVI: ", type: "line" },
    { key: "ema", title: "NVI-based EMA: ", type: "line" },
  ],
  calc: (dataList, indicator) => {
    const index = new VolumeIndex(
      "negative",
      calcParam(indicator.calcParams, 0, 255)
    );
    return dataList.map((bar) => index.next(bar));
  },
});
