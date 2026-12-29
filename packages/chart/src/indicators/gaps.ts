import { registerIndicator } from "klinecharts";
import { Gaps, type Gap } from "@ltx-lab/ta";

import {
  calcFlag,
  calcParam,
  drawPixelBox,
  themeToneColor,
} from "./indicatorSeries";

type GapsValue = { gaps: readonly Gap[] | undefined };

// Inputs: Close gaps partially, Max number of gaps, Minimal deviation %,
// Limit max gap trail length (bars) and its length. Boxes are computed over
// all bars, so only the last row carries them. Down gaps take the theme's
// down colour, up gaps its up colour (TradingView's 85 % transparent fill).
registerIndicator<GapsValue, number>({
  name: "Gaps",
  shortName: "Gaps",
  series: "price",
  calcParams: [0, 15, 30, 0, 300],
  figures: [],
  calc: (dataList, indicator) => {
    const params = indicator.calcParams;
    const gaps = new Gaps({
      closePartially: calcFlag(params, 0, false),
      maxGaps: Math.max(1, Math.floor(calcParam(params, 1, 15))),
      minimalDeviation: calcParam(params, 2, 30),
      maxTrailLength: calcFlag(params, 3, false)
        ? Math.max(1, Math.floor(calcParam(params, 4, 300)))
        : undefined,
    });
    for (const bar of dataList) {
      gaps.next(bar);
    }
    const list = gaps.gaps();
    return dataList.map(
      (_, index): GapsValue => ({
        gaps: index === dataList.length - 1 ? list : undefined,
      })
    );
  },
  draw: (params) => {
    const { ctx, chart, indicator, bounding, xAxis, yAxis } = params;
    const gaps = indicator.result[indicator.result.length - 1]?.gaps ?? [];
    const up = themeToneColor(chart, "up");
    const down = themeToneColor(chart, "down");
    for (const gap of gaps) {
      const color = gap.down ? down : up;
      for (const box of gap.boxes) {
        if (!box.deleted) {
          drawPixelBox(
            ctx,
            {
              left: xAxis.convertToPixel(box.left),
              right: box.extendRight
                ? bounding.width
                : xAxis.convertToPixel(box.right),
              top: yAxis.convertToPixel(box.top),
              bottom: yAxis.convertToPixel(box.bottom),
            },
            { color, alpha: 0.15 },
            { color }
          );
        }
      }
    }
    return false;
  },
});
