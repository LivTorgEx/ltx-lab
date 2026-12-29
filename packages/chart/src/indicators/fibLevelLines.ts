// The level lines of the Auto fib retracement and Auto fib extension
// registrations: their shared inputs and how the levels are drawn.
import type { IndicatorDrawParams } from "klinecharts";

import {
  calcFlag,
  calcParam,
  drawPlainText,
  fillPixelLines,
  strokePixelLine,
  themeLineColor,
  type LineExtend,
  type PixelLine,
} from "./indicatorSeries";

const EXTENDS: readonly LineExtend[] = ["none", "left", "right", "both"];

export type FibLevelOptions = {
  extend: LineExtend;
  showPrices: boolean;
  showLevels: boolean;
  /** Levels format "Percent" (else "Values"). */
  percent: boolean;
  /** Labels position "Right" (else "Left"). */
  labelsRight: boolean;
  /** Opacity of the fills: 1 − Background transparency. */
  fillAlpha: number;
};

/**
 * The inputs Extend, Show prices, Show levels, Levels format, Labels
 * position and Background transparency, stored from `calcParams[first]` on.
 */
export function fibLevelOptions(
  params: readonly number[],
  first: number
): FibLevelOptions {
  const transparency = Math.min(
    100,
    Math.max(0, calcParam(params, first + 5, 85))
  );
  return {
    extend: EXTENDS[Math.floor(calcParam(params, first, 2))] ?? "right",
    showPrices: calcFlag(params, first + 1, true),
    showLevels: calcFlag(params, first + 2, true),
    percent: calcParam(params, first + 3, 0) === 1,
    labelsRight: calcParam(params, first + 4, 0) === 1,
    fillAlpha: (100 - transparency) / 100,
  };
}

export type FibLevelSpec = FibLevelOptions & {
  /** Bar indexes the level lines run between. */
  from: number;
  to: number;
  /** The chart's last bar (right labels sit there when lines extend right). */
  lastIndex: number;
  levels: readonly { shown: boolean; value: number }[];
  priceAt: (level: number) => number;
};

/** A level as Pine's `str.tostring` writes it, as a value or a percent. */
function levelText(level: number, percent: boolean): string {
  const value = Number((percent ? level * 100 : level).toFixed(8));
  return percent ? `${value}%` : String(value);
}

/**
 * Draws the shown levels as horizontal lines between bars `from` and `to`
 * (extended as the Extend input says), each filled to the previous shown
 * level in its colour and labelled with its level and price.
 */
export function drawFibLevels<D, E>(
  params: IndicatorDrawParams<D, number, E>,
  width: number,
  spec: FibLevelSpec
): void {
  const { ctx, chart, xAxis, yAxis } = params;
  const precision = chart.getSymbol()?.pricePrecision ?? 2;
  const x1 = xAxis.convertToPixel(spec.from);
  const x2 = xAxis.convertToPixel(spec.to);
  const extendsRight = spec.extend === "right" || spec.extend === "both";
  const labelX = !spec.labelsRight
    ? x1
    : extendsRight
      ? xAxis.convertToPixel(spec.lastIndex)
      : x2;
  const drawn: { line: PixelLine; color: string; text: string }[] = [];
  spec.levels.forEach((level, index) => {
    if (!level.shown) {
      return;
    }
    const price = spec.priceAt(level.value);
    const y = yAxis.convertToPixel(price);
    drawn.push({
      line: { x1, y1: y, x2, y2: y, extend: spec.extend },
      color: themeLineColor(chart, index),
      text:
        (spec.showLevels ? levelText(level.value, spec.percent) : "") +
        (spec.showPrices ? `(${price.toFixed(precision)})` : ""),
    });
  });
  drawn.forEach((level, index) => {
    const previous = drawn[index - 1];
    if (previous !== undefined) {
      fillPixelLines(
        ctx,
        width,
        level.line,
        previous.line,
        level.color,
        spec.fillAlpha
      );
    }
  });
  drawn.forEach((level) => {
    strokePixelLine(ctx, width, level.line, level.color);
    if (level.text !== "") {
      drawPlainText(
        ctx,
        chart,
        labelX,
        level.line.y1,
        level.text,
        level.color,
        spec.labelsRight ? "left" : "right",
        "bottom"
      );
    }
  });
}
