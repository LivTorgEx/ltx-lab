import { registerIndicator } from "klinecharts";
import { visibleAveragePrice } from "@ltx-lab/ta";

import { barSource, calcSource, themeToneColor } from "./indicatorSeries";

type VisibleAveragePriceValue = { source: number };

// Inputs: Source. A line across the pane at the average source of the
// visible bars (Pine `trackprice`), redrawn on every scroll and zoom.
registerIndicator<VisibleAveragePriceValue, number>({
  name: "Visible average price",
  shortName: "Avg price",
  series: "price",
  calcParams: [3],
  figures: [],
  calc: (dataList, indicator) => {
    const source = calcSource(indicator.calcParams, 0, "close");
    return dataList.map(
      (bar): VisibleAveragePriceValue => ({ source: barSource(bar, source) })
    );
  },
  draw: ({ ctx, chart, indicator, bounding, yAxis }) => {
    const { from, to } = chart.getVisibleRange();
    const average = visibleAveragePrice(
      indicator.result.slice(from, to).map((row) => row.source)
    );
    if (average === undefined) {
      return false;
    }
    const y = Math.round(yAxis.convertToPixel(average)) + 0.5;
    ctx.save();
    ctx.strokeStyle = themeToneColor(chart, "noChange");
    ctx.setLineDash([2, 2]);
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(bounding.width, y);
    ctx.stroke();
    ctx.restore();
    return false;
  },
});
