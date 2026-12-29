import {
  registerOverlay,
  type OverlayFigure,
  type OverlayTemplate,
} from "klinecharts";

import { DRAWING_DEFAULTS } from "../drawings/drawingDefaults";
import { DRAWING_TOOL_DEFINITIONS } from "../drawings/drawingTools";
import { barDurationMs } from "../drawings/geometry/forecasting";
import {
  anchoredVwapPrimitives,
  anchoredVwapSeries,
  profileBars,
  profileUpBarRule,
  volumeProfileOf,
  volumeProfilePrimitives,
  volumeProfileRange,
  type LoadedProfileBars,
  type ProfileResult,
  type VolumeToolBar,
  type VwapPoint,
} from "../drawings/geometry/volumeTools";
import type {
  AnchoredVwapProperties,
  ChartDrawingPoint,
  VolumeProfileProperties,
  VolumeProfileTool,
} from "../drawings/types";
import {
  drawingFigureParams,
  drawingTickSize,
  overlayDrawingShape,
  pointTimeLabelFigures,
  selectionFigures,
  trendFigures,
  type DrawingFigureParams,
  type DrawingOverlayExtend,
} from "./lines";

/** Klinecharts templates of the VOLUME-BASED tools (`DRAWING_TOOL_DEFINITIONS`). */
export const VOLUME_TOOL_OVERLAY_NAMES = {
  anchoredVwap: DRAWING_TOOL_DEFINITIONS.anchoredVwap.overlay,
  fixedRangeVolumeProfile:
    DRAWING_TOOL_DEFINITIONS.fixedRangeVolumeProfile.overlay,
  anchoredVolumeProfile: DRAWING_TOOL_DEFINITIONS.anchoredVolumeProfile.overlay,
} as const;

// ---------------------------------------------------------------------------------------------
// Lower-timeframe bars per drawing (written by `drawings/DrawingDataLoader.tsx`)
// ---------------------------------------------------------------------------------------------

/**
 * The lower-timeframe bars of each volume profile, per chart and drawing id. They are kept
 * here rather than in the overlay's `extendData`: klinecharts deep-merges an `extendData`
 * override into the previous value (arrays by index) and clones it on every override.
 */
const PROFILE_BARS = new WeakMap<object, Map<string, LoadedProfileBars>>();

/** Sets (or, with `null`, clears) the lower-timeframe bars of the profile `id` on `chart`. */
export function setVolumeProfileBars(
  chart: object,
  id: string,
  bars: LoadedProfileBars | null
): void {
  const known = PROFILE_BARS.get(chart);
  if (bars === null) {
    known?.delete(id);
    return;
  }
  if (known === undefined) {
    PROFILE_BARS.set(chart, new Map([[id, bars]]));
  } else {
    known.set(id, bars);
  }
}

/** The lower-timeframe bars `setVolumeProfileBars` set for the profile `id`, or `null`. */
export function volumeProfileBars(
  chart: object,
  id: string
): LoadedProfileBars | null {
  return PROFILE_BARS.get(chart)?.get(id) ?? null;
}

// ---------------------------------------------------------------------------------------------
// Properties
// ---------------------------------------------------------------------------------------------

export function anchoredVwapPropertiesOf(
  data: DrawingOverlayExtend
): AnchoredVwapProperties {
  const shape = overlayDrawingShape("anchoredVwap", data);
  return shape?.tool === "anchoredVwap"
    ? shape.properties
    : DRAWING_DEFAULTS.anchoredVwap();
}

export function volumeProfilePropertiesOf(
  tool: VolumeProfileTool,
  data: DrawingOverlayExtend
): VolumeProfileProperties {
  const shape = overlayDrawingShape(tool, data);
  if (shape !== null) {
    switch (shape.tool) {
      case "fixedRangeVolumeProfile":
      case "anchoredVolumeProfile":
        return shape.properties;
    }
  }
  return DRAWING_DEFAULTS.volumeProfile(tool);
}

// ---------------------------------------------------------------------------------------------
// Figures
// ---------------------------------------------------------------------------------------------

/** The bars a result was computed from: it stays valid while they and the inputs do. */
type ResultKey = {
  inputs: object;
  dataLength: number;
  last: VolumeToolBar | undefined;
  anchor: string;
  loaded: LoadedProfileBars | null;
};

function sameKey(left: ResultKey, right: ResultKey): boolean {
  return (
    left.inputs === right.inputs &&
    left.dataLength === right.dataLength &&
    left.last === right.last &&
    left.anchor === right.anchor &&
    left.loaded === right.loaded
  );
}

/** Results per chart and overlay id, so a redraw without new bars computes nothing. */
type ResultStore<Value> = WeakMap<
  object,
  Map<string, { key: ResultKey; value: Value }>
>;

const VWAP_RESULTS: ResultStore<VwapPoint[]> = new WeakMap();
const PROFILE_RESULTS: ResultStore<ProfileResult | null> = new WeakMap();

function remembered<Value>(
  store: ResultStore<Value>,
  chart: object,
  id: string,
  key: ResultKey,
  compute: () => Value
): Value {
  const byId =
    store.get(chart) ?? new Map<string, { key: ResultKey; value: Value }>();
  store.set(chart, byId);
  const known = byId.get(id);
  if (known !== undefined && sameKey(known.key, key)) {
    return known.value;
  }
  const value = compute();
  byId.set(id, { key, value });
  return value;
}

function placedPoints(params: DrawingFigureParams): ChartDrawingPoint[] {
  return params.overlay.points.flatMap((point) =>
    point.timestamp === undefined || point.value === undefined
      ? []
      : [{ timestamp: point.timestamp, value: point.value }]
  );
}

/**
 * The figures of an anchored VWAP (`anchoredVwapPrimitives`) from the anchor bar to the
 * chart's last bar: it follows the live bars as they come.
 */
export function anchoredVwapFigures(
  params: DrawingFigureParams,
  id: string
): OverlayFigure[] {
  const { chart, xAxis, yAxis } = params;
  const [anchor] = placedPoints(params);
  if (anchor === undefined || xAxis === null || yAxis === null) {
    return [];
  }
  const properties = anchoredVwapPropertiesOf(params.overlay.extendData);
  const bars = chart.getDataList();
  const series = remembered(
    VWAP_RESULTS,
    chart,
    id,
    {
      inputs: properties.inputs,
      dataLength: bars.length,
      last: bars[bars.length - 1],
      anchor: String(anchor.timestamp),
      loaded: null,
    },
    () => anchoredVwapSeries(bars, anchor.timestamp, properties.inputs)
  );
  return [
    ...trendFigures(
      anchoredVwapPrimitives(
        series,
        properties,
        (timestamp) => xAxis.convertTimestampToPixel(timestamp),
        (price) => yAxis.convertToPixel(price)
      ),
      params.theme
    ),
    ...selectionFigures(params),
  ];
}

/**
 * The figures of a fixed range or anchored volume profile (`volumeProfilePrimitives`): built
 * from the lower-timeframe bars the data loader keeps for it (the chart's bars where it has
 * none), over the box from its left border bar to its right one (an anchored profile: to the
 * last bar).
 */
export function volumeProfileFigures(
  tool: VolumeProfileTool,
  params: DrawingFigureParams,
  id: string
): OverlayFigure[] {
  const { chart, xAxis, yAxis } = params;
  const points = placedPoints(params);
  const bars = chart.getDataList();
  const barMs = barDurationMs(chart.getPeriod(), bars);
  const last = bars[bars.length - 1];
  if (
    xAxis === null ||
    yAxis === null ||
    barMs === null ||
    last === undefined
  ) {
    return selectionFigures(params);
  }
  const range = volumeProfileRange(tool, points, barMs, last.timestamp + barMs);
  if (range === null) {
    return selectionFigures(params);
  }
  const properties = volumeProfilePropertiesOf(tool, params.overlay.extendData);
  const loaded = volumeProfileBars(chart, id);
  const tickSize = drawingTickSize(chart);
  const profile = remembered(
    PROFILE_RESULTS,
    chart,
    id,
    {
      inputs: properties.inputs,
      dataLength: bars.length,
      last,
      anchor: `${range.from}|${range.to}|${tickSize ?? ""}`,
      loaded,
    },
    () => {
      const chartBarCount = bars.filter(
        ({ timestamp }) => timestamp >= range.from && timestamp < range.to
      ).length;
      return volumeProfileOf(
        profileBars(bars, loaded, range),
        properties.inputs,
        tickSize,
        profileUpBarRule(tool, chartBarCount)
      );
    }
  );
  if (profile === null) {
    return selectionFigures(params);
  }
  const toX = (timestamp: number) => xAxis.convertTimestampToPixel(timestamp);
  return [
    ...trendFigures(
      volumeProfilePrimitives({
        properties,
        profile,
        left: toX(range.from),
        right: toX(
          tool === "fixedRangeVolumeProfile" ? range.to - barMs : last.timestamp
        ),
        toY: (price) => yAxis.convertToPixel(price),
        paneWidth: params.bounding.width,
      }),
      params.theme
    ),
    ...selectionFigures(params),
  ];
}

// ---------------------------------------------------------------------------------------------
// Templates
// ---------------------------------------------------------------------------------------------

function volumeTemplate(
  name: string,
  totalStep: number,
  figures: (params: DrawingFigureParams, id: string) => OverlayFigure[]
): OverlayTemplate<DrawingOverlayExtend> {
  return {
    name,
    totalStep,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: false,
    // The price of their points is not used (the anchor bar, the border bars).
    needDefaultYAxisFigure: false,
    createPointFigures: (params) =>
      figures(drawingFigureParams(params), params.overlay.id),
    createXAxisFigures: pointTimeLabelFigures,
  };
}

registerOverlay(
  volumeTemplate(VOLUME_TOOL_OVERLAY_NAMES.anchoredVwap, 2, anchoredVwapFigures)
);
registerOverlay(
  volumeTemplate(
    VOLUME_TOOL_OVERLAY_NAMES.fixedRangeVolumeProfile,
    3,
    (params, id) => volumeProfileFigures("fixedRangeVolumeProfile", params, id)
  )
);
registerOverlay(
  volumeTemplate(
    VOLUME_TOOL_OVERLAY_NAMES.anchoredVolumeProfile,
    2,
    (params, id) => volumeProfileFigures("anchoredVolumeProfile", params, id)
  )
);
