import type { PitchforkTool } from "../types";
import type { DrawingFieldTable, DrawingToolOption } from "./fieldTypes";

/**
 * The choices of the pitchforks' Style select (TradingView docs, `style`: original, Schiff,
 * modified Schiff, inside): the four tools share `PitchforkProperties`, so a choice switches
 * the drawing's tool in place.
 */
const PITCHFORK_STYLE_OPTIONS: readonly (DrawingToolOption & {
  value: PitchforkTool;
})[] = [
  { value: "pitchfork", label: "Original" },
  { value: "schiffPitchfork", label: "Schiff" },
  { value: "modifiedSchiffPitchfork", label: "Modified Schiff" },
  { value: "insidePitchfork", label: "Inside" },
];

/**
 * The pitchforks (TradingView docs): the Style tab's Style select (the tool; first in the
 * tab, unverified), the median, the level lines' width and style, the levels, the background
 * between the levels and Extend lines. A level tool's floating toolbar: Template, the
 * median's colour and the level line width.
 */
const PITCHFORK_TABLE: DrawingFieldTable = {
  inputs: [],
  style: [
    {
      kind: "tool",
      path: ["tool"],
      label: "Style",
      options: PITCHFORK_STYLE_OPTIONS,
    },
    { kind: "stroke", shape: "toggled", path: ["median"], label: "Median" },
    {
      kind: "stroke",
      shape: "width_style",
      path: ["levelsStroke"],
      label: "Levels line",
    },
    { kind: "levels", shape: "coeff", path: ["levels"], label: "Levels" },
    { kind: "fill", shape: "opacity", path: ["fill"], label: "Background" },
    { kind: "toggle", path: ["extendLines"], label: "Extend lines" },
  ],
  text: [],
  toolbar: [
    { kind: "template" },
    { kind: "line_color", path: ["median", "stroke", "color"] },
    { kind: "line_width", path: ["levelsStroke", "width"] },
  ],
};

/** The Settings fields and floating toolbar of every PITCHFORKS tool. */
export const PITCHFORK_FIELD_TABLES: {
  readonly [Tool in PitchforkTool]: DrawingFieldTable;
} = {
  pitchfork: PITCHFORK_TABLE,
  schiffPitchfork: PITCHFORK_TABLE,
  modifiedSchiffPitchfork: PITCHFORK_TABLE,
  insidePitchfork: PITCHFORK_TABLE,
};
