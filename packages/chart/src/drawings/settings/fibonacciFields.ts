import { FIB_TOOL_FEATURES, type FibToolFeatures } from "../geometry/fibonacci";
import type { FibTool } from "../types";
import type {
  DrawingField,
  DrawingFieldOption,
  DrawingFieldTable,
  DrawingToolbarItem,
} from "./fieldTypes";

/** The fields when `on`, else none. */
function when(on: boolean, ...fields: DrawingField[]): DrawingField[] {
  return on ? fields : [];
}

const HORIZONTAL_ALIGNS: readonly DrawingFieldOption[] = [
  { value: "left", label: "Left" },
  { value: "center", label: "Center" },
  { value: "right", label: "Right" },
];

const VERTICAL_ALIGNS: readonly DrawingFieldOption[] = [
  { value: "top", label: "Top" },
  { value: "middle", label: "Middle" },
  { value: "bottom", label: "Bottom" },
];

/**
 * The Style tab of a Fibonacci tool (as in TradingView; order unverified): trend line, level
 * lines, the levels, extend, reverse, labels, background and log spacing, each only where the
 * tool draws it.
 */
function fibStyleFields(features: FibToolFeatures): DrawingField[] {
  const labels = features.coeffs || features.prices;
  return [
    ...when(features.trendLine, {
      kind: "stroke",
      shape: "toggled",
      path: ["trendLine"],
      label: features.tool === "pitchfan" ? "Median" : "Trend line",
    }),
    {
      // The spiral (the one tool without levels) is drawn with the level width and style.
      kind: "stroke",
      shape: "width_style",
      path: ["levelsStroke"],
      label: features.levels ? "Levels line" : "Spiral",
    },
    ...when(features.levels, {
      // The grid's heading; "Levels" is the coefficient-label toggle, as in TradingView.
      kind: "levels",
      shape: "coeff",
      path: ["levels"],
      label: "Fib levels",
    }),
    ...when(
      features.extend,
      { kind: "toggle", path: ["extendLinesLeft"], label: "Extend left" },
      { kind: "toggle", path: ["extendLines"], label: "Extend right" }
    ),
    ...when(features.reverse, {
      kind: "toggle",
      path: ["reverse"],
      label: "Reverse",
    }),
    ...when(features.grid, {
      kind: "toggle",
      path: ["showGrid"],
      label: "Grid",
    }),
    ...when(features.fullCircles, {
      kind: "toggle",
      path: ["fullCircles"],
      label: "Full circles",
    }),
    ...when(features.counterClockwise, {
      kind: "toggle",
      path: ["counterClockwise"],
      label: "Counterclockwise",
    }),
    ...when(features.prices, {
      kind: "toggle",
      path: ["showPrices"],
      label: "Prices",
    }),
    ...when(features.coeffs, {
      kind: "toggle",
      path: ["showCoeffs"],
      label: "Levels",
    }),
    ...when(features.percents, {
      kind: "toggle",
      path: ["coeffsAsPercents"],
      label: "Levels as percents",
      enabledBy: ["showCoeffs"],
    }),
    ...when(
      features.labelAlign,
      {
        kind: "choice",
        path: ["horzLabelsAlign"],
        label: "Labels",
        options: HORIZONTAL_ALIGNS,
      },
      {
        kind: "choice",
        path: ["vertLabelsAlign"],
        label: "Labels vertically",
        options: VERTICAL_ALIGNS,
      }
    ),
    ...when(labels, {
      kind: "font_size",
      path: ["labelFontSize"],
      label: "Font size",
    }),
    ...when(features.fill, {
      kind: "fill",
      shape: "opacity",
      path: ["fill"],
      label: "Background",
    }),
    ...when(features.logScale, {
      kind: "toggle",
      path: ["fibLevelsBasedOnLogScale"],
      label: "Fib levels based on log scale",
    }),
  ];
}

/**
 * The floating toolbar of a level tool: Template, the trend line's colour (the
 * spiral's too) when the tool has one, and the level line width.
 */
function fibToolbar(features: FibToolFeatures): DrawingToolbarItem[] {
  const items: DrawingToolbarItem[] = [{ kind: "template" }];
  if (features.trendLine) {
    items.push({ kind: "line_color", path: ["trendLine", "stroke", "color"] });
  }
  items.push({ kind: "line_width", path: ["levelsStroke", "width"] });
  return items;
}

function fibFieldTable(features: FibToolFeatures): DrawingFieldTable {
  return {
    inputs: [],
    style: fibStyleFields(features),
    text: [],
    toolbar: fibToolbar(features),
  };
}

/** The Settings fields and floating toolbar of every Fibonacci tool. */
export const FIBONACCI_FIELD_TABLES: {
  readonly [Tool in FibTool]: DrawingFieldTable;
} = {
  fibRetracement: fibFieldTable(FIB_TOOL_FEATURES.fibRetracement),
  trendBasedFibExtension: fibFieldTable(
    FIB_TOOL_FEATURES.trendBasedFibExtension
  ),
  fibChannel: fibFieldTable(FIB_TOOL_FEATURES.fibChannel),
  fibTimeZone: fibFieldTable(FIB_TOOL_FEATURES.fibTimeZone),
  fibSpeedResistanceFan: fibFieldTable(FIB_TOOL_FEATURES.fibSpeedResistanceFan),
  trendBasedFibTime: fibFieldTable(FIB_TOOL_FEATURES.trendBasedFibTime),
  fibCircles: fibFieldTable(FIB_TOOL_FEATURES.fibCircles),
  fibSpiral: fibFieldTable(FIB_TOOL_FEATURES.fibSpiral),
  fibSpeedResistanceArcs: fibFieldTable(
    FIB_TOOL_FEATURES.fibSpeedResistanceArcs
  ),
  fibWedge: fibFieldTable(FIB_TOOL_FEATURES.fibWedge),
  pitchfan: fibFieldTable(FIB_TOOL_FEATURES.pitchfan),
};
