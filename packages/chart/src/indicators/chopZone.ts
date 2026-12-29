import { registerIndicator } from "klinecharts";
import { ChopZone, type ChopZoneColor, type ChopZoneOutput } from "@ltx-lab/ta";

type ChopZoneValue = ChopZoneOutput & { column?: number };

/** TradingView's documented colours of the nine Chop zone zones. */
const ZONE_COLORS: Record<ChopZoneColor, string> = {
  turquoise: "#26C6DA",
  darkGreen: "#43A047",
  paleGreen: "#A5D6A7",
  lime: "#009688",
  yellow: "#FDD835",
  lightOrange: "#FFB74D",
  orange: "#FF6D00",
  red: "#E91E63",
  darkRed: "#D50000",
};

// No inputs. A column of height 1 on every bar, coloured by the EMA34 angle.
registerIndicator<ChopZoneValue, number>({
  name: "Chop zone",
  shortName: "Chop zone",
  precision: 0,
  calcParams: [],
  minValue: 0,
  maxValue: 1,
  figures: [
    {
      key: "column",
      title: "Chop zone: ",
      type: "bar",
      baseValue: 0,
      styles: ({ data }) => {
        const zone = data.current?.zone;
        if (zone === undefined) {
          return {};
        }
        const color = ZONE_COLORS[zone];
        return { color, borderColor: color };
      },
    },
  ],
  calc: (dataList) => {
    const chop = new ChopZone();
    return dataList.map((bar): ChopZoneValue => {
      const row = chop.next(bar);
      return { ...row, column: row.zone === undefined ? undefined : 1 };
    });
  },
});
