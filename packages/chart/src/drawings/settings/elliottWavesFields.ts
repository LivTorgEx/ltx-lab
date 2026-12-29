import { ELLIOTT_DEGREES } from "../geometry/elliottWaves";
import type { ElliottTool } from "../types";
import type { DrawingFieldOption, DrawingFieldTable } from "./fieldTypes";

/** The Degree choices: TradingView's degrees, largest first; the value is the stored index. */
export const ELLIOTT_DEGREE_OPTIONS: readonly DrawingFieldOption[] =
  ELLIOTT_DEGREES.map(({ name }, index) => ({ value: index, label: name }));

/**
 * An Elliott wave [from TradingView's wave overrides: colour, degree, showWave, line
 * width; BK order]:
 * Style the wave's line (its colour is the labels' colour too), whether the line through the
 * points shows, and the degree, which sets the label notation. The floating toolbar
 * (a line tool): Template, line colour and width.
 */
const ELLIOTT_TABLE: DrawingFieldTable = {
  inputs: [],
  style: [
    { kind: "stroke", shape: "stroke", path: ["stroke"], label: "Line" },
    { kind: "toggle", path: ["showWave"], label: "Show wave" },
    {
      kind: "choice",
      path: ["degree"],
      label: "Degree",
      options: ELLIOTT_DEGREE_OPTIONS,
    },
  ],
  text: [],
  toolbar: [
    { kind: "template" },
    { kind: "line_color", path: ["stroke", "color"] },
    { kind: "line_width", path: ["stroke", "width"] },
  ],
};

/** The Settings fields and floating toolbar of every ELLIOTT WAVES tool. */
export const ELLIOTT_WAVE_FIELD_TABLES: {
  readonly [Tool in ElliottTool]: DrawingFieldTable;
} = {
  elliottImpulse: ELLIOTT_TABLE,
  elliottCorrection: ELLIOTT_TABLE,
  elliottTriangle: ELLIOTT_TABLE,
  elliottDoubleCombo: ELLIOTT_TABLE,
  elliottTripleCombo: ELLIOTT_TABLE,
};
