import { registerIndicator } from "klinecharts";
import { UpDownVolume } from "@ltx-lab/ta";

import { drawLevels, upDownBar } from "./indicatorSeries";

type NetVolumeValue = { delta?: number };

// The up volume minus the down volume of each bar (see `UpDownVolume`).
registerIndicator<NetVolumeValue, number>({
  name: "Net volume",
  shortName: "Net volume",
  series: "volume",
  calcParams: [],
  figures: [{ key: "delta", title: "Net volume: ", type: "line" }],
  calc: (dataList) => {
    const volume = new UpDownVolume();
    return dataList.map(
      (bar): NetVolumeValue => ({
        delta: volume.next(upDownBar(bar)).delta,
      })
    );
  },
  draw: (params) => {
    drawLevels(params, [0]);
    return false;
  },
});
