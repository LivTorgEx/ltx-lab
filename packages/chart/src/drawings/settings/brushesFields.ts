import type { BrushTool } from "../types";
import type {
  DrawingField,
  DrawingFieldTable,
  DrawingToolbarItem,
} from "./fieldTypes";
import { LINE_END_FIELDS, SHAPE_TOOLBAR } from "./shapesFields";

const LINE: DrawingField = {
  kind: "stroke",
  shape: "stroke",
  path: ["stroke"],
  label: "Line",
};

/** TradingView's documented "Smooth" of the freehand tools: how much the drawn stroke is evened. */
const SMOOTH: DrawingField = {
  kind: "number",
  path: ["smooth"],
  label: "Smooth",
  min: 0,
  step: 1,
  integer: true,
};

/** Brush: the line, its smoothing, the background inside the stroke and the ends. */
const BRUSH_TABLE: DrawingFieldTable = {
  inputs: [],
  style: [
    LINE,
    SMOOTH,
    { kind: "fill", shape: "color", path: ["fill"], label: "Background" },
    ...LINE_END_FIELDS,
  ],
  text: [],
  toolbar: SHAPE_TOOLBAR,
};

/** The highlighter's floating toolbar: Template, line colour and width (no style or fill). */
const HIGHLIGHTER_TOOLBAR: readonly DrawingToolbarItem[] = [
  { kind: "template" },
  { kind: "line_color", path: ["stroke", "color"] },
  { kind: "line_width", path: ["stroke", "width"] },
];

/** Highlighter: the wide translucent line and its smoothing. */
const HIGHLIGHTER_TABLE: DrawingFieldTable = {
  inputs: [],
  style: [LINE, SMOOTH],
  text: [],
  toolbar: HIGHLIGHTER_TOOLBAR,
};

/** The Settings fields and floating toolbar of every BRUSHES tool. */
export const BRUSH_FIELD_TABLES: {
  readonly [Tool in BrushTool]: DrawingFieldTable;
} = {
  brush: BRUSH_TABLE,
  highlighter: HIGHLIGHTER_TABLE,
};
