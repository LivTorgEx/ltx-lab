import {
  registerOverlay,
  type Coordinate,
  type OverlayCreateFiguresCallbackParams,
  type OverlayFigure,
  type OverlayTemplate,
} from "klinecharts";
import {
  createElement,
  type ComponentType,
  type ReactElement,
  type SVGProps,
} from "react";

import { resolveChartColor } from "../display/chartColor";
import { readChartTheme, type ChartTheme } from "../display/chartTheme";
import { DRAWING_DEFAULTS } from "../drawings/drawingDefaults";
import { DRAWING_TOOL_DEFINITIONS } from "../drawings/drawingTools";
import {
  handleFigures,
  IMAGE_FIGURE_TYPE,
  selectionPointFigures,
  type SavedDrawingOverlayData,
} from "../drawings/figures";
import {
  emojiPrimitives,
  glyphFrame,
  glyphHandles,
  iconPrimitives,
  type GlyphPrimitive,
  type RotatedImagePrimitive,
} from "../drawings/geometry/icons";
import type { GlyphProperties, GlyphTool } from "../drawings/types";
import {
  chartImage,
  createBackgroundCache,
  overlayRepaint,
  type ImageFigureAttrsWithAngle,
  type SettleListener,
} from "./imageFigure";
import { overlayDrawingShape, trendFigures } from "./lines";

/** The template of the Emoji and Icon tools of the Icons panel. */
export const GLYPH_OVERLAY_NAMES: { readonly [Tool in GlyphTool]: string } = {
  emoji: DRAWING_TOOL_DEFINITIONS.emoji.overlay,
  icon: DRAWING_TOOL_DEFINITIONS.icon.overlay,
};

/**
 * `extendData` of a glyph tool's overlay: the picked emoji or icon name while it is placed
 * (the drawing controller arms the tool with it), then the saved drawing's data (its
 * properties carry the glyph); none for a tool armed without a glyph.
 */
export type GlyphOverlayExtend =
  | SavedDrawingOverlayData
  | { glyph: string }
  | undefined;

/** The glyph figure callbacks' input: the overlay data, its point and the chart's theme. */
export type GlyphFigureParams = {
  overlay: { extendData: GlyphOverlayExtend };
  coordinates: readonly Coordinate[];
  theme: ChartTheme;
};

/**
 * A glyph drawing's properties from its overlay data (`overlayDrawingShape`: decoded once per
 * properties object; the drawing controller sends a new object with each edit). While it is
 * placed: the defaults with the picked glyph.
 */
export function glyphPropertiesOf(
  tool: GlyphTool,
  data: GlyphOverlayExtend
): GlyphProperties {
  if (data !== undefined && "properties" in data) {
    const shape = overlayDrawingShape(tool, data);
    if (shape !== null && (shape.tool === "emoji" || shape.tool === "icon")) {
      return shape.properties;
    }
  }
  const picked = data !== undefined && "glyph" in data ? data.glyph : "";
  return { ...DRAWING_DEFAULTS.glyph(tool), glyph: picked };
}

/**
 * The point mark of a selected glyph, and its size corner and rotation handle
 * (unverified; dragging them changes its size and angle, `drawings/handles.ts`).
 */
function glyphSelection(
  params: GlyphFigureParams,
  properties: GlyphProperties
): OverlayFigure[] {
  const data = params.overlay.extendData;
  const [at] = params.coordinates;
  return data !== undefined &&
    "properties" in data &&
    data.selected &&
    at !== undefined
    ? [
        ...selectionPointFigures(params.coordinates, params.theme),
        ...handleFigures(
          glyphHandles(glyphFrame(at, properties)),
          params.theme
        ),
      ]
    : [];
}

/** The `ltxImage` figure of an icon picture, turned with the glyph. */
function rotatedImageFigure(primitive: RotatedImagePrimitive): OverlayFigure {
  const { frame } = primitive;
  const attrs: ImageFigureAttrsWithAngle = {
    x: frame.center.x - frame.size / 2,
    y: frame.center.y - frame.size / 2,
    width: frame.size,
    height: frame.size,
    source: primitive.source,
    opacity: primitive.opacity,
    angle: frame.angle,
  };
  return {
    key: primitive.key,
    type: IMAGE_FIGURE_TYPE,
    attrs,
    ignoreEvent: true,
  };
}

/** The figures of glyph primitives, in drawing order. */
function glyphFigures(
  primitives: readonly GlyphPrimitive[],
  theme: ChartTheme
): OverlayFigure[] {
  return primitives.flatMap((primitive) =>
    primitive.kind === "rotated_image"
      ? [rotatedImageFigure(primitive)]
      : trendFigures([primitive], theme)
  );
}

/** The figures of an emoji at its point (`emojiPrimitives`) and its selection mark. */
export function emojiFigures(params: GlyphFigureParams): OverlayFigure[] {
  const [at] = params.coordinates;
  if (at === undefined) {
    return [];
  }
  const properties = glyphPropertiesOf("emoji", params.overlay.extendData);
  return [
    ...trendFigures(emojiPrimitives(properties, at), params.theme),
    ...glyphSelection(params, properties),
  ];
}

/** The SVG data URL of the icon `name` drawn in the CSS colour `color`, `null` until ready. */
export type IconSourceOf = (name: string, color: string) => string | null;

/**
 * The figures of an icon at its point (`iconPrimitives`): its picture in the drawing's colour
 * (the colour's opacity is the picture's) once `sourceOf` has it, and its selection mark.
 */
export function iconFigures(
  params: GlyphFigureParams,
  sourceOf: IconSourceOf
): OverlayFigure[] {
  const [at] = params.coordinates;
  if (at === undefined) {
    return [];
  }
  const properties = glyphPropertiesOf("icon", params.overlay.extendData);
  const color = resolveChartColor(
    { ...properties.color, opacity: 1 },
    params.theme
  );
  const source =
    properties.glyph === "" ? null : sourceOf(properties.glyph, color);
  return [
    ...glyphFigures(iconPrimitives(properties, at, source), params.theme),
    ...glyphSelection(params, properties),
  ];
}

// ---------------------------------------------------------------------------------------------
// Icon pictures
// ---------------------------------------------------------------------------------------------

/** Size the icon SVGs are written at (px); the figure scales them to the drawing's size. */
const ICON_SVG_SIZE = 64;

/** Writes a React element as static markup (`react-dom/server` `renderToStaticMarkup`). */
export type StaticMarkupRender = (element: ReactElement) => string;

/** The SVG data URL of an icon of the app's icon set with its lines in `color`. */
export function iconSvgSource(
  icon: ComponentType<SVGProps<SVGSVGElement>>,
  color: string,
  render: StaticMarkupRender
): string {
  const markup = render(
    createElement(icon, {
      stroke: color,
      width: ICON_SVG_SIZE,
      height: ICON_SVG_SIZE,
    })
  );
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(markup)}`;
}

/**
 * Renders the Icons tab's icon `name` (`DRAWING_ICON_GLYPHS`) to an SVG data URL. The server
 * renderer and the icon panel load on the first icon drawn, so neither is in the chart's
 * first bundle chunk nor in this module's tests.
 */
async function renderIconSource(name: string, color: string): Promise<string> {
  const [{ renderToStaticMarkup }, { drawingIconGlyph }] = await Promise.all([
    import("react-dom/server"),
    import("../drawings/DrawingIconsPanel"),
  ]);
  const glyph = drawingIconGlyph(name);
  if (glyph === undefined) {
    throw new Error(`The icon set has no icon "${name}".`);
  }
  return iconSvgSource(glyph.icon, color, renderToStaticMarkup);
}

const ICON_SOURCES = createBackgroundCache<string>();

/**
 * The SVG data URL of the icon `name` in `color`, rendered once per icon and colour; `null`
 * while it renders (then `listener` is told) or when the icon set has no such icon.
 */
export function iconSource(
  name: string,
  color: string,
  listener: SettleListener | null
): string | null {
  const state = ICON_SOURCES.get(
    `${name}\n${color}`,
    () => renderIconSource(name, color),
    listener
  );
  return state.kind === "ready" ? state.value : null;
}

// ---------------------------------------------------------------------------------------------
// Templates
// ---------------------------------------------------------------------------------------------

function glyphFigureParams(
  params: OverlayCreateFiguresCallbackParams<GlyphOverlayExtend>
): GlyphFigureParams {
  return {
    overlay: params.overlay,
    coordinates: params.coordinates,
    theme: readChartTheme(params.chart.getDom()),
  };
}

function glyphTemplate(
  tool: GlyphTool,
  createPointFigures: OverlayTemplate<GlyphOverlayExtend>["createPointFigures"]
): OverlayTemplate<GlyphOverlayExtend> {
  const rule = DRAWING_TOOL_DEFINITIONS[tool].points;
  return {
    name: GLYPH_OVERLAY_NAMES[tool],
    totalStep: (rule.kind === "fixed" ? rule.count : rule.min) + 1,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures,
  };
}

registerOverlay(
  glyphTemplate("emoji", (params) => emojiFigures(glyphFigureParams(params)))
);

registerOverlay(
  glyphTemplate("icon", (params) => {
    // The icon's SVG renders once per icon and colour, then its picture loads; the overlay
    // repaints after each.
    const repaint = overlayRepaint(params.chart, params.overlay.id);
    return iconFigures(glyphFigureParams(params), (name, color) => {
      const source = iconSource(name, color, repaint);
      if (source !== null) {
        chartImage(source, repaint);
      }
      return source;
    });
  })
);
