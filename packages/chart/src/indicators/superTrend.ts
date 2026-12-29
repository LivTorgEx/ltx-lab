import { registerIndicator } from "klinecharts";
import { SuperTrend } from "@ltx-lab/ta";

import { PositionDirection } from "../types/client/direction";

type SuperTrendValue = {
  buy?: number;
  sell?: number;
};

// A price series: klinecharts gives it the symbol's price precision, and measures the price
// axis width with it.
registerIndicator<SuperTrendValue, number>({
  name: "SuperTrend",
  calcParams: [10, 3],
  series: "price",
  calc: (kLineDataList, indicator) => {
    const [period, multiplier] = indicator.calcParams;
    const superTrend = new SuperTrend(period, multiplier);

    return kLineDataList.map((kLineData): SuperTrendValue => {
      const value = superTrend.next(kLineData);

      return {
        buy: kLineData.close > value ? value : undefined,
        sell: kLineData.close < value ? value : undefined,
      };
    });
  },
  draw: ({ ctx, indicator, chart, xAxis, yAxis }) => {
    const { from, to } = chart.getVisibleRange();
    const kLineDataList = chart.getDataList();
    const result = indicator.result;
    let initialSide: PositionDirection = PositionDirection.BOTH;

    for (let i = from; i < to; i++) {
      const data = result[i];
      if (!data) {
        continue;
      }
      const kLineData = kLineDataList[i];
      const x = xAxis.convertToPixel(i);

      if (data.buy !== undefined) {
        const dataY = yAxis.convertToPixel(data.buy);
        if (initialSide !== PositionDirection.LONG) {
          const y = yAxis.convertToPixel(kLineData.low);
          ctx.stroke();
          ctx.closePath();
          ctx.fillStyle = "green";
          ctx.fillText("Buy", x - 6, y + 4);
          initialSide = PositionDirection.LONG;
          ctx.beginPath();
          ctx.setLineDash([]);
          ctx.strokeStyle = "green";
          ctx.moveTo(x, dataY);
        } else {
          ctx.lineTo(x, dataY);
        }
      } else if (data.sell !== undefined) {
        const dataY = yAxis.convertToPixel(data.sell);
        if (initialSide !== PositionDirection.SHORT) {
          const y = yAxis.convertToPixel(kLineData.high);
          ctx.stroke();
          ctx.closePath();
          ctx.fillStyle = "red";
          ctx.fillText("Sell", x - 8, y - 12);
          initialSide = PositionDirection.SHORT;
          ctx.beginPath();
          ctx.strokeStyle = "red";
          ctx.setLineDash([]);
          ctx.moveTo(x, dataY);
        } else {
          ctx.lineTo(x, dataY);
        }
      }
    }

    ctx.stroke();
    ctx.closePath();
    return false;
  },
});
