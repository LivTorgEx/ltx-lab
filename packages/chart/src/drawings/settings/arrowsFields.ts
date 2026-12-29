import type { ArrowSectionTool } from "../geometry/arrows";
import type { DrawingFieldTable } from "./fieldTypes";
import { LINE_FIELD_TABLES } from "./linesFields";

/**
 * Arrow marker, Arrow mark up and Arrow mark down: the arrow's colour and size; the Text tab
 * the text and its font. The floating toolbar: Template, the arrow's
 * colour, text colour and font size.
 */
const ARROW_MARK_TABLE: DrawingFieldTable = {
  inputs: [],
  style: [
    { kind: "color", path: ["color"], label: "Color" },
    {
      kind: "number",
      path: ["size"],
      label: "Size",
      min: 1,
      step: 1,
      integer: true,
      unit: "px",
    },
  ],
  text: [
    { kind: "text_style", path: ["text", "style"], label: "Font" },
    { kind: "multiline_text", path: ["text", "content"], label: "Text" },
  ],
  toolbar: [
    { kind: "template" },
    { kind: "line_color", path: ["color"] },
    { kind: "text_color", path: ["text", "style", "color"] },
    { kind: "font_size", path: ["text", "style", "size"] },
  ],
};

/** The Settings fields and floating toolbar of every ARROWS tool. */
export const ARROW_FIELD_TABLES: {
  readonly [Tool in ArrowSectionTool]: DrawingFieldTable;
} = {
  arrowMarker: ARROW_MARK_TABLE,
  // The Arrow is a segment tool (a trend line with an arrow end): the trend line's fields.
  arrow: LINE_FIELD_TABLES.trendLine,
  arrowMarkUp: ARROW_MARK_TABLE,
  arrowMarkDown: ARROW_MARK_TABLE,
};
