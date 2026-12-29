import type { AnnotationTool } from "../geometry/annotations";
import type {
  DrawingField,
  DrawingFieldTable,
  DrawingToolbarItem,
} from "./fieldTypes";

const FONT: DrawingField = {
  kind: "text_style",
  path: ["text", "style"],
  label: "Font",
};

const CONTENT: DrawingField = {
  kind: "multiline_text",
  path: ["text", "content"],
  label: "Text",
};

const BACKGROUND: DrawingField = {
  kind: "fill",
  shape: "color",
  path: ["background"],
  label: "Background",
};

const BORDER: DrawingField = {
  kind: "fill",
  shape: "color",
  path: ["border"],
  label: "Border",
};

const WORD_WRAP: readonly DrawingField[] = [
  { kind: "toggle", path: ["wordWrap"], label: "Text wrap" },
  {
    kind: "number",
    path: ["wordWrapWidth"],
    label: "Wrap width",
    min: 1,
    step: 1,
    integer: true,
    unit: "px",
    enabledBy: ["wordWrap"],
  },
];

const MARKER_COLOR: DrawingField = {
  kind: "color",
  path: ["markerColor"],
  label: "Color",
};

/** The Price note's line to its anchor (the marker colour). */
const LINE_COLOR: DrawingField = {
  kind: "color",
  path: ["markerColor"],
  label: "Line",
};

/** The Text tab of a text block: font, text, background, border and word wrap. */
const TEXT_TAB: readonly DrawingField[] = [
  FONT,
  CONTENT,
  BACKGROUND,
  BORDER,
  ...WORD_WRAP,
];

/** The floating toolbar of a text block: Template, [Line colour], Fill, Text colour, Font size. */
function textToolbar(marker: boolean): DrawingToolbarItem[] {
  const markerColor: DrawingToolbarItem[] = marker
    ? [{ kind: "line_color", path: ["markerColor"] }]
    : [];
  return [
    { kind: "template" },
    ...markerColor,
    { kind: "fill", path: ["background"] },
    { kind: "text_color", path: ["text", "style", "color"] },
    { kind: "font_size", path: ["text", "style", "size"] },
  ];
}

/** Text, Callout, Comment: everything on the Text tab (TradingView's text tools). */
const TEXT_TABLE: DrawingFieldTable = {
  inputs: [],
  style: [],
  text: TEXT_TAB,
  toolbar: textToolbar(false),
};

/** Note and Pin: the marker's colour, and the text that shows while they are selected. */
const MARKED_TEXT_TABLE: DrawingFieldTable = {
  inputs: [],
  style: [MARKER_COLOR],
  text: TEXT_TAB,
  toolbar: textToolbar(true),
};

/** Price note and Price label: the label writes the anchor's price; its font and box. */
function priceTable(line: boolean): DrawingFieldTable {
  return {
    inputs: [],
    style: [...(line ? [LINE_COLOR] : []), FONT, BACKGROUND, BORDER],
    text: [],
    toolbar: textToolbar(line),
  };
}

/** Signpost: the post's colour; the label's text, emoji and box. */
const SIGNPOST_TABLE: DrawingFieldTable = {
  inputs: [],
  style: [MARKER_COLOR],
  text: [
    FONT,
    CONTENT,
    { kind: "text", path: ["emoji"], label: "Emoji" },
    BACKGROUND,
    BORDER,
  ],
  toolbar: textToolbar(true),
};

/** Flag mark: the flag's colour. */
const FLAG_MARK_TABLE: DrawingFieldTable = {
  inputs: [],
  style: [MARKER_COLOR],
  text: [],
  toolbar: [
    { kind: "template" },
    { kind: "line_color", path: ["markerColor"] },
  ],
};

/** Largest number of rows and of columns a table is given in the dialog (unverified). */
const MAX_TABLE_SIZE = 50;

/**
 * Table: its rows and columns (Inputs), cell background and grid (Style), cell font and
 * texts (Text). Toolbar: Template, grid colour, cell background, text colour, font size.
 */
const TABLE_TABLE: DrawingFieldTable = {
  inputs: [
    {
      kind: "number",
      path: ["rows"],
      label: "Rows",
      min: 1,
      max: MAX_TABLE_SIZE,
      step: 1,
      integer: true,
    },
    {
      kind: "number",
      path: ["columns"],
      label: "Columns",
      min: 1,
      max: MAX_TABLE_SIZE,
      step: 1,
      integer: true,
    },
  ],
  style: [
    {
      kind: "fill",
      shape: "color",
      path: ["cellFill"],
      label: "Background",
    },
    { kind: "toggle", path: ["border", "visible"], label: "Border" },
    {
      kind: "color",
      path: ["border", "color"],
      label: "Border color",
      enabledBy: ["border", "visible"],
    },
    {
      kind: "number",
      path: ["border", "width"],
      label: "Border width",
      min: 1,
      max: 4,
      step: 1,
      integer: true,
      unit: "px",
      enabledBy: ["border", "visible"],
    },
  ],
  text: [
    { kind: "text_style", path: ["textStyle"], label: "Font" },
    { kind: "cells", path: ["cells"], label: "Cells" },
  ],
  toolbar: [
    { kind: "template" },
    { kind: "line_color", path: ["border", "color"] },
    { kind: "fill", path: ["cellFill"] },
    { kind: "text_color", path: ["textStyle", "color"] },
    { kind: "font_size", path: ["textStyle", "size"] },
  ],
};

/**
 * Image: the picture, picked as a file (the kit `FileInput`; a placed Image opens
 * its Settings here, `placedDrawingSettingsTab`), and its opacity in percent.
 */
const IMAGE_TABLE: DrawingFieldTable = {
  inputs: [],
  style: [
    { kind: "image", path: ["source"], label: "Image" },
    { kind: "opacity", path: ["opacity"], label: "Opacity" },
  ],
  text: [],
  toolbar: [{ kind: "template" }],
};

/** The Settings fields and floating toolbar of every Annotation tool. */
export const ANNOTATION_FIELD_TABLES: {
  readonly [Tool in AnnotationTool]: DrawingFieldTable;
} = {
  textNote: TEXT_TABLE,
  note: MARKED_TEXT_TABLE,
  priceNote: priceTable(true),
  pin: MARKED_TEXT_TABLE,
  table: TABLE_TABLE,
  callout: TEXT_TABLE,
  comment: TEXT_TABLE,
  priceLabel: priceTable(false),
  signpost: SIGNPOST_TABLE,
  flagMark: FLAG_MARK_TABLE,
  image: IMAGE_TABLE,
};
