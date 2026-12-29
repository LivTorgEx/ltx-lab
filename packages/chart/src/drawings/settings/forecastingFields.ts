import type { DrawingFieldOption, DrawingFieldTable } from "./fieldTypes";
import { lineTextFields } from "./linesFields";

/** The FORECASTING tools besides the positions (the Simulation forecast is transient). */
export type ForecastingTool =
  | "positionForecast"
  | "barsPattern"
  | "ghostFeed"
  | "sector";

/**
 * Position forecast (TradingView docs): Style the line and the source, target, success,
 * failure and intermediate colours. A forecast tool's floating toolbar has Template only.
 */
const POSITION_FORECAST_TABLE: DrawingFieldTable = {
  inputs: [],
  style: [
    { kind: "stroke", shape: "stroke", path: ["stroke"], label: "Line" },
    { kind: "color", path: ["sourceColor"], label: "Source" },
    { kind: "color", path: ["targetColor"], label: "Target" },
    { kind: "color", path: ["successColor"], label: "Success" },
    { kind: "color", path: ["failureColor"], label: "Failure" },
    { kind: "color", path: ["intermediateColor"], label: "Intermediate" },
  ],
  text: [],
  toolbar: [{ kind: "template" }],
};

/** The modes of a bars pattern (labels unverified). */
const BARS_PATTERN_MODES: readonly DrawingFieldOption[] = [
  { value: "hlBars", label: "HL bars" },
  { value: "ocBars", label: "OC bars" },
  { value: "lineOpen", label: "Line - open" },
  { value: "lineHigh", label: "Line - high" },
  { value: "lineLow", label: "Line - low" },
  { value: "lineClose", label: "Line - close" },
];

/** Bars pattern (TradingView docs): Style colour, mode, Mirrored and Flipped. */
const BARS_PATTERN_TABLE: DrawingFieldTable = {
  inputs: [],
  style: [
    { kind: "color", path: ["color"], label: "Color" },
    {
      kind: "choice",
      path: ["mode"],
      label: "Mode",
      options: BARS_PATTERN_MODES,
    },
    { kind: "toggle", path: ["mirrored"], label: "Mirrored" },
    { kind: "toggle", path: ["flipped"], label: "Flipped" },
  ],
  text: [],
  toolbar: [{ kind: "template" }],
};

/**
 * Ghost feed (TradingView docs): Inputs Average HL (in price ticks, unverified), Variance (%)
 * and the seed of its synthetic bars; Style the candles' body, border and wick colours with
 * their toggles and the opacity (in percent).
 */
const GHOST_FEED_TABLE: DrawingFieldTable = {
  inputs: [
    {
      kind: "number",
      path: ["averageHL"],
      label: "Average HL",
      min: 0,
      unit: "ticks",
    },
    {
      kind: "number",
      path: ["variance"],
      label: "Variance",
      min: 0,
      unit: "%",
    },
    { kind: "seed", path: ["seed"], label: "Seed" },
  ],
  style: [
    {
      kind: "color",
      path: ["candle", "upColor"],
      label: "Up",
      section: "Candles",
    },
    {
      kind: "color",
      path: ["candle", "downColor"],
      label: "Down",
      section: "Candles",
    },
    {
      kind: "toggle",
      path: ["candle", "drawBorder"],
      label: "Borders",
      section: "Candles",
    },
    {
      kind: "color",
      path: ["candle", "borderUpColor"],
      label: "Border up",
      section: "Candles",
      enabledBy: ["candle", "drawBorder"],
    },
    {
      kind: "color",
      path: ["candle", "borderDownColor"],
      label: "Border down",
      section: "Candles",
      enabledBy: ["candle", "drawBorder"],
    },
    {
      kind: "toggle",
      path: ["candle", "drawWick"],
      label: "Wick",
      section: "Candles",
    },
    {
      kind: "color",
      path: ["candle", "wickColor"],
      label: "Wick color",
      section: "Candles",
      enabledBy: ["candle", "drawWick"],
    },
    { kind: "opacity", path: ["opacity"], label: "Opacity" },
  ],
  text: [],
  toolbar: [{ kind: "template" }],
};

/** Sector (TradingView tool docs): Style the line and the background; Text its text. */
const SECTOR_TABLE: DrawingFieldTable = {
  inputs: [],
  style: [
    { kind: "stroke", shape: "stroke", path: ["stroke"], label: "Line" },
    { kind: "fill", shape: "color", path: ["fill"], label: "Background" },
  ],
  text: lineTextFields(["text"]),
  toolbar: [
    { kind: "template" },
    { kind: "line_color", path: ["stroke", "color"] },
    { kind: "fill", path: ["fill"] },
    { kind: "text_color", path: ["text", "style", "color"] },
    { kind: "font_size", path: ["text", "style", "size"] },
    { kind: "line_width", path: ["stroke", "width"] },
    { kind: "line_style", path: ["stroke", "style"] },
  ],
};

/** The Settings fields and floating toolbar of the FORECASTING tools besides the positions. */
export const FORECASTING_FIELD_TABLES: {
  readonly [Tool in ForecastingTool]: DrawingFieldTable;
} = {
  positionForecast: POSITION_FORECAST_TABLE,
  barsPattern: BARS_PATTERN_TABLE,
  ghostFeed: GHOST_FEED_TABLE,
  sector: SECTOR_TABLE,
};
