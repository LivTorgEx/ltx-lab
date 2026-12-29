import { registerIndicator } from "klinecharts";
import { ChandelierExit } from "@ltx-lab/ta";

import { PositionDirection } from "../types/client/direction";

type ChandelierExitValue = {
  ceLong?: number;
  ceShort?: number;
  direction: PositionDirection;
  long: number;
  short: number;
};

// A price series: klinecharts gives it the symbol's price precision (legend, last-value and
// crosshair labels, and the price axis width).
registerIndicator<ChandelierExitValue, number>({
  name: "CE",
  series: "price",
  calcParams: [22, 3],
  figures: [
    {
      key: "ceLong",
      title: "Long: ",
      type: "line",
      styles: ({ defaultStyles }) => {
        return { color: defaultStyles!.circles[0].upColor, size: 2 };
      },
    },
    {
      key: "ceShort",
      title: "Short: ",
      type: "line",
      styles: ({ defaultStyles }) => {
        return { color: defaultStyles!.circles[0].downColor, size: 2 };
      },
    },
  ],
  calc: (kLineDataList, indicator) => {
    const [period, multiplier] = indicator.calcParams;
    const nextCE = new ChandelierExit(period, multiplier);

    let prevValue: ChandelierExitValue | undefined = undefined;

    return kLineDataList.map((input): ChandelierExitValue => {
      const value = nextCE.next(input);

      const long = prevValue?.long ?? value.long;
      const short = prevValue?.short ?? value.short;

      let direction: PositionDirection =
        prevValue?.direction ?? PositionDirection.BOTH;

      if (input.close > short) {
        direction = PositionDirection.LONG;
      } else if (input.close < long) {
        direction = PositionDirection.SHORT;
      }

      prevValue = {
        ...value,
        ceLong: direction === PositionDirection.LONG ? value.long : undefined,
        ceShort:
          direction === PositionDirection.SHORT ? value.short : undefined,
        direction,
      };
      return prevValue;
    });
  },
});
