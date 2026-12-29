// The field-table registry of the chart: the Settings dialog's Inputs, Style and Text fields
// and the floating toolbar's controls of every drawing family that has a table, and of the
// transient forecast path (Seed and Volatility). A tool without a table shows Coordinates,
// Visibility and Template.

import type { DrawingTool } from "../types";
import { ANNOTATION_FIELD_TABLES } from "./annotationsFields";
import { ARROW_FIELD_TABLES } from "./arrowsFields";
import { BRUSH_FIELD_TABLES } from "./brushesFields";
import { CHANNEL_FIELD_TABLES } from "./channelsFields";
import { CHART_PATTERN_FIELD_TABLES } from "./chartPatternsFields";
import { CYCLE_FIELD_TABLES } from "./cyclesFields";
import { ELLIOTT_WAVE_FIELD_TABLES } from "./elliottWavesFields";
import { FIBONACCI_FIELD_TABLES } from "./fibonacciFields";
import { FORECAST_FIELD_TABLES } from "./forecastFields";
import { FORECASTING_FIELD_TABLES } from "./forecastingFields";
import { GANN_FIELD_TABLES } from "./gannFields";
import { ICON_FIELD_TABLES } from "./iconsFields";
import { LINE_FIELD_TABLES } from "./linesFields";
import { MEASURER_FIELD_TABLES } from "./measurersFields";
import { PITCHFORK_FIELD_TABLES } from "./pitchforksFields";
import { POSITION_TOOL_FIELD_TABLES } from "./positionToolsFields";
import { SHAPE_FIELD_TABLES } from "./shapesFields";
import { VOLUME_TOOL_FIELD_TABLES } from "./volumeToolsFields";
import type { DrawingFieldTable, DrawingFieldTables } from "./fieldTypes";

/**
 * The stored tools' tables: Trend tools, Gann and Fibonacci, Patterns, Forecasting and
 * measurement, Geometric shapes, Annotation tools and Icons.
 */
const STORED_FIELD_TABLES: Partial<Record<DrawingTool, DrawingFieldTable>> = {
  ...LINE_FIELD_TABLES,
  ...CHANNEL_FIELD_TABLES,
  ...PITCHFORK_FIELD_TABLES,
  ...FIBONACCI_FIELD_TABLES,
  ...GANN_FIELD_TABLES,
  ...CHART_PATTERN_FIELD_TABLES,
  ...ELLIOTT_WAVE_FIELD_TABLES,
  ...CYCLE_FIELD_TABLES,
  ...POSITION_TOOL_FIELD_TABLES,
  ...FORECASTING_FIELD_TABLES,
  ...VOLUME_TOOL_FIELD_TABLES,
  ...MEASURER_FIELD_TABLES,
  ...BRUSH_FIELD_TABLES,
  ...ARROW_FIELD_TABLES,
  ...SHAPE_FIELD_TABLES,
  ...ANNOTATION_FIELD_TABLES,
  ...ICON_FIELD_TABLES,
};

/** The field tables of the chart's drawings (`DrawingSessionProvider`, `DrawingSelectionBar`). */
export const DRAWING_FIELD_TABLES: DrawingFieldTables = {
  stored: (tool) => STORED_FIELD_TABLES[tool] ?? null,
  transient: (kind) => FORECAST_FIELD_TABLES[kind],
};
