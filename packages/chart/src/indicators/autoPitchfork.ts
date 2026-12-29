import { registerIndicator } from "klinecharts";
import {
  AUTO_PITCHFORK_LEVELS,
  AutoPitchfork,
  PITCHFORK_TYPES,
  pitchforkLevelLines,
  pitchforkMedian,
  type PitchforkLine,
  type PitchforkPoints,
} from "@ltx-lab/ta";

import {
  calcFlag,
  calcParam,
  fillPixelLines,
  strokePixelLine,
  themeLineColor,
  type LineExtend,
  type PixelLine,
} from "./indicatorSeries";

type AutoPitchforkValue = { points: PitchforkPoints | undefined };

// Inputs: Depth, Type (Original / Schiff / Modified Schiff / Inside as
// 0–3), Background transparency, Extend left, then each of the 9 levels as
// a pair (show, value) in TradingView's order.
registerIndicator<AutoPitchforkValue, number>({
  name: "Auto pitchfork",
  shortName: "Auto pitchfork",
  series: "price",
  calcParams: [
    10,
    0,
    85,
    0,
    ...AUTO_PITCHFORK_LEVELS.flatMap((level) => [
      level.shown ? 1 : 0,
      level.value,
    ]),
  ],
  figures: [],
  calc: (dataList, indicator) => {
    const pitchfork = new AutoPitchfork(
      Math.max(2, Math.floor(calcParam(indicator.calcParams, 0, 10)))
    );
    return dataList.map(
      (bar): AutoPitchforkValue => ({ points: pitchfork.next(bar) })
    );
  },
  draw: (params) => {
    const { ctx, chart, indicator, bounding, xAxis, yAxis } = params;
    const points = indicator.result[indicator.result.length - 1]?.points;
    if (points === undefined) {
      return false;
    }
    const calcParams = indicator.calcParams;
    const type =
      PITCHFORK_TYPES[Math.floor(calcParam(calcParams, 1, 0))] ?? "original";
    const transparency = Math.min(
      100,
      Math.max(0, calcParam(calcParams, 2, 85))
    );
    const fillAlpha = (100 - transparency) / 100;
    const extend: LineExtend = calcFlag(calcParams, 3, false)
      ? "both"
      : "right";
    const width = bounding.width;
    const pixelLine = (
      line: PitchforkLine,
      lineExtend: LineExtend
    ): PixelLine => ({
      x1: xAxis.convertToPixel(line.start.index),
      y1: yAxis.convertToPixel(line.start.price),
      x2: xAxis.convertToPixel(line.end.index),
      y2: yAxis.convertToPixel(line.end.price),
      extend: lineExtend,
    });
    const median = pitchforkMedian(type, points);
    // Levels: each one's two lines, filled to the previous shown level's
    // lines (the first shown level is filled between its own two lines).
    let previous: [PixelLine, PixelLine] | undefined;
    const strokes: { line: PixelLine; color: string }[] = [];
    AUTO_PITCHFORK_LEVELS.forEach((level, index) => {
      if (!calcFlag(calcParams, 4 + index * 2, level.shown)) {
        return;
      }
      const value = calcParam(calcParams, 5 + index * 2, level.value);
      const [first, second] = pitchforkLevelLines(points, median, value);
      const lines: [PixelLine, PixelLine] = [
        pixelLine(first, extend),
        pixelLine(second, extend),
      ];
      const color = themeLineColor(chart, index + 1);
      if (previous === undefined) {
        fillPixelLines(ctx, width, lines[0], lines[1], color, fillAlpha);
      } else {
        fillPixelLines(ctx, width, lines[0], previous[0], color, fillAlpha);
        fillPixelLines(ctx, width, lines[1], previous[1], color, fillAlpha);
      }
      strokes.push({ line: lines[0], color }, { line: lines[1], color });
      previous = lines;
    });
    for (const stroke of strokes) {
      strokePixelLine(ctx, width, stroke.line, stroke.color);
    }
    const medianColor = themeLineColor(chart, 0);
    strokePixelLine(ctx, width, pixelLine(median, extend), medianColor);
    const { first, second, third } = points;
    strokePixelLine(
      ctx,
      width,
      pixelLine({ start: second, end: third }, "none"),
      medianColor
    );
    if (type !== "original") {
      strokePixelLine(
        ctx,
        width,
        pixelLine({ start: first, end: second }, "none"),
        medianColor
      );
    }
    if (type === "inside") {
      const middle = {
        index: Math.round((second.index + first.index) / 2),
        price: (second.price + first.price) / 2,
      };
      strokePixelLine(
        ctx,
        width,
        pixelLine({ start: middle, end: third }, "none"),
        medianColor
      );
    }
    return false;
  },
});
