import {
  CHART_PATTERN_FEATURES,
  type ChartPatternFeatures,
} from "../geometry/chartPatterns";
import type { PatternTool } from "../types";
import type {
  DrawingField,
  DrawingFieldTable,
  DrawingToolbarItem,
} from "./fieldTypes";

const BACKGROUND_FIELD: DrawingField = {
  kind: "fill",
  shape: "color",
  path: ["fill"],
  label: "Background",
};

const BACKGROUND_CONTROL: DrawingToolbarItem = { kind: "fill", path: ["fill"] };

/**
 * The Style tab of a chart pattern, as TradingView's tool help pages list it (XABCD, Cypher,
 * ABCD, Triangle pattern help): Label (text colour, size, bold, italic), Border (colour,
 * thickness, style) and Background (a switch and its colour with opacity) for the patterns
 * that have one. The point letters and ratios are fixed, so there is no Text tab.
 */
function patternStyleFields(features: ChartPatternFeatures): DrawingField[] {
  return [
    { kind: "text_style", path: ["textStyle"], label: "Label" },
    { kind: "stroke", shape: "stroke", path: ["stroke"], label: "Border" },
    ...(features.fill ? [BACKGROUND_FIELD] : []),
  ];
}

/**
 * The floating toolbar of a chart pattern (a line tool with text): Template, line
 * colour, background (where it has one), text colour, font size and line width.
 */
function patternToolbar(features: ChartPatternFeatures): DrawingToolbarItem[] {
  return [
    { kind: "template" },
    { kind: "line_color", path: ["stroke", "color"] },
    ...(features.fill ? [BACKGROUND_CONTROL] : []),
    { kind: "text_color", path: ["textStyle", "color"] },
    { kind: "font_size", path: ["textStyle", "size"] },
    { kind: "line_width", path: ["stroke", "width"] },
  ];
}

function patternFieldTable(features: ChartPatternFeatures): DrawingFieldTable {
  return {
    inputs: [],
    style: patternStyleFields(features),
    text: [],
    toolbar: patternToolbar(features),
  };
}

/** The Settings fields and floating toolbar of every CHART PATTERNS tool. */
export const CHART_PATTERN_FIELD_TABLES: {
  readonly [Tool in PatternTool]: DrawingFieldTable;
} = {
  xabcdPattern: patternFieldTable(CHART_PATTERN_FEATURES.xabcdPattern),
  cypherPattern: patternFieldTable(CHART_PATTERN_FEATURES.cypherPattern),
  headAndShoulders: patternFieldTable(CHART_PATTERN_FEATURES.headAndShoulders),
  abcdPattern: patternFieldTable(CHART_PATTERN_FEATURES.abcdPattern),
  trianglePattern: patternFieldTable(CHART_PATTERN_FEATURES.trianglePattern),
  threeDrives: patternFieldTable(CHART_PATTERN_FEATURES.threeDrives),
};
