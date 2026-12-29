import {
  FORECAST_SWING_SIZE_KEY,
  FORECAST_SWING_SIZE_OPTIONS,
  FORECAST_SWINGS_KEY,
  FORECAST_VOLATILITY_KEY,
  FORECAST_VOLATILITY_OPTIONS,
} from "../../forecast/forecastAnchors";
import type { TransientDrawingKind } from "../transientDrawings";
import type { DrawingField, DrawingFieldTable } from "./fieldTypes";

/** The noise of the synthetic bars: 0×, 2×, 4×, 8× or 16× the ATR. */
const VOLATILITY_FIELD: DrawingField = {
  kind: "group_choice",
  path: [FORECAST_VOLATILITY_KEY],
  label: "Volatility",
  options: FORECAST_VOLATILITY_OPTIONS,
};

/** The 5-wave swing groups between two points: a whole number from 0 (off), no upper limit. */
const SWINGS_FIELD: DrawingField = {
  kind: "number",
  path: [FORECAST_SWINGS_KEY],
  label: "Swings",
  min: 0,
  step: 1,
  integer: true,
};

/** How far waves 2 and 4 of a group go back: 5 % to 75 % of the wave right before them. */
const SWING_SIZE_FIELD: DrawingField = {
  kind: "group_choice",
  path: [FORECAST_SWING_SIZE_KEY],
  label: "Swing size",
  options: FORECAST_SWING_SIZE_OPTIONS,
};

/**
 * The Simulation forecast path: Inputs Volatility, Swings and Swing size, the same three
 * fields in its floating toolbar before Settings and Remove. No Style, Text or Visibility tab.
 */
const FORECAST_TABLE: DrawingFieldTable = {
  inputs: [VOLATILITY_FIELD, SWINGS_FIELD, SWING_SIZE_FIELD],
  style: [],
  text: [],
  toolbar: [
    { kind: "field", field: VOLATILITY_FIELD },
    { kind: "field", field: SWINGS_FIELD },
    { kind: "field", field: SWING_SIZE_FIELD },
  ],
};

/** The field tables of the transient drawings (`DrawingFieldTables.transient`). */
export const FORECAST_FIELD_TABLES: Readonly<
  Record<TransientDrawingKind, DrawingFieldTable>
> = {
  forecast: FORECAST_TABLE,
};
