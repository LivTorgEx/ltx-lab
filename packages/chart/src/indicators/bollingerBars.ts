import { registerIndicator } from "klinecharts";
import { BollingerBars, type BollingerBarsOutput } from "@ltx-lab/ta";

import { themeLineColor, themeToneColor } from "./indicatorSeries";

// No inputs. Each candle is repainted as a high-to-low range bar with the
// open-to-close body on top (up colour when close > open, else down).
registerIndicator<BollingerBarsOutput, number>({
  name: "Bollinger Bars",
  shortName: "Bollinger bars",
  series: "price",
  calcParams: [],
  figures: [],
  calc: (dataList) => {
    const bars = new BollingerBars();
    return dataList.map((bar) => bars.next(bar));
  },
  draw: ({ ctx, chart, indicator, xAxis, yAxis }) => {
    const { from, to } = chart.getVisibleRange();
    const width = Math.max(1, chart.getBarSpace().gapBar);
    const rangeColor = themeLineColor(chart, 0);
    const upColor = themeToneColor(chart, "up");
    const downColor = themeToneColor(chart, "down");
    ctx.save();
    for (let index = from; index < to; index += 1) {
      const row = indicator.result[index];
      if (row !== undefined) {
        const x = xAxis.convertToPixel(index) - width / 2;
        const high = yAxis.convertToPixel(row.high);
        const low = yAxis.convertToPixel(row.low);
        ctx.fillStyle = rangeColor;
        ctx.fillRect(x, high, width, Math.max(1, low - high));
        const top = yAxis.convertToPixel(Math.max(row.open, row.close));
        const bottom = yAxis.convertToPixel(Math.min(row.open, row.close));
        ctx.fillStyle = row.rising ? upColor : downColor;
        ctx.fillRect(x, top, width, Math.max(1, bottom - top));
      }
    }
    ctx.restore();
    return false;
  },
});
