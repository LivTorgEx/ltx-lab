// Drawing of the price-based chart types: Kagi and Point & figure are painted by
// the main series from their elements (`kagiGeometry`, `pointAndFigureGeometry`); Renko and
// Line break are native candles whose projection elements get the projection colours
// (`derivedChartTypeStyles`). Importing this file registers the painters.

import type { KLineData } from "klinecharts";

import type { ChartTheme } from "../display/chartTheme";
import { resolveChartColor } from "../display/chartColor";
import {
  chartTypeDrawing,
  chartTypeStyles,
  type ChartTypeStyleFragment,
} from "../display/chartType";
import {
  registerMainSeriesPainter,
  paintSeriesPrimitives,
  type MainSeriesPaintContext,
} from "../indicators/mainSeries";
import type {
  ChartKagiTypeStyle,
  ChartPointAndFigureTypeStyle,
  ChartProjectionColors,
  ChartType,
  ChartTypeStyles,
} from "../types/client/chart";
import type { ChartColor } from "../types/client/color";
import { endsYang } from "./kagi";
import { pointAndFigureBoxes } from "./pointAndFigure";
import type { SeriesPoint, SeriesPrimitive } from "./seriesGeometry";

/** One element of the frame: its x centre, the element and the element before it. */
export type DerivedFrameElement = {
  x: number;
  element: KLineData;
  prev: KLineData | null;
};

/** The visible elements (one more beyond each edge) and how prices map to pane pixels. */
export type DerivedFrame = {
  elements: readonly DerivedFrameElement[];
  /** Distance between two element centres (klinecharts `bar`). */
  barSpace: number;
  gapBar: number;
  halfGapBar: number;
  toY: (price: number) => number;
};

/** Line widths of thick (yang) and thin (yin) Kagi lines in px (unverified). */
export const KAGI_YANG_WIDTH = 3;
export const KAGI_YIN_WIDTH = 1;

/** The up and down colours of an element: its projection colours while it is forming. */
function elementColors(
  element: KLineData,
  style: { up: ChartColor; down: ChartColor; projection: ChartProjectionColors }
): { up: ChartColor; down: ChartColor } {
  return element.derivedProjection === true
    ? style.projection
    : { up: style.up, down: style.down };
}

function kagiSegment(
  points: SeriesPoint[],
  yang: boolean,
  colors: { up: ChartColor; down: ChartColor }
): SeriesPrimitive {
  return {
    kind: "polyline",
    points,
    color: yang ? colors.up : colors.down,
    width: yang ? KAGI_YANG_WIDTH : KAGI_YIN_WIDTH,
    dash: [],
  };
}

/**
 * Kagi: per line a vertical segment from its start to its end at the element's x, split
 * where it changes thickness, and the horizontal joint from the line before at its start
 * price. Thick (yang) parts use the up colour, thin (yin) parts the down colour.
 */
export function kagiGeometry(
  frame: DerivedFrame,
  style: ChartKagiTypeStyle
): SeriesPrimitive[] {
  const shapes: SeriesPrimitive[] = [];
  frame.elements.forEach(({ x, element, prev }) => {
    const colors = elementColors(element, style);
    const yangStart = element.kagiYangStart === true;
    const startY = frame.toY(element.open);
    if (prev !== null) {
      shapes.push(
        kagiSegment(
          [
            { x: x - frame.barSpace, y: startY },
            { x, y: startY },
          ],
          endsYang(prev),
          colors
        )
      );
    }
    const switchPrice = element.kagiSwitchPrice;
    const endY = frame.toY(element.close);
    if (switchPrice === undefined) {
      shapes.push(
        kagiSegment(
          [
            { x, y: startY },
            { x, y: endY },
          ],
          yangStart,
          colors
        )
      );
      return;
    }
    const switchY = frame.toY(switchPrice);
    shapes.push(
      kagiSegment(
        [
          { x, y: startY },
          { x, y: switchY },
        ],
        yangStart,
        colors
      ),
      kagiSegment(
        [
          { x, y: switchY },
          { x, y: endY },
        ],
        !yangStart,
        colors
      )
    );
  });
  return shapes;
}

/** Points of the O mark: an ellipse inside the box. */
const RING_POINTS = 16;

function ringPoints(
  x: number,
  y: number,
  radiusX: number,
  radiusY: number
): SeriesPoint[] {
  const points: SeriesPoint[] = [];
  for (let index = 0; index <= RING_POINTS; index += 1) {
    const angle = (index / RING_POINTS) * 2 * Math.PI;
    points.push({
      x: x + radiusX * Math.cos(angle),
      y: y + radiusY * Math.sin(angle),
    });
  }
  return points;
}

/**
 * Point & figure: per column one mark per box, X in the up colour for an X column and O in
 * the down colour for an O column; with one-step-back the column's first figure is the
 * opposite mark. Each mark fills its box less one pixel on each side.
 */
export function pointAndFigureGeometry(
  frame: DerivedFrame,
  style: ChartPointAndFigureTypeStyle
): SeriesPrimitive[] {
  const shapes: SeriesPrimitive[] = [];
  const halfWidth = Math.max(1, frame.halfGapBar);
  frame.elements.forEach(({ x, element }) => {
    const size = element.pnfBoxSize;
    const boxes = pointAndFigureBoxes(element);
    if (size === undefined || boxes === 0) {
      return;
    }
    const colors = elementColors(element, style);
    const up = element.close > element.open;
    // The first figure is the bottom box of an X column and the top box of an O column.
    const firstBox = up ? 0 : boxes - 1;
    for (let box = 0; box < boxes; box += 1) {
      const centre = element.low + (box + 0.5) * size;
      const top = frame.toY(centre + size / 2);
      const bottom = frame.toY(centre - size / 2);
      const y = (top + bottom) / 2;
      const halfHeight = Math.max(0.5, Math.abs(bottom - top) / 2 - 1);
      const cross = element.pnfStepBack === true && box === firstBox ? !up : up;
      if (cross) {
        const color = colors.up;
        shapes.push(
          {
            kind: "polyline",
            points: [
              { x: x - halfWidth, y: y - halfHeight },
              { x: x + halfWidth, y: y + halfHeight },
            ],
            color,
            width: 1,
            dash: [],
          },
          {
            kind: "polyline",
            points: [
              { x: x - halfWidth, y: y + halfHeight },
              { x: x + halfWidth, y: y - halfHeight },
            ],
            color,
            width: 1,
            dash: [],
          }
        );
      } else {
        shapes.push({
          kind: "polyline",
          points: ringPoints(x, y, halfWidth, halfHeight),
          color: colors.down,
          width: 1,
          dash: [],
        });
      }
    }
  });
  return shapes;
}

/** The frame of the chart's visible elements, one more beyond each edge. */
export function derivedFrameOf(
  dataList: readonly KLineData[],
  from: number,
  to: number,
  toX: (index: number) => number,
  spacing: Pick<DerivedFrame, "barSpace" | "gapBar" | "halfGapBar" | "toY">
): DerivedFrame {
  const elements: DerivedFrameElement[] = [];
  const end = Math.min(dataList.length, to + 1);
  for (let index = Math.max(0, from - 1); index < end; index += 1) {
    const element = dataList[index];
    if (element !== undefined) {
      elements.push({
        x: toX(index),
        element,
        prev: dataList[index - 1] ?? null,
      });
    }
  }
  return { elements, ...spacing };
}

function paintContextFrame(context: MainSeriesPaintContext): DerivedFrame {
  const { chart, xAxis, frame } = context;
  const { from, to } = chart.getVisibleRange();
  return derivedFrameOf(
    chart.getDataList(),
    from,
    to,
    (index) => xAxis.convertToPixel(index),
    {
      barSpace: chart.getBarSpace().bar,
      gapBar: frame.gapBar,
      halfGapBar: frame.halfGapBar,
      toY: frame.toY,
    }
  );
}

registerMainSeriesPainter("kagi", (context) => {
  paintSeriesPrimitives(
    context.ctx,
    kagiGeometry(paintContextFrame(context), context.styles.kagi),
    context.color,
    context.font
  );
});

registerMainSeriesPainter("point_and_figure", (context) => {
  paintSeriesPrimitives(
    context.ctx,
    pointAndFigureGeometry(
      paintContextFrame(context),
      context.styles.point_and_figure
    ),
    context.color,
    context.font
  );
});

/** The projection colours of a type drawn as native candles; `null` for the others. */
function candleProjection(
  chartType: ChartType,
  styles: ChartTypeStyles
): ChartProjectionColors | null {
  if (chartTypeDrawing(chartType, styles).native !== "candles") {
    return null;
  }
  switch (chartType) {
    case "renko":
      return styles.renko.projection;
    case "line_break":
      return styles.line_break.projection;
    case "bars":
    case "candles":
    case "hollow_candles":
    case "volume_candles":
    case "line":
    case "line_with_markers":
    case "step_line":
    case "area":
    case "hlc_area":
    case "baseline":
    case "columns":
    case "high_low":
    case "volume_footprint":
    case "tpo":
    case "session_volume_profile":
    case "heikin_ashi":
    case "kagi":
    case "point_and_figure":
      return null;
  }
}

/**
 * `chartTypeStyles` for the chart's candle style, with the projection colours of Renko and
 * Line break candles: a forming element is drawn in the projection up or down colour, the
 * others in the type's colours (up when the close is at or above the open).
 */
export function derivedChartTypeStyles(
  chartType: ChartType,
  styles: ChartTypeStyles,
  theme: ChartTheme,
  visible: boolean = true
): ChartTypeStyleFragment {
  const fragment = chartTypeStyles(chartType, styles, theme, visible);
  const projection = visible ? candleProjection(chartType, styles) : null;
  const bar = fragment.candle.bar;
  if (projection === null || typeof bar === "function") {
    return fragment;
  }
  const projectionUp = resolveChartColor(projection.up, theme);
  const projectionDown = resolveChartColor(projection.down, theme);
  return {
    candle: {
      ...fragment.candle,
      bar: ({ current }) => {
        const rising = current === null || current.close >= current.open;
        if (current?.derivedProjection === true) {
          const color = rising ? projectionUp : projectionDown;
          return { color, borderColor: color, wickColor: color };
        }
        return rising
          ? {
              color: bar.upColor,
              borderColor: bar.upBorderColor,
              wickColor: bar.upWickColor,
            }
          : {
              color: bar.downColor,
              borderColor: bar.downBorderColor,
              wickColor: bar.downWickColor,
            };
      },
    },
  };
}
