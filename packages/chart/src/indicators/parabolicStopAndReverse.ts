import { registerIndicator, utils } from "klinecharts";
import { ParabolicStopAndReverse } from "@ltx-lab/ta";

type ParabolicStopAndReverseValue = {
  pSAR: number;
  high: number;
  low: number;
};

registerIndicator<ParabolicStopAndReverseValue, number>({
  name: "pSAR",
  shortName: "pSAR",
  calcParams: [0.02, 0.02, 0.2],
  series: "price",
  precision: 12,
  shouldOhlc: true,
  figures: [
    {
      key: "pSAR",
      title: "SAR: ",
      type: "circle",
      styles: ({ data, indicator, defaultStyles }) => {
        const { current } = data;
        const sar = current?.pSAR ?? Number.MIN_SAFE_INTEGER;
        const halfHL = ((current?.high ?? 0) + (current?.low ?? 0)) / 2;
        const color =
          sar < halfHL
            ? (utils.formatValue(
                indicator.styles,
                "circles[0].upColor",
                defaultStyles!.circles[0].upColor
              ) as string)
            : (utils.formatValue(
                indicator.styles,
                "circles[0].downColor",
                defaultStyles!.circles[0].downColor
              ) as string);
        return { color };
      },
    },
  ],
  calc: (kLineDataList, indicator) => {
    const [start, increment, maximum] = indicator.calcParams;
    const nextAtr = new ParabolicStopAndReverse(start, increment, maximum);

    return kLineDataList.map((kLineData, idx) => ({
      pSAR:
        idx === 0
          ? nextAtr.initializeWithCandle(kLineData)
          : nextAtr.next(kLineData),
      high: kLineData.high,
      low: kLineData.low,
    }));
  },
});
