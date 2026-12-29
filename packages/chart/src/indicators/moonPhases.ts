import { registerIndicator } from "klinecharts";
import { MoonPhases, type MoonPhasesOutput } from "@ltx-lab/ta";

import {
  chartTimeframe,
  themeLineColor,
  themeToneColor,
} from "./indicatorSeries";

// No inputs (TradingView's two inputs are the waxing and waning colours:
// here the theme's first line colour and its neutral colour). Each bar's
// background shows the phase at its close; a new moon is a circle above the
// bar, a full moon a circle below it.
registerIndicator<MoonPhasesOutput, number>({
  name: "Moon phases",
  shortName: "Moon phases",
  series: "price",
  calcParams: [],
  figures: [],
  calc: (dataList) => {
    const moon = new MoonPhases();
    const interval = chartTimeframe(dataList);
    return dataList.map((bar) => moon.next(bar.timestamp + interval));
  },
  draw: (params) => {
    const { ctx, chart, indicator, bounding, xAxis, yAxis } = params;
    const bars = chart.getDataList();
    const { from, to } = chart.getVisibleRange();
    const space = chart.getBarSpace();
    const waxing = themeLineColor(chart, 0);
    const waning = themeToneColor(chart, "noChange");
    const radius = Math.max(3, Math.min(6, space.bar / 2));
    ctx.save();
    for (let index = from; index < to; index += 1) {
      const row = indicator.result[index];
      const bar = bars[index];
      if (row !== undefined && bar !== undefined) {
        const x = xAxis.convertToPixel(index);
        ctx.globalAlpha = 0.05;
        ctx.fillStyle = row.phase === 1 ? waxing : waning;
        ctx.fillRect(x - space.halfBar, 0, space.bar, bounding.height);
        if (row.event !== undefined) {
          const y =
            row.event === 1
              ? yAxis.convertToPixel(bar.high) - radius - 4
              : yAxis.convertToPixel(bar.low) + radius + 4;
          ctx.globalAlpha = 0.5;
          ctx.fillStyle = row.event === 1 ? waxing : waning;
          ctx.beginPath();
          ctx.arc(x, y, radius, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
    ctx.restore();
    return false;
  },
});
