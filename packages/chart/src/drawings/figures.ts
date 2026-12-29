import type {
  ArcAttrs,
  CircleAttrs,
  Coordinate,
  DeepPartial,
  LineAttrs,
  LineStyle,
  OverlayFigure,
  OverlayStyle,
  PolygonAttrs,
  PolygonStyle,
  TextAttrs,
  TextStyle,
} from "klinecharts";

import type { ChartTheme } from "../display/chartTheme";
import {
  drawingFillColor,
  drawingLineStyle,
  drawingPointStyle,
  drawingTextStyle,
} from "./drawingStyles";
import { DRAWING_DEFAULTS } from "./drawingDefaults";
import { DRAWING_TOOL_DEFINITIONS } from "./drawingTools";
import { handleFigureKey, type PlacedHandle } from "./handles";
import { drawingShape, newDrawingBase } from "./serialize";
import type {
  Drawing,
  DrawingFill,
  DrawingHorzAlign,
  DrawingOverlayData,
  DrawingProperties,
  DrawingStroke,
  DrawingTextStyle,
  DrawingTool,
  DrawingVertAlign,
} from "./types";

/**
 * A shape a tool's geometry (`drawings/geometry/<family>.ts`) draws, in pixels. Curves,
 * spirals, sine waves and ellipses are sampled into polylines and polygons, so the engine's
 * line and polygon hit tests work. `events: false` figures ignore the pointer (labels, fills
 * that must not catch clicks).
 */
export type DrawingPrimitive =
  | {
      kind: "segment";
      key: string;
      from: Coordinate;
      to: Coordinate;
      stroke: DrawingStroke;
      events: boolean;
    }
  | {
      kind: "polyline";
      key: string;
      points: readonly Coordinate[];
      stroke: DrawingStroke;
      events: boolean;
    }
  | {
      kind: "polygon";
      key: string;
      points: readonly Coordinate[];
      fill: DrawingFill | null;
      border: DrawingStroke | null;
      events: boolean;
    }
  | {
      kind: "circle";
      key: string;
      center: Coordinate;
      radius: number;
      fill: DrawingFill | null;
      border: DrawingStroke | null;
      events: boolean;
    }
  | {
      kind: "arc";
      key: string;
      center: Coordinate;
      radius: number;
      /** Radians, clockwise from the x axis (canvas angles). */
      startAngle: number;
      endAngle: number;
      stroke: DrawingStroke;
      events: boolean;
    }
  | {
      kind: "text";
      key: string;
      at: Coordinate;
      text: string;
      style: DrawingTextStyle;
      align: DrawingHorzAlign;
      baseline: DrawingVertAlign;
      background: DrawingFill | null;
      border: DrawingStroke | null;
      /** Space between the text and its box (px). */
      padding: number;
      events: boolean;
    }
  | {
      kind: "image";
      key: string;
      x: number;
      y: number;
      width: number;
      height: number;
      /** Data URL or URL of the image. */
      source: string;
      opacity: number;
      events: boolean;
    };

/** Figure type of images, registered by the image figure (`overlays/imageFigure.ts`). */
export const IMAGE_FIGURE_TYPE = "ltxImage";

/** Attributes of an `ltxImage` figure. */
export type ImageFigureAttrs = {
  x: number;
  y: number;
  width: number;
  height: number;
  source: string;
  opacity: number;
};

function lineStyleOf(
  stroke: DrawingStroke,
  theme: ChartTheme
): LineStyle | null {
  return drawingLineStyle(stroke, theme);
}

/** A polygon or circle style: filled, outlined or both; `null` when neither can be drawn. */
function areaStyleOf(
  fill: DrawingFill | null,
  border: DrawingStroke | null,
  theme: ChartTheme
): Partial<PolygonStyle> | null {
  const color = fill === null ? null : drawingFillColor(fill, theme);
  const line = border === null ? null : drawingLineStyle(border, theme);
  if (color === null && line === null) {
    return null;
  }
  const style =
    color !== null && line !== null
      ? "stroke_fill"
      : color !== null
        ? "fill"
        : "stroke";
  return {
    style,
    ...(color === null ? {} : { color }),
    ...(line === null
      ? {}
      : {
          borderColor: line.color,
          borderSize: line.size,
          borderStyle: line.style,
          borderDashedValue: line.dashedValue,
        }),
  };
}

function textFigure(
  primitive: Extract<DrawingPrimitive, { kind: "text" }>,
  theme: ChartTheme
): OverlayFigure {
  const attrs: TextAttrs = {
    x: primitive.at.x,
    y: primitive.at.y,
    text: primitive.text,
    align: primitive.align,
    baseline: primitive.baseline,
  };
  const background =
    primitive.background === null
      ? null
      : drawingFillColor(primitive.background, theme);
  const border =
    primitive.border === null
      ? null
      : drawingLineStyle(primitive.border, theme);
  const styles: Partial<TextStyle> = {
    ...drawingTextStyle(primitive.style, theme),
    style: border === null ? "fill" : "stroke_fill",
    backgroundColor: background ?? "transparent",
    paddingLeft: primitive.padding,
    paddingRight: primitive.padding,
    paddingTop: primitive.padding,
    paddingBottom: primitive.padding,
    ...(border === null
      ? {}
      : {
          borderColor: border.color,
          borderSize: border.size,
          borderStyle: border.style,
          borderDashedValue: border.dashedValue,
        }),
  };
  return {
    key: primitive.key,
    type: "text",
    attrs,
    styles,
    ignoreEvent: !primitive.events,
  };
}

/** The figure of one primitive; `null` when its colours cannot be drawn in `theme`. */
export function drawingFigure(
  primitive: DrawingPrimitive,
  theme: ChartTheme
): OverlayFigure | null {
  const ignoreEvent = !primitive.events;
  switch (primitive.kind) {
    case "segment":
    case "polyline": {
      const styles = lineStyleOf(primitive.stroke, theme);
      const attrs: LineAttrs = {
        coordinates:
          primitive.kind === "segment"
            ? [primitive.from, primitive.to]
            : [...primitive.points],
      };
      return styles === null || attrs.coordinates.length < 2
        ? null
        : { key: primitive.key, type: "line", attrs, styles, ignoreEvent };
    }
    case "polygon": {
      const styles = areaStyleOf(primitive.fill, primitive.border, theme);
      const attrs: PolygonAttrs = { coordinates: [...primitive.points] };
      return styles === null || attrs.coordinates.length < 3
        ? null
        : { key: primitive.key, type: "polygon", attrs, styles, ignoreEvent };
    }
    case "circle": {
      const styles = areaStyleOf(primitive.fill, primitive.border, theme);
      const attrs: CircleAttrs = {
        x: primitive.center.x,
        y: primitive.center.y,
        r: primitive.radius,
      };
      return styles === null || primitive.radius <= 0
        ? null
        : { key: primitive.key, type: "circle", attrs, styles, ignoreEvent };
    }
    case "arc": {
      const styles = lineStyleOf(primitive.stroke, theme);
      const attrs: ArcAttrs = {
        x: primitive.center.x,
        y: primitive.center.y,
        r: primitive.radius,
        startAngle: primitive.startAngle,
        endAngle: primitive.endAngle,
      };
      return styles === null || primitive.radius <= 0
        ? null
        : { key: primitive.key, type: "arc", attrs, styles, ignoreEvent };
    }
    case "text":
      return primitive.text === "" ? null : textFigure(primitive, theme);
    case "image": {
      const attrs: ImageFigureAttrs = {
        x: primitive.x,
        y: primitive.y,
        width: primitive.width,
        height: primitive.height,
        source: primitive.source,
        opacity: primitive.opacity,
      };
      return primitive.source === "" ||
        primitive.width <= 0 ||
        primitive.height <= 0
        ? null
        : { key: primitive.key, type: IMAGE_FIGURE_TYPE, attrs, ignoreEvent };
    }
  }
}

/** The figures of a tool's primitives, in drawing order; undrawable ones are left out. */
export function drawingFigures(
  primitives: readonly DrawingPrimitive[],
  theme: ChartTheme
): OverlayFigure[] {
  return primitives.flatMap((primitive) => {
    const figure = drawingFigure(primitive, theme);
    return figure === null ? [] : [figure];
  });
}

/** Radius of a drawn handle (px), the library's default point radius. */
const HANDLE_RADIUS = 5;
/** Halo around a handle (px), the library's default point border. */
const HANDLE_HALO = 3;

/**
 * The figures of a drawing's derived handles (`handle:<name>`): a dot with a halo in the
 * point-handle colours. Pressing one reshapes the drawing (`drawings/handles.ts`).
 */
export function handleFigures(
  handles: readonly PlacedHandle[],
  theme: ChartTheme
): OverlayFigure[] {
  const point = drawingPointStyle(theme);
  return handles.flatMap(({ name, at }) => {
    const halo: CircleAttrs = {
      x: at.x,
      y: at.y,
      r: HANDLE_RADIUS + HANDLE_HALO,
    };
    const dot: CircleAttrs = { x: at.x, y: at.y, r: HANDLE_RADIUS };
    return [
      {
        key: handleFigureKey(name),
        type: "circle",
        attrs: halo,
        styles: { style: "fill", color: point.borderColor },
      },
      {
        key: `${handleFigureKey(name)}:dot`,
        type: "circle",
        attrs: dot,
        styles: { style: "fill", color: point.color },
        ignoreEvent: true,
      },
    ];
  });
}

/**
 * The point marks of a drawing in a multi-selection: klinecharts draws the point handles of the
 * clicked or hovered overlay only, so a template draws these while `selected` is set.
 */
export function selectionPointFigures(
  coordinates: readonly Coordinate[],
  theme: ChartTheme
): OverlayFigure[] {
  const point = drawingPointStyle(theme);
  return coordinates.map((at, index) => {
    const attrs: CircleAttrs = { x: at.x, y: at.y, r: HANDLE_RADIUS };
    return {
      key: `selection:${index}`,
      type: "circle",
      attrs,
      styles: {
        style: "stroke_fill",
        color: point.color,
        borderColor: point.borderColor,
        borderSize: HANDLE_HALO,
      },
      ignoreEvent: true,
    };
  });
}

/**
 * `extendData` of a saved drawing's overlay: its text and properties, whether it is in the
 * selection (its template then draws `selectionPointFigures`), whether the pointer is over
 * it (`hovered`; a Note or Pin then shows its text) and whether it shows its time band and
 * point time labels on the time axis (`timeLabels`, `pointTimeLabelFigures`: on the drawing
 * klinecharts holds as clicked while it is in the selection). The drawing controller sends a
 * whole new object on each change and on each pointer enter and leave, which also repaints
 * the overlay (klinecharts skips that repaint when the overlay has hover callbacks).
 */
export type SavedDrawingOverlayData<
  Properties extends DrawingProperties = DrawingProperties,
> = DrawingOverlayData<Properties> & {
  selected: boolean;
  hovered?: boolean;
  timeLabels?: boolean;
};

/**
 * Overlay styles of a saved drawing for the figures that take the overlay's style: its stroke,
 * fill and text from the properties, with the point handles in the theme's primary colour.
 * The templates that draw their own figures (`drawingFigure`) take the point and line base.
 * A colour that cannot be drawn keeps the library's.
 */
export function drawingOverlayStyle(
  drawing: Drawing,
  theme: ChartTheme
): DeepPartial<OverlayStyle> {
  const base: DeepPartial<OverlayStyle> = {
    point: drawingPointStyle(theme),
    line: { color: theme.primary },
    text: { family: theme.fontFamily },
  };
  const line = (stroke: DrawingStroke): DeepPartial<OverlayStyle> => {
    const style = drawingLineStyle(stroke, theme);
    return style === null ? {} : { line: style };
  };

  switch (drawing.tool) {
    case "trendLine":
    case "ray":
    case "infoLine":
    case "extendedLine":
    case "trendAngle":
    case "arrow":
    case "horizontalLine":
    case "horizontalRay":
    case "verticalLine":
    case "crossLine":
      return { ...base, ...line(drawing.properties.stroke) };
    case "rectangle": {
      const area = areaStyleOf(
        drawing.properties.fill,
        drawing.properties.stroke,
        theme
      );
      return area === null ? base : { ...base, rect: area };
    }
    case "fibRetracement": {
      const trend = drawing.properties.trendLine;
      return trend.visible ? { ...base, ...line(trend.stroke) } : base;
    }
    default:
      // Every other tool's template draws its own figures from the properties.
      return base;
  }
}

/**
 * Overlay styles of a new drawing of `tool` while it is drawn: the styles of a drawing with
 * the tool's defaults (`drawingOverlayStyle`).
 */
export function newDrawingOverlayStyle(
  tool: DrawingTool,
  theme: ChartTheme
): DeepPartial<OverlayStyle> {
  const rule = DRAWING_TOOL_DEFINITIONS[tool].points;
  const count = rule.kind === "fixed" ? rule.count : rule.min;
  const points = Array.from({ length: count }, (_, index) => ({
    timestamp: index,
    value: index,
  }));
  const shape = drawingShape(tool, points, DRAWING_DEFAULTS);
  return shape === null
    ? { point: drawingPointStyle(theme), line: { color: theme.primary } }
    : drawingOverlayStyle(
        { ...newDrawingBase({ id: "", zIndex: 0, updatedAt: 0 }), ...shape },
        theme
      );
}
