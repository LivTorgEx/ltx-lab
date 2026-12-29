import type { CycleTool } from "../types";
import type { DrawingFieldTable, DrawingToolbarItem } from "./fieldTypes";

/** The floating toolbar of a line tool: Template, line colour, width and style. */
const LINE_CONTROLS: readonly DrawingToolbarItem[] = [
  { kind: "line_color", path: ["stroke", "color"] },
  { kind: "line_width", path: ["stroke", "width"] },
  { kind: "line_style", path: ["stroke", "style"] },
];

/**
 * Cyclic lines and the sine line: Style "Lines" (colour, opacity, thickness and style;
 * TradingView cyclic lines and sine line help).
 */
const LINES_TABLE: DrawingFieldTable = {
  inputs: [],
  style: [
    { kind: "stroke", shape: "stroke", path: ["stroke"], label: "Lines" },
  ],
  text: [],
  toolbar: [{ kind: "template" }, ...LINE_CONTROLS],
};

/**
 * Time cycles: Style "Line" and "Background", the fill under each cycle's arc (TradingView
 * time cycles help). The floating toolbar adds the background to a line tool's controls.
 */
const TIME_CYCLES_TABLE: DrawingFieldTable = {
  inputs: [],
  style: [
    { kind: "stroke", shape: "stroke", path: ["stroke"], label: "Line" },
    { kind: "fill", shape: "color", path: ["fill"], label: "Background" },
  ],
  text: [],
  toolbar: [
    { kind: "template" },
    { kind: "line_color", path: ["stroke", "color"] },
    { kind: "fill", path: ["fill"] },
    { kind: "line_width", path: ["stroke", "width"] },
    { kind: "line_style", path: ["stroke", "style"] },
  ],
};

/** The Settings fields and floating toolbar of every CYCLES tool. */
export const CYCLE_FIELD_TABLES: {
  readonly [Tool in CycleTool]: DrawingFieldTable;
} = {
  cyclicLines: LINES_TABLE,
  timeCycles: TIME_CYCLES_TABLE,
  sineLine: LINES_TABLE,
};
