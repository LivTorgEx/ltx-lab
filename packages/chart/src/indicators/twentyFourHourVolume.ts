import { registerIndicator } from "klinecharts";
import { TwentyFourHourVolume } from "@ltx-lab/ta";

import {
  barInterval,
  barSource,
  barVolume,
  calcSource,
} from "./indicatorSeries";

type TwentyFourHourVolumeValue = { volume24h?: number };

// Inputs: Price source (the base volume × this price). The chart's own bars
// are summed, so the value is exact on charts up to one day.
registerIndicator<TwentyFourHourVolumeValue, number>({
  name: "24-hour volume",
  shortName: "24H vol",
  series: "volume",
  calcParams: [3],
  figures: [{ key: "volume24h", title: "24H volume: ", type: "bar" }],
  calc: (dataList, indicator) => {
    const source = calcSource(indicator.calcParams, 0, "close");
    const volume = new TwentyFourHourVolume(barInterval(dataList));
    return dataList.map(
      (bar): TwentyFourHourVolumeValue => ({
        volume24h: volume.next(
          bar.timestamp,
          barSource(bar, source) * barVolume(bar)
        ),
      })
    );
  },
});
