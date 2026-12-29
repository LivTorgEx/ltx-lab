import { registerIndicator } from "klinecharts";
import { UpDownVolume, type UpDownVolumeOutput } from "@ltx-lab/ta";

import { barToneStyle, themeToneColor, upDownBar } from "./indicatorSeries";

// Up volume and down volume columns, and the delta as a dash mark coloured
// by its sign. Bars with the taker split use it; other bars use
// TradingView's priceCalc side (see `UpDownVolume`).
registerIndicator<UpDownVolumeOutput, number>({
  name: "Up/down volume",
  shortName: "Up/dn vol",
  series: "volume",
  calcParams: [],
  figures: [
    {
      key: "up",
      title: "Up volume: ",
      type: "bar",
      baseValue: 0,
      styles: ({ defaultStyles }) => barToneStyle(defaultStyles, "up"),
    },
    {
      key: "down",
      title: "Down volume: ",
      type: "bar",
      baseValue: 0,
      styles: ({ defaultStyles }) => barToneStyle(defaultStyles, "down"),
    },
    {
      key: "delta",
      title: "Delta: ",
      type: "none",
      styles: ({ data, defaultStyles }) =>
        barToneStyle(
          defaultStyles,
          (data.current?.delta ?? 0) > 0 ? "up" : "down"
        ),
    },
  ],
  calc: (dataList) => {
    const volume = new UpDownVolume();
    return dataList.map((bar) => volume.next(upDownBar(bar)));
  },
  draw: ({ ctx, chart, indicator, xAxis, yAxis }) => {
    const { from, to } = chart.getVisibleRange();
    const half = Math.max(2, chart.getBarSpace().gapBar / 2);
    ctx.save();
    ctx.lineWidth = 2;
    for (let index = from; index < to; index += 1) {
      const row = indicator.result[index];
      if (row !== undefined) {
        const x = xAxis.convertToPixel(index);
        const y = yAxis.convertToPixel(row.delta);
        ctx.strokeStyle = themeToneColor(chart, row.delta > 0 ? "up" : "down");
        ctx.beginPath();
        ctx.moveTo(x - half, y);
        ctx.lineTo(x + half, y);
        ctx.stroke();
      }
    }
    ctx.restore();
    return false;
  },
});
