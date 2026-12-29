import { registerIndicator } from "klinecharts";
import { EldersForceIndex } from "@ltx-lab/ta";

import { calcParam, drawLevels } from "./indicatorSeries";

type EldersForceIndexValue = { efi?: number };

// Inputs: Length.
registerIndicator<EldersForceIndexValue, number>({
  name: "Elder's force index",
  shortName: "EFI",
  series: "volume",
  calcParams: [13],
  figures: [{ key: "efi", title: "Elder force index: ", type: "line" }],
  calc: (dataList, indicator) => {
    const params = indicator.calcParams;
    const eldersForceIndex = new EldersForceIndex(calcParam(params, 0, 13));
    return dataList.map(
      (bar): EldersForceIndexValue => ({ efi: eldersForceIndex.next(bar) })
    );
  },
  draw: (params) => {
    drawLevels(params, [0]);
    return false;
  },
});
