import type { ShapeSectionTool } from "../geometry/shapes";
import type {
  DrawingField,
  DrawingFieldTable,
  DrawingToolbarItem,
} from "./fieldTypes";
import { LINE_FIELD_TABLES, lineTextFields } from "./linesFields";

const BORDER: DrawingField = {
  kind: "stroke",
  shape: "stroke",
  path: ["stroke"],
  label: "Border",
};

const LINE: DrawingField = {
  kind: "stroke",
  shape: "stroke",
  path: ["stroke"],
  label: "Line",
};

const BACKGROUND: DrawingField = {
  kind: "fill",
  shape: "color",
  path: ["fill"],
  label: "Background",
};

/** The "Left end" and "Right end" fields of the segment tools (a path's ends are the same). */
export const LINE_END_FIELDS: readonly DrawingField[] =
  LINE_FIELD_TABLES.trendLine.style.filter(
    ({ path: [key] }) => key === "leftEnd" || key === "rightEnd"
  );

/** A shape without text: Template, line colour, fill, line width and style. */
export const SHAPE_TOOLBAR: readonly DrawingToolbarItem[] = [
  { kind: "template" },
  { kind: "line_color", path: ["stroke", "color"] },
  { kind: "fill", path: ["fill"] },
  { kind: "line_width", path: ["stroke", "width"] },
  { kind: "line_style", path: ["stroke", "style"] },
];

/** A shape with text: Template, line colour, fill, text colour and font size. */
const TEXT_SHAPE_TOOLBAR: readonly DrawingToolbarItem[] = [
  { kind: "template" },
  { kind: "line_color", path: ["stroke", "color"] },
  { kind: "fill", path: ["fill"] },
  { kind: "text_color", path: ["text", "style", "color"] },
  { kind: "font_size", path: ["text", "style", "size"] },
];

/** A path: Template, line colour, line width and style. */
const PATH_TOOLBAR: readonly DrawingToolbarItem[] = [
  { kind: "template" },
  { kind: "line_color", path: ["stroke", "color"] },
  { kind: "line_width", path: ["stroke", "width"] },
  { kind: "line_style", path: ["stroke", "style"] },
];

/** Rectangle: border, background and extensions; its text inside the box. */
const RECTANGLE_TABLE: DrawingFieldTable = {
  inputs: [],
  style: [
    BORDER,
    BACKGROUND,
    { kind: "toggle", path: ["extendLeft"], label: "Extend left" },
    { kind: "toggle", path: ["extendRight"], label: "Extend right" },
  ],
  text: lineTextFields(["text"]),
  toolbar: TEXT_SHAPE_TOOLBAR,
};

/** Circle and ellipse: border and background; their text inside. */
const ROUND_SHAPE_TABLE: DrawingFieldTable = {
  inputs: [],
  style: [BORDER, BACKGROUND],
  text: lineTextFields(["text"]),
  toolbar: TEXT_SHAPE_TOOLBAR,
};

/** Rotated rectangle, triangle and polyline: border and background. */
const POLYGON_TABLE: DrawingFieldTable = {
  inputs: [],
  style: [BORDER, BACKGROUND],
  text: [],
  toolbar: SHAPE_TOOLBAR,
};

/** Arc, curve and double curve: the line and the background between it and its chord. */
const CURVE_TABLE: DrawingFieldTable = {
  inputs: [],
  style: [LINE, BACKGROUND],
  text: [],
  toolbar: SHAPE_TOOLBAR,
};

/** Path: the line and its ends. */
const PATH_TABLE: DrawingFieldTable = {
  inputs: [],
  style: [LINE, ...LINE_END_FIELDS],
  text: [],
  toolbar: PATH_TOOLBAR,
};

/** The Settings fields and floating toolbar of every SHAPES tool. */
export const SHAPE_FIELD_TABLES: {
  readonly [Tool in ShapeSectionTool]: DrawingFieldTable;
} = {
  rectangle: RECTANGLE_TABLE,
  rotatedRectangle: POLYGON_TABLE,
  path: PATH_TABLE,
  circle: ROUND_SHAPE_TABLE,
  ellipse: ROUND_SHAPE_TABLE,
  polyline: POLYGON_TABLE,
  triangle: POLYGON_TABLE,
  arc: CURVE_TABLE,
  curve: CURVE_TABLE,
  doubleCurve: CURVE_TABLE,
};
