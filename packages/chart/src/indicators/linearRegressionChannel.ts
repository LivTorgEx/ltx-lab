import { registerIndicator } from "klinecharts";
import { linearRegressionChannel } from "@ltx-lab/ta";

import {
  barSource,
  calcFlag,
  calcParam,
  calcSource,
  drawPriceLabel,
  themeLineColor,
  themeToneColor,
} from "./indicatorSeries";

type LinearRegressionChannelValue = { source: number };

// Inputs: Length, Source, Upper deviation (0 / 1) and multiplier, Lower
// deviation (0 / 1) and multiplier, Show Pearson's R, Extend lines left,
// Extend lines right. The channel is drawn over the last Length bars.
registerIndicator<LinearRegressionChannelValue, number>({
  name: "Linear regression channel",
  shortName: "Lin reg channel",
  series: "price",
  calcParams: [100, 3, 1, 2, 1, 2, 1, 0, 1],
  figures: [],
  calc: (dataList, indicator) => {
    const source = calcSource(indicator.calcParams, 1, "close");
    return dataList.map(
      (bar): LinearRegressionChannelValue => ({
        source: barSource(bar, source),
      })
    );
  },
  draw: (params) => {
    const { ctx, chart, indicator, bounding, xAxis, yAxis } = params;
    const calcParams = indicator.calcParams;
    const length = Math.floor(calcParam(calcParams, 0, 100));
    const bars = chart.getDataList();
    const last = bars.length - 1;
    const window = bars.slice(Math.max(0, bars.length - length)).reverse();
    const channel = linearRegressionChannel({
      source: indicator.result
        .slice(Math.max(0, bars.length - length))
        .reverse()
        .map((row) => row.source),
      high: window.map((bar) => bar.high),
      low: window.map((bar) => bar.low),
      length,
      upper: {
        useDeviation: calcFlag(calcParams, 2, true),
        multiplier: calcParam(calcParams, 3, 2),
      },
      lower: {
        useDeviation: calcFlag(calcParams, 4, true),
        multiplier: calcParam(calcParams, 5, 2),
      },
    });
    if (channel === undefined) {
      return false;
    }
    const first = last - length + 1;
    const extendLeft = calcFlag(calcParams, 7, false);
    const extendRight = calcFlag(calcParams, 8, true);
    const x1 = xAxis.convertToPixel(first);
    const x2 = xAxis.convertToPixel(last);
    const pointAt = (start: number, end: number, x: number) =>
      x2 === x1 ? start : start + ((end - start) * (x - x1)) / (x2 - x1);
    const fromX = extendLeft ? 0 : x1;
    const toX = extendRight ? bounding.width : x2;
    const line = (start: number, end: number) => ({
      from: yAxis.convertToPixel(pointAt(start, end, fromX)),
      to: yAxis.convertToPixel(pointAt(start, end, toX)),
    });
    const base = line(channel.startPrice, channel.endPrice);
    const upper = line(channel.upperStartPrice, channel.upperEndPrice);
    const lower = line(channel.lowerStartPrice, channel.lowerEndPrice);
    ctx.save();
    const band = (a: typeof base, b: typeof base, color: string) => {
      ctx.globalAlpha = 0.1;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(fromX, a.from);
      ctx.lineTo(toX, a.to);
      ctx.lineTo(toX, b.to);
      ctx.lineTo(fromX, b.from);
      ctx.closePath();
      ctx.fill();
      ctx.globalAlpha = 1;
    };
    band(upper, base, themeToneColor(chart, "up"));
    band(base, lower, themeToneColor(chart, "down"));
    const stroke = (points: typeof base, color: string) => {
      ctx.strokeStyle = color;
      ctx.beginPath();
      ctx.moveTo(fromX, points.from);
      ctx.lineTo(toX, points.to);
      ctx.stroke();
    };
    stroke(upper, themeLineColor(chart, 0));
    stroke(base, themeLineColor(chart, 1));
    stroke(lower, themeLineColor(chart, 0));
    ctx.restore();
    if (calcFlag(calcParams, 6, true)) {
      drawPriceLabel(
        params,
        first,
        channel.lowerStartPrice,
        String(channel.pearsonR),
        "below"
      );
    }
    return false;
  },
});
