import type { PositionTool } from "../types";
import type { DrawingFieldOption, DrawingFieldTable } from "./fieldTypes";

const RISK_MODE_OPTIONS: readonly DrawingFieldOption[] = [
  { value: "percents", label: "%" },
  { value: "money", label: "Money" },
];

/**
 * Long and short position (TradingView docs): Inputs Account size, Lot size, Risk with its mode
 * (percents or money), Leverage (empty: no leverage cap), Entry price, Profit level, Stop
 * level and Qty precision (empty: not rounded); Style the lines, the profit and stop areas,
 * the text, Compact stats mode, Always show stats, the price labels, the labels' background
 * and the border (names unverified). The entry, profit and stop prices are the drawing's points
 * [entry, profit, stop]: the Inputs price fields move them, and they name the points' rows of
 * the Coordinates tab. A position tool's floating toolbar has Template only.
 */
const POSITION_TABLE: DrawingFieldTable = {
  inputs: [
    {
      kind: "number",
      path: ["inputs", "accountSize"],
      label: "Account size",
      min: Number.MIN_VALUE,
    },
    {
      kind: "number",
      path: ["inputs", "lotSize"],
      label: "Lot size",
      min: Number.MIN_VALUE,
    },
    { kind: "number", path: ["inputs", "risk"], label: "Risk", min: 0 },
    {
      kind: "group_choice",
      path: ["inputs", "riskDisplayMode"],
      label: "Risk mode",
      options: RISK_MODE_OPTIONS,
    },
    {
      kind: "number",
      path: ["inputs", "leverage"],
      label: "Leverage",
      min: Number.MIN_VALUE,
      nullable: true,
    },
    {
      kind: "point_price",
      path: ["entryPrice"],
      label: "Entry price",
      point: 0,
    },
    {
      kind: "point_price",
      path: ["profitLevel"],
      label: "Profit level",
      point: 1,
    },
    {
      kind: "point_price",
      path: ["stopLevel"],
      label: "Stop level",
      point: 2,
    },
    {
      kind: "number",
      path: ["inputs", "qtyPrecision"],
      label: "Qty precision",
      min: 0,
      integer: true,
      nullable: true,
    },
  ],
  style: [
    { kind: "stroke", shape: "stroke", path: ["stroke"], label: "Lines" },
    {
      kind: "fill",
      shape: "color",
      path: ["profitFill"],
      label: "Target color",
    },
    { kind: "fill", shape: "color", path: ["stopFill"], label: "Stop color" },
    { kind: "text_style", path: ["textStyle"], label: "Text" },
    { kind: "toggle", path: ["compact"], label: "Compact stats mode" },
    { kind: "toggle", path: ["alwaysShowStats"], label: "Always show stats" },
    { kind: "toggle", path: ["showPriceLabels"], label: "Price labels" },
    {
      kind: "toggle",
      path: ["fillLabelBackground"],
      label: "Fill labels background",
    },
    { kind: "toggle", path: ["drawBorder"], label: "Border" },
  ],
  text: [],
  toolbar: [{ kind: "template" }],
};

/** The Settings fields and floating toolbar of the position tools. */
export const POSITION_TOOL_FIELD_TABLES: {
  readonly [Tool in PositionTool]: DrawingFieldTable;
} = {
  longPosition: POSITION_TABLE,
  shortPosition: POSITION_TABLE,
};
