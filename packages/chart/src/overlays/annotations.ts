import {
  registerOverlay,
  type OverlayFigure,
  type OverlayTemplate,
} from "klinecharts";

import { formatAxisPrice } from "../display/priceScaleLabels";
import { DRAWING_DEFAULTS } from "../drawings/drawingDefaults";
import { DRAWING_TOOL_DEFINITIONS } from "../drawings/drawingTools";
import {
  imagePrimitives,
  tablePrimitives,
  textBlockPrimitives,
  type AnnotationTool,
  type ImageSize,
} from "../drawings/geometry/annotations";
import type {
  ImageProperties,
  TableProperties,
  TextBlockProperties,
  TextBlockTool,
} from "../drawings/types";
import { chartImage, overlayRepaint } from "./imageFigure";
import {
  drawingFigureParams,
  overlayDrawingShape,
  selectionFigures,
  trendFigures,
  type DrawingFigureParams,
  type DrawingOverlayExtend,
} from "./lines";

/**
 * The template of each Annotation tool. `ltxTextNote` keeps the stored name of the Text tool;
 * the Image overlay and its picture figure share the name `ltxImage`.
 */
export const ANNOTATION_OVERLAY_NAMES: {
  readonly [Tool in AnnotationTool]: string;
} = {
  textNote: DRAWING_TOOL_DEFINITIONS.textNote.overlay,
  note: DRAWING_TOOL_DEFINITIONS.note.overlay,
  priceNote: DRAWING_TOOL_DEFINITIONS.priceNote.overlay,
  pin: DRAWING_TOOL_DEFINITIONS.pin.overlay,
  table: DRAWING_TOOL_DEFINITIONS.table.overlay,
  callout: DRAWING_TOOL_DEFINITIONS.callout.overlay,
  comment: DRAWING_TOOL_DEFINITIONS.comment.overlay,
  priceLabel: DRAWING_TOOL_DEFINITIONS.priceLabel.overlay,
  signpost: DRAWING_TOOL_DEFINITIONS.signpost.overlay,
  flagMark: DRAWING_TOOL_DEFINITIONS.flagMark.overlay,
  image: DRAWING_TOOL_DEFINITIONS.image.overlay,
};

/** Shown in a new text drawing until its text is saved (today's text note placeholder). */
export const TEXT_PLACEHOLDER = "Text";

/** Steps of a tool's overlay: one per click, and the finished step. */
export function annotationTotalStep(tool: AnnotationTool): number {
  const rule = DRAWING_TOOL_DEFINITIONS[tool].points;
  return (rule.kind === "fixed" ? rule.count : rule.min) + 1;
}

/**
 * A text block's properties from its overlay data (`overlayDrawingShape`: decoded once per
 * properties object; the drawing controller sends a new object with each edit); the tool's
 * defaults while it is drawn.
 */
export function textBlockPropertiesOf(
  tool: TextBlockTool,
  data: DrawingOverlayExtend
): TextBlockProperties {
  const shape = overlayDrawingShape(tool, data);
  if (shape !== null) {
    switch (shape.tool) {
      case "textNote":
      case "note":
      case "priceNote":
      case "pin":
      case "callout":
      case "comment":
      case "priceLabel":
      case "signpost":
      case "flagMark":
        return shape.properties;
    }
  }
  return DRAWING_DEFAULTS.textBlock(tool);
}

/** A table's properties from its overlay data; the defaults while it is drawn. */
export function tablePropertiesOf(data: DrawingOverlayExtend): TableProperties {
  const shape = overlayDrawingShape("table", data);
  return shape !== null && shape.tool === "table"
    ? shape.properties
    : DRAWING_DEFAULTS.table();
}

/** An image's properties from its overlay data; the defaults (no picture) while it is drawn. */
export function imagePropertiesOf(data: DrawingOverlayExtend): ImageProperties {
  const shape = overlayDrawingShape("image", data);
  return shape !== null && shape.tool === "image"
    ? shape.properties
    : DRAWING_DEFAULTS.image();
}

/**
 * The figures of a text block tool (`textBlockPrimitives`) and its point marks in a
 * multi-selection. A Note or Pin shows its text while the pointer is over it or it is
 * selected. The Price note and Price label write their anchor's price as the price scale
 * does; a new drawing shows the placeholder until its text is saved.
 */
export function textBlockFigures(
  tool: TextBlockTool,
  params: DrawingFigureParams
): OverlayFigure[] {
  const data = params.overlay.extendData;
  const price = params.overlay.points[0]?.value;
  const primitives = textBlockPrimitives({
    tool,
    properties: textBlockPropertiesOf(tool, data),
    points: params.coordinates,
    priceText:
      price === undefined ? null : formatAxisPrice(params.chart, price),
    expanded: data?.selected === true || data?.hovered === true,
    placeholder: data === undefined ? TEXT_PLACEHOLDER : null,
    measure: params.measure,
  });
  return [
    ...trendFigures(primitives, params.theme),
    ...selectionFigures(params),
  ];
}

/** The figures of a table whose top left corner is its point, and its point mark. */
export function tableFigures(params: DrawingFigureParams): OverlayFigure[] {
  const [at] = params.coordinates;
  if (at === undefined) {
    return [];
  }
  const properties = tablePropertiesOf(params.overlay.extendData);
  return [
    ...trendFigures(
      tablePrimitives(properties, at, params.measure),
      params.theme
    ),
    ...selectionFigures(params),
  ];
}

/**
 * The figures of an image between its two points: the picture once `sizeOf` knows its natural
 * size (it has loaded), else the dashed box; and the point marks.
 */
export function imageFigures(
  params: DrawingFigureParams,
  sizeOf: (source: string) => ImageSize | null
): OverlayFigure[] {
  const [a, b] = params.coordinates;
  if (a === undefined || b === undefined) {
    return [];
  }
  const properties = imagePropertiesOf(params.overlay.extendData);
  const source = properties.source?.value ?? null;
  return [
    ...trendFigures(
      imagePrimitives(
        properties,
        a,
        b,
        source === null ? null : sizeOf(source)
      ),
      params.theme
    ),
    ...selectionFigures(params),
  ];
}

// ---------------------------------------------------------------------------------------------
// Templates
// ---------------------------------------------------------------------------------------------

const TEXT_BLOCK_TOOLS: readonly TextBlockTool[] = [
  "textNote",
  "note",
  "priceNote",
  "pin",
  "callout",
  "comment",
  "priceLabel",
  "signpost",
  "flagMark",
];

function textBlockTemplate(
  tool: TextBlockTool
): OverlayTemplate<DrawingOverlayExtend> {
  return {
    name: ANNOTATION_OVERLAY_NAMES[tool],
    totalStep: annotationTotalStep(tool),
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: (params) =>
      textBlockFigures(tool, drawingFigureParams(params)),
  };
}

TEXT_BLOCK_TOOLS.forEach((tool) => {
  registerOverlay(textBlockTemplate(tool));
});

registerOverlay<DrawingOverlayExtend>({
  name: ANNOTATION_OVERLAY_NAMES.table,
  totalStep: annotationTotalStep("table"),
  needDefaultPointFigure: true,
  needDefaultXAxisFigure: false,
  needDefaultYAxisFigure: false,
  createPointFigures: (params) => tableFigures(drawingFigureParams(params)),
});

registerOverlay<DrawingOverlayExtend>({
  name: ANNOTATION_OVERLAY_NAMES.image,
  totalStep: annotationTotalStep("image"),
  needDefaultPointFigure: true,
  needDefaultXAxisFigure: false,
  needDefaultYAxisFigure: false,
  createPointFigures: (params) => {
    // The picture loads once per source; the overlay repaints when it is ready.
    const repaint = overlayRepaint(params.chart, params.overlay.id);
    return imageFigures(drawingFigureParams(params), (source) => {
      const picture = chartImage(source, repaint);
      return picture.kind === "ready"
        ? { width: picture.value.width, height: picture.value.height }
        : null;
    });
  },
});
