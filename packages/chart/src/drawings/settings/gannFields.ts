import { GANN_TOOL_FEATURES, type GannToolFeatures } from "../geometry/gann";
import type { GannTool } from "../types";
import type {
  DrawingField,
  DrawingFieldTable,
  DrawingToolbarItem,
} from "./fieldTypes";

/** The fields when `on`, else none. */
function when(on: boolean, ...fields: DrawingField[]): DrawingField[] {
  return on ? fields : [];
}

/**
 * The Style tab of a Gann tool (as in TradingView; order unverified): level lines, price and
 * time levels, fans, arcs, angles, background, reverse and labels, each only where the tool
 * draws it.
 */
function gannStyleFields(features: GannToolFeatures): DrawingField[] {
  const fanOnly =
    features.fans && !features.priceLevels && !features.timeLevels;
  return [
    {
      kind: "stroke",
      shape: "width_style",
      path: ["levelsStroke"],
      label: "Levels line",
    },
    ...when(features.priceLevels, {
      kind: "levels",
      shape: "coeff",
      path: ["priceLevels"],
      label: "Price levels",
    }),
    ...when(features.timeLevels, {
      kind: "levels",
      shape: "coeff",
      path: ["timeLevels"],
      label: "Time levels",
    }),
    ...when(features.fans, {
      kind: "levels",
      shape: "ratio",
      path: ["fanLevels"],
      label: fanOnly ? "Levels" : "Fans",
    }),
    ...when(features.arcs, {
      kind: "levels",
      shape: "ratio",
      path: ["arcs"],
      label: "Arcs",
    }),
    ...when(features.angles, {
      kind: "toggle",
      path: ["showAngles"],
      label: "Angles",
    }),
    {
      kind: "fill",
      shape: "opacity",
      path: ["fill"],
      label: "Background",
    },
    ...when(features.reverse, {
      kind: "toggle",
      path: ["reverse"],
      label: "Reverse",
    }),
    { kind: "toggle", path: ["showLabels"], label: "Labels" },
  ];
}

/** The floating toolbar of a Gann tool: Template and the level line width. */
const GANN_TOOLBAR: readonly DrawingToolbarItem[] = [
  { kind: "template" },
  { kind: "line_width", path: ["levelsStroke", "width"] },
];

function gannFieldTable(features: GannToolFeatures): DrawingFieldTable {
  return {
    inputs: [],
    style: gannStyleFields(features),
    text: [],
    toolbar: GANN_TOOLBAR,
  };
}

/** The Settings fields and floating toolbar of every Gann tool. */
export const GANN_FIELD_TABLES: {
  readonly [Tool in GannTool]: DrawingFieldTable;
} = {
  gannBox: gannFieldTable(GANN_TOOL_FEATURES.gannBox),
  gannSquareFixed: gannFieldTable(GANN_TOOL_FEATURES.gannSquareFixed),
  gannSquare: gannFieldTable(GANN_TOOL_FEATURES.gannSquare),
  gannFan: gannFieldTable(GANN_TOOL_FEATURES.gannFan),
};
