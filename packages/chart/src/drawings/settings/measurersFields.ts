import type { RangeStats, RangeTool } from "../types";
import type {
  DrawingField,
  DrawingFieldTable,
  DrawingToolbarItem,
} from "./fieldTypes";
import { lineTextFields } from "./linesFields";

/** The floating toolbar of a range: Template, line colour, fill, width, style. */
const RANGE_TOOLBAR: readonly DrawingToolbarItem[] = [
  { kind: "template" },
  { kind: "line_color", path: ["stroke", "color"] },
  { kind: "fill", path: ["fill"] },
  { kind: "line_width", path: ["stroke", "width"] },
  { kind: "line_style", path: ["stroke", "style"] },
];

/**
 * The label names of the stats (TradingView docs: "Price range", "Percent change", "Change in
 * pips" …).
 */
const STAT_LABELS: Readonly<Record<keyof RangeStats, string>> = {
  priceRange: "Price range",
  percentChange: "Percent change",
  ticksChange: "Change in pips",
  barsRange: "Bars range",
  dateTimeRange: "Date/time range",
  volume: "Volume",
};

function statFields(stats: readonly (keyof RangeStats)[]): DrawingField[] {
  return stats.map((stat) => ({
    kind: "toggle",
    path: ["stats", stat],
    label: STAT_LABELS[stat],
    section: "Stats",
  }));
}

/**
 * The Style of a range (TradingView docs for the date-and-price defaults; names unverified):
 * the arrow line, the border and its width, the background, Extend (price range: across the
 * pane; date range: over its height), the stats of the tool and the label's font size and
 * background.
 */
function rangeStyle(
  tool: RangeTool,
  stats: readonly (keyof RangeStats)[]
): DrawingField[] {
  return [
    { kind: "stroke", shape: "stroke", path: ["stroke"], label: "Line" },
    { kind: "toggle", path: ["border", "visible"], label: "Border" },
    {
      kind: "number",
      path: ["border", "width"],
      label: "Border width",
      min: 1,
      integer: true,
      enabledBy: ["border", "visible"],
    },
    { kind: "fill", shape: "color", path: ["fill"], label: "Background" },
    ...(tool === "dateAndPriceRange"
      ? []
      : [
          {
            kind: "toggle",
            path: ["extend"],
            label: "Extend",
          } satisfies DrawingField,
        ]),
    ...statFields(stats),
    {
      kind: "number",
      path: ["label", "fontSize"],
      label: "Font size",
      min: 1,
      integer: true,
      section: "Label",
    },
    {
      kind: "fill",
      shape: "color",
      path: ["label", "background"],
      label: "Label background",
      section: "Label",
    },
  ];
}

/** The Text tab: the custom text, shown or not, its style, content and alignment. */
const CUSTOM_TEXT_FIELDS: readonly DrawingField[] = [
  { kind: "toggle", path: ["customText", "visible"], label: "Custom text" },
  ...lineTextFields(["customText"], ["customText", "visible"]),
];

function rangeTable(
  tool: RangeTool,
  stats: readonly (keyof RangeStats)[]
): DrawingFieldTable {
  return {
    inputs: [],
    style: rangeStyle(tool, stats),
    text: CUSTOM_TEXT_FIELDS,
    toolbar: RANGE_TOOLBAR,
  };
}

/** The Settings fields and floating toolbar of the MEASURERS tools. */
export const MEASURER_FIELD_TABLES: {
  readonly [Tool in RangeTool]: DrawingFieldTable;
} = {
  priceRange: rangeTable("priceRange", [
    "priceRange",
    "percentChange",
    "ticksChange",
  ]),
  dateRange: rangeTable("dateRange", ["barsRange", "dateTimeRange", "volume"]),
  dateAndPriceRange: rangeTable("dateAndPriceRange", [
    "priceRange",
    "percentChange",
    "ticksChange",
    "barsRange",
    "dateTimeRange",
    "volume",
  ]),
};
