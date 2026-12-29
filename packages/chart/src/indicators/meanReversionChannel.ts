import { registerIndicator } from "klinecharts";
import {
  MeanReversionChannel,
  type MeanReversionChannelValue,
} from "@ltx-lab/ta";

// A price series: klinecharts gives it the symbol's price precision (legend, last-value and
// crosshair labels, and the price axis width).
registerIndicator<MeanReversionChannelValue, number>({
  name: "MRC",
  calcParams: [200, 1, 1.77, 2.415, 3.04],
  figures: [
    {
      key: "meanLine",
      title: "Line:",
      type: "line",
      styles: () => ({ color: "#f4c730", size: 2 }),
    },
    {
      key: "upBig",
      type: "line",
      styles: () => ({ color: "rgba(255, 82, 82, 0.4)", size: 1 }),
    },
    {
      key: "upOuter",
      type: "line",
      styles: () => ({ color: "rgba(255, 82, 82, 0.6)", size: 2 }),
    },
    {
      key: "upSmall",
      type: "line",
      styles: () => ({ color: "rgba(255, 82, 82, 0.4)", size: 1 }),
    },
    {
      key: "upInner",
      type: "line",
      styles: () => ({ color: "rgba(255, 82, 82, 0.8)", size: 2 }),
    },
    {
      key: "downInner",
      type: "line",
      styles: () => ({ color: "rgba(76, 175, 80, 0.6)", size: 2 }),
    },
    {
      key: "downSmall",
      type: "line",
      styles: () => ({ color: "rgba(76, 175, 80, 0.4)", size: 1 }),
    },
    {
      key: "downOuter",
      type: "line",
      styles: () => ({ color: "rgba(76, 175, 80, 0.8)", size: 2 }),
    },
    {
      key: "downBig",
      type: "line",
      styles: () => ({ color: "rgba(76, 175, 80, 0.4)", size: 1 }),
    },
  ],
  series: "price",
  calc: (kLineDataList, indicator) => {
    const [period, inner, small, outer, big] = indicator.calcParams as number[];
    const nextAtr = new MeanReversionChannel(period, inner, small, outer, big);

    return kLineDataList.map((kLineData) => nextAtr.next(kLineData));
  },
});
