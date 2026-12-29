import type {
  DeepPartial,
  OverlayStyle,
  SmoothLineStyle,
  TextStyle,
} from "klinecharts";

import { resolveChartColor } from "../display/chartColor";
import type { ChartTheme } from "../display/chartTheme";
import type { ChartColor } from "../types/client/color";
import type {
  DrawingFill,
  DrawingLineStyle,
  DrawingStroke,
  DrawingTextStyle,
} from "./types";

/** Opacity of point halos, as in the library's default overlay styles. */
const HALO_ALPHA = 0.35;

function channel(hex: string): number {
  return Number.parseInt(hex, 16);
}

/**
 * `color` at `alpha` opacity, for hex (`#rgb`, `#rrggbb`) and `rgb()` colours; `null` for
 * other formats.
 */
export function translucentColor(color: string, alpha: number): string | null {
  const value = color.trim();
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(value);
  const long = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(value);
  const rgb =
    /^rgba?\(\s*(\d+(?:\.\d+)?)\s*[,\s]\s*(\d+(?:\.\d+)?)\s*[,\s]\s*(\d+(?:\.\d+)?)/i.exec(
      value
    );

  const [, red, green, blue] = short ?? long ?? rgb ?? [];
  if (red === undefined || green === undefined || blue === undefined) {
    return null;
  }
  if (rgb !== null) {
    return `rgba(${red}, ${green}, ${blue}, ${alpha})`;
  }
  const expand = (digits: string) =>
    channel(digits.length === 1 ? digits + digits : digits);
  return `rgba(${expand(red)}, ${expand(green)}, ${expand(blue)}, ${alpha})`;
}

/**
 * The CSS colour of a drawing colour in `theme`. A theme token is read on every call, so
 * resolving again after a theme change follows the new theme; a palette colour stays. A
 * translucent colour whose base the browser gives in a format without channels (for example
 * `oklch()`) has no CSS colour here (`null`): its figure is left out rather than drawn opaque.
 */
export function resolveDrawingColor(
  color: ChartColor,
  theme: ChartTheme
): string | null {
  const base = resolveChartColor({ ...color, opacity: 1 }, theme);
  return color.opacity >= 1 ? base : translucentColor(base, color.opacity);
}

/**
 * Dash pattern of a line style at `width` px (TradingView's chart patterns: dashes and gaps
 * of two widths, dots and gaps of one width; unverified). A solid line has none.
 */
export function drawingLineDash(
  style: DrawingLineStyle,
  width: number
): number[] {
  switch (style) {
    case "solid":
      return [];
    case "dashed":
      return [2 * width, 2 * width];
    case "dotted":
      return [width, width];
  }
}

/** The klinecharts line style of a drawing stroke; `null` when its colour cannot be drawn. */
export function drawingLineStyle(
  stroke: DrawingStroke,
  theme: ChartTheme
): Pick<SmoothLineStyle, "style" | "size" | "color" | "dashedValue"> | null {
  const color = resolveDrawingColor(stroke.color, theme);
  if (color === null) {
    return null;
  }
  const dash = drawingLineDash(stroke.style, stroke.width);
  return {
    style: dash.length === 0 ? "solid" : "dashed",
    size: stroke.width,
    color,
    dashedValue: dash,
  };
}

/** The fill colour of an area; `null` when the fill is off or cannot be drawn. */
export function drawingFillColor(
  fill: DrawingFill,
  theme: ChartTheme
): string | null {
  return fill.visible ? resolveDrawingColor(fill.color, theme) : null;
}

/** The klinecharts text style of a drawing text, in the chart's font. */
export function drawingTextStyle(
  style: DrawingTextStyle,
  theme: ChartTheme
): Pick<TextStyle, "color" | "size" | "family" | "weight"> {
  const weight = [style.italic ? "italic" : "", style.bold ? "bold" : "normal"]
    .filter((part) => part !== "")
    .join(" ");
  return {
    color:
      resolveDrawingColor(style.color, theme) ??
      resolveChartColor({ ...style.color, opacity: 1 }, theme),
    size: style.size,
    family: theme.fontFamily,
    weight,
  };
}

/** Point handles of a selected drawing: the primary colour with the library's halo. */
export function drawingPointStyle(
  theme: ChartTheme
): DeepPartial<OverlayStyle["point"]> {
  const halo = translucentColor(theme.primary, HALO_ALPHA) ?? theme.primary;
  return {
    color: theme.primary,
    borderColor: halo,
    activeColor: theme.primary,
    activeBorderColor: halo,
  };
}
