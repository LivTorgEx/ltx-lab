import type { LineTool } from "../geometry/lines";
import type { LevelLineTool } from "../types";
import type {
  DrawingField,
  DrawingFieldOption,
  DrawingFieldPath,
  DrawingFieldTable,
  DrawingToolbarItem,
} from "./fieldTypes";

export const HORIZONTAL_ALIGN_OPTIONS: readonly DrawingFieldOption[] = [
  { value: "left", label: "Left" },
  { value: "center", label: "Center" },
  { value: "right", label: "Right" },
];

export const VERTICAL_ALIGN_OPTIONS: readonly DrawingFieldOption[] = [
  { value: "top", label: "Top" },
  { value: "middle", label: "Middle" },
  { value: "bottom", label: "Bottom" },
];

const LINE_END_OPTIONS: readonly DrawingFieldOption[] = [
  { value: "normal", label: "Normal" },
  { value: "arrow", label: "Arrow" },
];

/**
 * The Text tab of a text at `path` (a `DrawingText`): its style, the text, and where it sits
 * on the line. `enabledBy` disables the fields while a label is hidden.
 */
export function lineTextFields(
  path: DrawingFieldPath,
  enabledBy?: DrawingFieldPath
): DrawingField[] {
  const at = (key: string): DrawingFieldPath => [...path, key];
  const enabled = enabledBy === undefined ? {} : { enabledBy };
  return [
    { kind: "text_style", path: at("style"), label: "Font", ...enabled },
    { kind: "multiline_text", path: at("content"), label: "Text", ...enabled },
    {
      kind: "choice",
      path: at("vertAlign"),
      label: "Vertical",
      section: "Text alignment",
      options: VERTICAL_ALIGN_OPTIONS,
      ...enabled,
    },
    {
      kind: "choice",
      path: at("horzAlign"),
      label: "Horizontal",
      section: "Text alignment",
      options: HORIZONTAL_ALIGN_OPTIONS,
      ...enabled,
    },
  ];
}

/** The floating toolbar of a line tool: Template, line colour, width and style. */
export const LINE_TOOLBAR: readonly DrawingToolbarItem[] = [
  { kind: "template" },
  { kind: "line_color", path: ["stroke", "color"] },
  { kind: "line_width", path: ["stroke", "width"] },
  { kind: "line_style", path: ["stroke", "style"] },
];

/**
 * The Style tab of the segment tools (as in TradingView; order unverified): the line, its ends
 * and extensions, the middle point and price labels, then the stats (TradingView's "Change in
 * pips" counts the symbol's ticks).
 */
const SEGMENT_STYLE: readonly DrawingField[] = [
  { kind: "stroke", shape: "stroke", path: ["stroke"], label: "Line" },
  {
    kind: "choice",
    path: ["leftEnd"],
    label: "Left end",
    options: LINE_END_OPTIONS,
  },
  {
    kind: "choice",
    path: ["rightEnd"],
    label: "Right end",
    options: LINE_END_OPTIONS,
  },
  { kind: "toggle", path: ["extendLeft"], label: "Extend left" },
  { kind: "toggle", path: ["extendRight"], label: "Extend right" },
  { kind: "toggle", path: ["showMiddlePoint"], label: "Middle point" },
  { kind: "toggle", path: ["showPriceLabels"], label: "Price labels" },
  ...(
    [
      ["priceRange", "Price range"],
      ["percentChange", "Percent change"],
      ["ticksChange", "Change in ticks"],
      ["barsRange", "Bars range"],
      ["dateTimeRange", "Date/time range"],
      ["distance", "Distance"],
      ["angle", "Angle"],
    ] as const
  ).map(
    ([key, label]): DrawingField => ({
      kind: "toggle",
      path: ["stats", key],
      label,
      section: "Stats",
    })
  ),
  {
    kind: "choice",
    path: ["statsPosition"],
    label: "Stats position",
    section: "Stats",
    options: HORIZONTAL_ALIGN_OPTIONS,
  },
  {
    kind: "toggle",
    path: ["alwaysShowStats"],
    label: "Always show stats",
    section: "Stats",
  },
];

const SEGMENT_TABLE: DrawingFieldTable = {
  inputs: [],
  style: SEGMENT_STYLE,
  text: lineTextFields(["text"]),
  toolbar: LINE_TOOLBAR,
};

/** The label of a line tool's axis label toggle. */
function axisLabelName(tool: LevelLineTool): string {
  switch (tool) {
    case "horizontalLine":
    case "horizontalRay":
      return "Price label";
    case "verticalLine":
      return "Time label";
    case "crossLine":
      return "Price and time labels";
  }
}

function levelLineTable(tool: LevelLineTool): DrawingFieldTable {
  return {
    inputs: [],
    style: [
      { kind: "stroke", shape: "stroke", path: ["stroke"], label: "Line" },
      { kind: "toggle", path: ["showAxisLabel"], label: axisLabelName(tool) },
    ],
    text: lineTextFields(["text"]),
    toolbar: LINE_TOOLBAR,
  };
}

/** The Settings fields and floating toolbar of every LINES tool. */
export const LINE_FIELD_TABLES: {
  readonly [Tool in LineTool]: DrawingFieldTable;
} = {
  trendLine: SEGMENT_TABLE,
  ray: SEGMENT_TABLE,
  infoLine: SEGMENT_TABLE,
  extendedLine: SEGMENT_TABLE,
  trendAngle: SEGMENT_TABLE,
  horizontalLine: levelLineTable("horizontalLine"),
  horizontalRay: levelLineTable("horizontalRay"),
  verticalLine: levelLineTable("verticalLine"),
  crossLine: levelLineTable("crossLine"),
};
