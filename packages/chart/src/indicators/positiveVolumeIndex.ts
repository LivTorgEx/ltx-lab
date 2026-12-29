import { registerIndicator } from "klinecharts";
import { VolumeIndex, type VolumeIndexOutput } from "@ltx-lab/ta";

import { calcParam } from "./indicatorSeries";

// Inputs: EMA length.
registerIndicator<VolumeIndexOutput, number>({
  name: "Positive volume index",
  shortName: "PVI",
  calcParams: [255],
  figures: [
    { key: "index", title: "PVI: ", type: "line" },
    { key: "ema", title: "PVI-based EMA: ", type: "line" },
  ],
  calc: (dataList, indicator) => {
    const index = new VolumeIndex(
      "positive",
      calcParam(indicator.calcParams, 0, 255)
    );
    return dataList.map((bar) => index.next(bar));
  },
});
