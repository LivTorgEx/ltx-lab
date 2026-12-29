import { PRICE_SOURCE_OPTIONS } from "../../chartTypes/priceSource";
import type { ChannelSectionTool } from "../geometry/channels";
import type {
  DrawingField,
  DrawingFieldTable,
  DrawingToolbarItem,
} from "./fieldTypes";
import { lineTextFields } from "./linesFields";

/** The floating toolbar of a channel: Template, line colour, fill, width, style. */
const CHANNEL_TOOLBAR: readonly DrawingToolbarItem[] = [
  { kind: "template" },
  { kind: "line_color", path: ["stroke", "color"] },
  { kind: "fill", path: ["fill"] },
  { kind: "line_width", path: ["stroke", "width"] },
  { kind: "line_style", path: ["stroke", "style"] },
];

const EXTEND_FIELDS: readonly DrawingField[] = [
  { kind: "toggle", path: ["extendLeft"], label: "Extend left" },
  { kind: "toggle", path: ["extendRight"], label: "Extend right" },
];

/** The Text tab of a channel's label: shown or not, then its text and style. */
const LABEL_FIELDS: readonly DrawingField[] = [
  { kind: "toggle", path: ["label", "visible"], label: "Label" },
  ...lineTextFields(["label"], ["label", "visible"]),
];

const PARALLEL_CHANNEL_TABLE: DrawingFieldTable = {
  inputs: [],
  style: [
    { kind: "stroke", shape: "stroke", path: ["stroke"], label: "Line" },
    {
      kind: "stroke",
      shape: "toggled",
      path: ["midline"],
      label: "Middle line",
    },
    { kind: "fill", shape: "color", path: ["fill"], label: "Background" },
    ...EXTEND_FIELDS,
  ],
  text: LABEL_FIELDS,
  toolbar: CHANNEL_TOOLBAR,
};

/** Flat top/bottom and disjoint channel: the lines, the fill between them and the label. */
const CHANNEL_TABLE: DrawingFieldTable = {
  inputs: [],
  style: [
    { kind: "stroke", shape: "stroke", path: ["stroke"], label: "Line" },
    { kind: "fill", shape: "color", path: ["fill"], label: "Background" },
    ...EXTEND_FIELDS,
  ],
  text: LABEL_FIELDS,
  toolbar: CHANNEL_TOOLBAR,
};

/**
 * The regression trend (TradingView docs): Inputs Source, Upper and Lower deviation (the lower
 * one is negative) with their "Use" toggles; Style the three lines, the fill, Extend lines and
 * Pearson's R. A data tool's floating toolbar has Template only.
 */
const REGRESSION_TREND_TABLE: DrawingFieldTable = {
  inputs: [
    {
      kind: "choice",
      path: ["inputs", "source"],
      label: "Source",
      options: PRICE_SOURCE_OPTIONS,
    },
    {
      kind: "toggle",
      path: ["inputs", "useUpper"],
      label: "Use upper deviation",
    },
    {
      kind: "number",
      path: ["inputs", "upperDeviation"],
      label: "Upper deviation",
      step: 0.1,
      enabledBy: ["inputs", "useUpper"],
    },
    {
      kind: "toggle",
      path: ["inputs", "useLower"],
      label: "Use lower deviation",
    },
    {
      kind: "number",
      path: ["inputs", "lowerDeviation"],
      label: "Lower deviation",
      step: 0.1,
      enabledBy: ["inputs", "useLower"],
    },
  ],
  style: [
    {
      kind: "stroke",
      shape: "toggled",
      path: ["baseLine"],
      label: "Base line",
    },
    { kind: "stroke", shape: "toggled", path: ["upLine"], label: "Up line" },
    {
      kind: "stroke",
      shape: "toggled",
      path: ["downLine"],
      label: "Down line",
    },
    { kind: "fill", shape: "color", path: ["fill"], label: "Background" },
    { kind: "toggle", path: ["extendLines"], label: "Extend lines" },
    { kind: "toggle", path: ["showPearsonsR"], label: "Pearson's R" },
  ],
  text: [],
  toolbar: [{ kind: "template" }],
};

/** The Settings fields and floating toolbar of every CHANNELS tool. */
export const CHANNEL_FIELD_TABLES: {
  readonly [Tool in ChannelSectionTool]: DrawingFieldTable;
} = {
  parallelChannel: PARALLEL_CHANNEL_TABLE,
  regressionTrend: REGRESSION_TREND_TABLE,
  flatTopBottom: CHANNEL_TABLE,
  disjointChannel: CHANNEL_TABLE,
};
