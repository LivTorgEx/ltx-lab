import {
  getFigureClass,
  Indicator,
  KLineData,
  registerIndicator,
} from "klinecharts";
import { ZigZag } from "@ltx-lab/ta";

type ZigZagValue = {
  price: number;
};

// A price series: klinecharts gives it the symbol's price precision, and measures the price
// axis width with it.
registerIndicator({
  name: "ZigZag",
  calcParams: [1.5, 10],
  series: "price",
  calc: (
    kLineDataList: KLineData[],
    indicator: Indicator<ZigZagValue | undefined, number>
  ) => {
    const [threshold, depth] = indicator.calcParams;
    const nextZigZag = new ZigZag(threshold, depth);
    const result: (ZigZagValue | undefined)[] = Array.from({
      length: kLineDataList.length,
    });

    kLineDataList.forEach((kLineData) => {
      const nextPrice = nextZigZag.next(kLineData);

      if (nextPrice) {
        result[nextPrice.index] = { price: nextPrice.price };
      }
    });

    if (nextZigZag.lastPoint) {
      result[nextZigZag.lastPoint.index] = {
        price: nextZigZag.lastPoint.price,
      };
    }
    if (nextZigZag.endPoint) {
      result[nextZigZag.endPoint.index] = {
        price: nextZigZag.endPoint.price,
      };
    }
    return result;
  },
  draw: ({ ctx, chart, indicator, xAxis, yAxis }) => {
    const { from, to } = chart.getVisibleRange();
    const defaultStyles = chart.getStyles().indicator;
    const coordinates = [];
    const { result } = indicator;
    const Figure = getFigureClass("line");
    if (!Figure) {
      return false;
    }

    for (let i = from - 1; i > 0; i--) {
      const data = result[i];
      if (data) {
        coordinates.push({
          x: xAxis.convertToPixel(i),
          y: yAxis.convertToPixel(data.price),
        });
        break;
      }
    }

    for (let i = from; result.length > i; i++) {
      const data = result[i];
      if (data) {
        coordinates.push({
          x: xAxis.convertToPixel(i),
          y: yAxis.convertToPixel(data.price),
        });

        if (i > to && coordinates.length > 2) {
          break;
        }
      }
    }

    new Figure({
      name: "line",
      attrs: [{ coordinates }],
      styles: { ...defaultStyles.lines[0], size: 2, color: "#2962FF" },
    }).draw(ctx);

    return false;
  },
});
