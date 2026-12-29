import { PRICE_SOURCE_OPTIONS } from "../../chartTypes/priceSource";
import type { VolumeProfileTool } from "../types";
import type {
  DrawingField,
  DrawingFieldOption,
  DrawingFieldPath,
  DrawingFieldTable,
} from "./fieldTypes";

/** The VOLUME-BASED tools of the drawing toolbar's slot 5. */
export type VolumeTool = "anchoredVwap" | VolumeProfileTool;

const BANDS_MODE_OPTIONS: readonly DrawingFieldOption[] = [
  { value: "stdev", label: "Standard deviation" },
  { value: "percentage", label: "Percentage" },
];

/**
 * Band `band` (from 0) of the Anchored VWAP: whether it is drawn, and its multiplier (of the
 * standard deviation, or of 1 % of the VWAP), which is disabled while the band is off.
 */
function vwapBandFields(band: number): DrawingField[] {
  const shown = band + 1;
  const enabled: DrawingFieldPath = ["inputs", "bands", band, "enabled"];
  return [
    { kind: "toggle", path: enabled, label: `Band #${shown}` },
    {
      kind: "number",
      path: ["inputs", "bands", band, "multiplier"],
      label: `Bands multiplier #${shown}`,
      min: 0,
      enabledBy: enabled,
    },
  ];
}

/**
 * Anchored VWAP (TradingView docs): Inputs Source (hlc3), the bands calculation mode and
 * bands #1 to #3 (on or off, and the multiplier: 1 on, 2 and 3 off); Style the VWAP, the upper
 * and lower band lines and the background between the first band's lines. A data tool's
 * floating toolbar has Template only.
 */
const ANCHORED_VWAP_TABLE: DrawingFieldTable = {
  inputs: [
    {
      kind: "choice",
      path: ["inputs", "source"],
      label: "Source",
      options: PRICE_SOURCE_OPTIONS,
    },
    {
      kind: "choice",
      path: ["inputs", "bandsMode"],
      label: "Bands calculation mode",
      options: BANDS_MODE_OPTIONS,
    },
    // Bands #1 to #3 (`inputs.bands`).
    ...[0, 1, 2].flatMap((band) => vwapBandFields(band)),
  ],
  style: [
    { kind: "stroke", shape: "stroke", path: ["vwapStroke"], label: "VWAP" },
    {
      kind: "stroke",
      shape: "stroke",
      path: ["upperStroke"],
      label: "Upper band",
    },
    {
      kind: "stroke",
      shape: "stroke",
      path: ["lowerStroke"],
      label: "Lower band",
    },
    { kind: "fill", shape: "color", path: ["areaFill"], label: "Background" },
  ],
  text: [],
  toolbar: [{ kind: "template" }],
};

const ROWS_LAYOUT_OPTIONS: readonly DrawingFieldOption[] = [
  { value: "rows", label: "Number of rows" },
  { value: "ticksPerRow", label: "Ticks per row" },
];

const VOLUME_OPTIONS: readonly DrawingFieldOption[] = [
  { value: "upDown", label: "Up/Down" },
  { value: "total", label: "Total" },
  { value: "delta", label: "Delta" },
];

const PLACEMENT_OPTIONS: readonly DrawingFieldOption[] = [
  { value: "left", label: "Left" },
  { value: "right", label: "Right" },
];

/** The Inputs of a volume profile; "Extend right" is the fixed range's only. */
function profileInputs(extendRight: boolean): DrawingField[] {
  return [
    {
      kind: "choice",
      path: ["inputs", "rowsLayout"],
      label: "Rows layout",
      options: ROWS_LAYOUT_OPTIONS,
    },
    {
      kind: "number",
      path: ["inputs", "rowSize"],
      label: "Row size",
      min: 1,
      integer: true,
    },
    {
      kind: "choice",
      path: ["inputs", "volume"],
      label: "Volume",
      options: VOLUME_OPTIONS,
    },
    {
      kind: "number",
      path: ["inputs", "valueAreaVolume"],
      label: "Value area volume",
      min: 0,
      max: 100,
      unit: "%",
    },
    ...(extendRight
      ? [
          {
            kind: "toggle",
            path: ["inputs", "extendRight"],
            label: "Extend right",
          } satisfies DrawingField,
        ]
      : []),
  ];
}

/** The Style of a volume profile (TradingView docs; names unverified). */
const PROFILE_STYLE: readonly DrawingField[] = [
  {
    kind: "number",
    path: ["style", "widthPercent"],
    label: "Width",
    min: 0,
    max: 100,
    unit: "%",
    section: "Volume profile",
  },
  {
    kind: "choice",
    path: ["style", "placement"],
    label: "Placement",
    options: PLACEMENT_OPTIONS,
    section: "Volume profile",
  },
  {
    kind: "color",
    path: ["style", "upColor"],
    label: "Up volume",
    section: "Volume profile",
  },
  {
    kind: "color",
    path: ["style", "downColor"],
    label: "Down volume",
    section: "Volume profile",
  },
  {
    kind: "color",
    path: ["style", "valueAreaUpColor"],
    label: "Value area up",
    section: "Volume profile",
  },
  {
    kind: "color",
    path: ["style", "valueAreaDownColor"],
    label: "Value area down",
    section: "Volume profile",
  },
  { kind: "stroke", shape: "toggled", path: ["style", "poc"], label: "POC" },
  {
    kind: "stroke",
    shape: "toggled",
    path: ["style", "valueAreaLines"],
    label: "Value area",
  },
  {
    kind: "fill",
    shape: "color",
    path: ["style", "boxFill"],
    label: "Background",
  },
];

const FIXED_RANGE_TABLE: DrawingFieldTable = {
  inputs: profileInputs(true),
  style: PROFILE_STYLE,
  text: [],
  toolbar: [{ kind: "template" }],
};

const ANCHORED_PROFILE_TABLE: DrawingFieldTable = {
  inputs: profileInputs(false),
  style: PROFILE_STYLE,
  text: [],
  toolbar: [{ kind: "template" }],
};

/** The Settings fields and floating toolbar of the VOLUME-BASED tools. */
export const VOLUME_TOOL_FIELD_TABLES: {
  readonly [Tool in VolumeTool]: DrawingFieldTable;
} = {
  anchoredVwap: ANCHORED_VWAP_TABLE,
  fixedRangeVolumeProfile: FIXED_RANGE_TABLE,
  anchoredVolumeProfile: ANCHORED_PROFILE_TABLE,
};
