import assert from "node:assert/strict";
import { test } from "node:test";
import type { KLineData } from "klinecharts";

import { resolveChartColor } from "../display/chartColor";
import { DEFAULT_CHART_THEME } from "../display/chartTheme";
import { chartTypeStyles } from "../display/chartType";
import { DEFAULT_CHART_TYPE_STYLES } from "../display/chartTypeSettings";
import {
  KAGI_YANG_WIDTH,
  KAGI_YIN_WIDTH,
  derivedChartTypeStyles,
  derivedFrameOf,
  kagiGeometry,
  pointAndFigureGeometry,
  type DerivedFrame,
} from "./derivedGeometry";
import { buildDerivedSeries } from "./derivedSeries";
import type { SeriesPrimitive } from "./seriesGeometry";

const STYLES = DEFAULT_CHART_TYPE_STYLES;
const BAR_SPACE = 10;

function closes(values: readonly number[]): KLineData[] {
  return values.map((close, index) => ({
    timestamp: index * 60_000,
    open: close,
    high: close,
    low: close,
    close,
  }));
}

function frameOf(elements: readonly KLineData[]): DerivedFrame {
  return derivedFrameOf(
    elements,
    0,
    elements.length,
    (index) => index * BAR_SPACE,
    {
      barSpace: BAR_SPACE,
      gapBar: 6,
      halfGapBar: 3,
      toY: (price) => 1_000 - price * 10,
    }
  );
}

function polylines(shapes: readonly SeriesPrimitive[]) {
  return shapes.flatMap((shape) => (shape.kind === "polyline" ? [shape] : []));
}

const KAGI_CLOSES = [
  10, 11.5, 12, 11.2, 10.8, 9.9, 10.5, 12.5, 11, 9.5, 10.8, 13,
];

test("Kagi: thick yang and thin yin segments, split where the line switches, with joints", () => {
  const elements = buildDerivedSeries(
    {
      kind: "kagi",
      reversal: { kind: "traditional", size: 1 },
      tickSize: null,
    },
    1,
    closes(KAGI_CLOSES),
    KAGI_CLOSES.length
  );
  const lines = polylines(kagiGeometry(frameOf(elements), STYLES.kagi));

  const summary = lines.map((line) => ({
    from: line.points[0],
    to: line.points[1],
    width: line.width,
    yang: line.color === STYLES.kagi.up,
  }));
  const y = (price: number) => 1_000 - price * 10;
  assert.deepEqual(summary, [
    // Line 1: rising, thick.
    {
      from: { x: 0, y: y(10) },
      to: { x: 0, y: y(12) },
      width: KAGI_YANG_WIDTH,
      yang: true,
    },
    // Line 2: the joint from line 1 at 12, then falling, still thick.
    {
      from: { x: 0, y: y(12) },
      to: { x: 10, y: y(12) },
      width: KAGI_YANG_WIDTH,
      yang: true,
    },
    {
      from: { x: 10, y: y(12) },
      to: { x: 10, y: y(9.9) },
      width: KAGI_YANG_WIDTH,
      yang: true,
    },
    {
      from: { x: 10, y: y(9.9) },
      to: { x: 20, y: y(9.9) },
      width: KAGI_YANG_WIDTH,
      yang: true,
    },
    {
      from: { x: 20, y: y(9.9) },
      to: { x: 20, y: y(12.5) },
      width: KAGI_YANG_WIDTH,
      yang: true,
    },
    {
      from: { x: 20, y: y(12.5) },
      to: { x: 30, y: y(12.5) },
      width: KAGI_YANG_WIDTH,
      yang: true,
    },
    // Line 4: thick down to the waist at 9.9, thin below it.
    {
      from: { x: 30, y: y(12.5) },
      to: { x: 30, y: y(9.9) },
      width: KAGI_YANG_WIDTH,
      yang: true,
    },
    {
      from: { x: 30, y: y(9.9) },
      to: { x: 30, y: y(9.5) },
      width: KAGI_YIN_WIDTH,
      yang: false,
    },
    // Line 5: a thin joint, thin up to the shoulder at 12.5, thick above it.
    {
      from: { x: 30, y: y(9.5) },
      to: { x: 40, y: y(9.5) },
      width: KAGI_YIN_WIDTH,
      yang: false,
    },
    {
      from: { x: 40, y: y(9.5) },
      to: { x: 40, y: y(12.5) },
      width: KAGI_YIN_WIDTH,
      yang: false,
    },
    {
      from: { x: 40, y: y(12.5) },
      to: { x: 40, y: y(13) },
      width: KAGI_YANG_WIDTH,
      yang: true,
    },
  ]);
});

test("Kagi: a line of the forming bar is drawn in the projection colours", () => {
  const elements = buildDerivedSeries(
    {
      kind: "kagi",
      reversal: { kind: "traditional", size: 1 },
      tickSize: null,
    },
    1,
    closes(KAGI_CLOSES),
    KAGI_CLOSES.length - 2
  );
  const last = elements[elements.length - 1];
  assert.equal(last?.derivedProjection, true);
  const lines = polylines(kagiGeometry(frameOf(elements), STYLES.kagi));
  const projectionColors = [
    STYLES.kagi.projection.up,
    STYLES.kagi.projection.down,
  ];
  // The last line's joint and two segments.
  assert.ok(
    lines.slice(-3).every((line) => projectionColors.includes(line.color))
  );
  assert.ok(
    lines.slice(0, -3).every((line) => !projectionColors.includes(line.color))
  );
});

test("Point & figure: an X per box of an X column, an O per box of an O column", () => {
  const elements = buildDerivedSeries(
    {
      kind: "point_and_figure",
      source: "close",
      boxSize: { kind: "traditional", size: 1 },
      reversal: 3,
      oneStepBack: false,
      tickSize: null,
    },
    1,
    closes([10.5, 13.2, 14.6, 12.1, 11.9, 10.4]),
    6
  );
  const lines = polylines(
    pointAndFigureGeometry(frameOf(elements), STYLES.point_and_figure)
  );
  // Five boxes of two strokes in the up colour, then three rings in the down colour.
  const crosses = lines.filter(
    (line) => line.color === STYLES.point_and_figure.up
  );
  const rings = lines.filter(
    (line) => line.color === STYLES.point_and_figure.down
  );
  assert.equal(crosses.length, 10);
  assert.equal(rings.length, 3);
  assert.ok(
    crosses.every(
      (line) => line.points.length === 2 && line.points[0]?.x === -3
    )
  );
  assert.ok(rings.every((line) => line.points.length === 17));
  // Each mark sits inside its box (10 px per price unit), one pixel in from its edges.
  const first = crosses[0];
  assert.deepEqual(first?.points, [
    { x: -3, y: 1_000 - 10 * 10 - 4 },
    { x: 3, y: 1_000 - 10 * 10 + 4 },
  ]);
});

test("Point & figure: one-step-back draws the column's first figure as the opposite mark", () => {
  const elements = buildDerivedSeries(
    {
      kind: "point_and_figure",
      source: "close",
      boxSize: { kind: "traditional", size: 1 },
      reversal: 1,
      oneStepBack: true,
      tickSize: null,
    },
    1,
    closes([10.5, 11.2, 10.9, 9.8, 11.3, 12.3]),
    6
  );
  const column = elements[1];
  assert.equal(column?.pnfStepBack, true);
  const lines = polylines(
    pointAndFigureGeometry(frameOf(elements.slice(1)), STYLES.point_and_figure)
  );
  // An O at the bottom box (10), then X at 11 and 12.
  assert.equal(
    lines.filter((line) => line.color === STYLES.point_and_figure.down).length,
    1
  );
  assert.equal(
    lines.filter((line) => line.color === STYLES.point_and_figure.up).length,
    4
  );
});

test("Renko and Line break candles: forming elements get the projection colours", () => {
  const theme = DEFAULT_CHART_THEME;
  const fragment = derivedChartTypeStyles("renko", STYLES, theme);
  const bar = fragment.candle.bar;
  assert.equal(typeof bar, "function");
  if (typeof bar !== "function") {
    return;
  }
  const element = (
    open: number,
    close: number,
    projection: boolean
  ): KLineData => ({
    timestamp: 0,
    open,
    high: Math.max(open, close),
    low: Math.min(open, close),
    close,
    ...(projection ? { derivedProjection: true } : {}),
  });
  const colors = (data: KLineData) =>
    bar({ prev: null, current: data, next: null });

  assert.deepEqual(colors(element(10, 11, true)), {
    color: resolveChartColor(STYLES.renko.projection.up, theme),
    borderColor: resolveChartColor(STYLES.renko.projection.up, theme),
    wickColor: resolveChartColor(STYLES.renko.projection.up, theme),
  });
  assert.equal(
    colors(element(11, 10, true)).color,
    resolveChartColor(STYLES.renko.projection.down, theme)
  );
  assert.deepEqual(colors(element(10, 11, false)), {
    color: resolveChartColor(STYLES.renko.up, theme),
    borderColor: resolveChartColor(STYLES.renko.borderUp, theme),
    wickColor: resolveChartColor(STYLES.renko.wickUp, theme),
  });
  assert.equal(
    colors(element(11, 10, false)).color,
    resolveChartColor(STYLES.renko.down, theme)
  );
  assert.equal(
    typeof derivedChartTypeStyles("line_break", STYLES, theme).candle.bar,
    "function"
  );

  // A type the main series paints (Kagi) and the time-based types keep their own styles.
  assert.deepEqual(
    derivedChartTypeStyles("kagi", STYLES, theme),
    chartTypeStyles("kagi", STYLES, theme)
  );
  assert.deepEqual(
    derivedChartTypeStyles("candles", STYLES, theme),
    chartTypeStyles("candles", STYLES, theme)
  );
  // Hidden by the legend's eye: nothing is drawn.
  assert.deepEqual(
    derivedChartTypeStyles("renko", STYLES, theme, false),
    chartTypeStyles("renko", STYLES, theme, false)
  );
});
