import type { Coordinate } from "klinecharts";
import {
  AnchoredVwap,
  volumeProfileFromBars,
  type VolumeProfileRow,
  type VolumeProfileRowsLayout,
  type VolumeProfileUpBarRule,
  type VolumeProfileValueArea,
} from "@ltx-lab/ta";

import { rangeProfileTimeframe } from "../../chartTypes/lowerTimeframes";
import { priceSourceValue } from "../../chartTypes/priceSource";
import type { DrawingPrimitive } from "../figures";
import type {
  AnchoredVwapProperties,
  ChartDrawingPoint,
  DrawingFill,
  VolumeProfileProperties,
  VolumeProfileTool,
} from "../types";

/** A bar the volume tools read (a klinecharts `KLineData` fits it). */
export type VolumeToolBar = {
  timestamp: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
};

// ---------------------------------------------------------------------------------------------
// Lower-timeframe bars of the volume profiles
// ---------------------------------------------------------------------------------------------

export type LowerTimeframeInput = {
  /** Range start and end, ms (`to` exclusive). */
  from: number;
  to: number;
  /** Chart timeframe, seconds. */
  chartTimeframe: number;
  /** Timeframes the symbol has (seconds); empty: every one. */
  supported: readonly number[];
};

/**
 * The lower timeframe (seconds) a Fixed range or Anchored volume profile reads (TradingView help
 * 43000480324): the first of 1, 5, 15, 30, 60, 240 minutes and 1 day with fewer
 * than 5 000 bars in the range (TradingView's 1 s bars are left out: the chart reads no
 * seconds bars). Timeframes the symbol lacks are skipped; with none left, the longest it has,
 * and without any, the chart's own bars. The range rule of `rangeProfileTimeframe`.
 */
export function lowerTimeframeFor(input: LowerTimeframeInput): number {
  return rangeProfileTimeframe(input);
}

/**
 * The time range (ms, `to` exclusive) a volume profile covers: the fixed range from its left
 * to the end of its right border bar; the anchored profile from the anchor bar to the end of
 * the data. `null` without the points it needs.
 */
export function volumeProfileRange(
  tool: VolumeProfileTool,
  points: readonly ChartDrawingPoint[],
  barMs: number,
  dataEnd: number
): { from: number; to: number } | null {
  const [first, second] = points;
  if (first === undefined) {
    return null;
  }
  switch (tool) {
    case "fixedRangeVolumeProfile":
      return second === undefined
        ? null
        : {
            from: Math.min(first.timestamp, second.timestamp),
            to: Math.max(first.timestamp, second.timestamp) + barMs,
          };
    case "anchoredVolumeProfile":
      return dataEnd > first.timestamp
        ? { from: first.timestamp, to: dataEnd }
        : null;
  }
}

/** Lower-timeframe bars of a profile: the part of the range they cover, oldest first. */
export type LoadedProfileBars = {
  /** Seconds. */
  timeframe: number;
  /** Covered part of the range, ms; `to` exclusive. */
  from: number;
  to: number;
  bars: readonly VolumeToolBar[];
};

/**
 * The bars a profile is built from: the lower-timeframe bars where they cover the range, the
 * chart's bars elsewhere (the older part without lower data, and the bars formed since the
 * load, so an anchored profile follows the live bars), as the TradingView docs say: "chart
 * timeframe when no lower data".
 */
export function profileBars(
  chartBars: readonly VolumeToolBar[],
  loaded: LoadedProfileBars | null,
  range: { from: number; to: number }
): VolumeToolBar[] {
  const inRange = (bar: VolumeToolBar, from: number, to: number) =>
    bar.timestamp >= from && bar.timestamp < to;
  if (loaded === null) {
    return chartBars.filter((bar) => inRange(bar, range.from, range.to));
  }
  const coveredFrom = Math.max(range.from, loaded.from);
  const coveredTo = Math.min(range.to, loaded.to);
  return [
    ...chartBars.filter((bar) => inRange(bar, range.from, coveredFrom)),
    ...loaded.bars.filter((bar) => inRange(bar, coveredFrom, coveredTo)),
    ...chartBars.filter((bar) => inRange(bar, coveredTo, range.to)),
  ];
}

/**
 * The up-bar rule of a profile: close ≥ open in general, close > open only for a Fixed
 * range volume profile over a single chart bar (TradingView help 43000502040, 43000480324).
 */
export function profileUpBarRule(
  tool: VolumeProfileTool,
  chartBarCount: number
): VolumeProfileUpBarRule {
  return tool === "fixedRangeVolumeProfile" && chartBarCount === 1
    ? "closeAboveOpen"
    : "closeAtOrAboveOpen";
}

// ---------------------------------------------------------------------------------------------
// Volume profile rows
// ---------------------------------------------------------------------------------------------

/** Rows of a "Ticks per row" profile on a symbol without a tick size (unverified). */
const FALLBACK_ROWS = 24;

/** A profile's rows (bottom up), point of control and value area. */
export type ProfileResult = {
  rows: VolumeProfileRow[];
  /** Row index of the POC; `null` without volume. */
  poc: number | null;
  valueArea: VolumeProfileValueArea | null;
  top: number;
  bottom: number;
};

/** The rows layout of the inputs ("Ticks per row" needs the symbol's tick). */
export function profileLayout(
  inputs: VolumeProfileProperties["inputs"],
  tickSize: number | null
): VolumeProfileRowsLayout {
  switch (inputs.rowsLayout) {
    case "rows":
      return { kind: "numberOfRows", rows: inputs.rowSize };
    case "ticksPerRow":
      return tickSize === null
        ? { kind: "numberOfRows", rows: FALLBACK_ROWS }
        : { kind: "ticksPerRow", ticks: inputs.rowSize };
  }
}

/** The volume profile of `bars` (`@ltx-lab/ta` `VolumeProfile`); `null` without bars. */
export function volumeProfileOf(
  bars: readonly VolumeToolBar[],
  inputs: VolumeProfileProperties["inputs"],
  tickSize: number | null,
  upBarRule: VolumeProfileUpBarRule
): ProfileResult | null {
  const profile = volumeProfileFromBars(bars, {
    layout: profileLayout(inputs, tickSize),
    ...(tickSize === null ? {} : { tickSize }),
    upBarRule,
  });
  if (profile === undefined) {
    return null;
  }
  return {
    rows: profile.rows(),
    poc: profile.pointOfControl() ?? null,
    valueArea: profile.valueArea(inputs.valueAreaVolume) ?? null,
    top: profile.grid.top,
    bottom: profile.grid.bottom,
  };
}

export type VolumeProfileGeometryInput = {
  properties: VolumeProfileProperties;
  profile: ProfileResult;
  /** Pixel x of the profile's left and right edge. */
  left: number;
  right: number;
  toY: (price: number) => number;
  /** Pane width (px): where "Extend POC" ends. */
  paneWidth: number;
};

function rowFill(
  properties: VolumeProfileProperties,
  inValueArea: boolean,
  up: boolean
): DrawingFill {
  const { style } = properties;
  const color = inValueArea
    ? up
      ? style.valueAreaUpColor
      : style.valueAreaDownColor
    : up
      ? style.upColor
      : style.downColor;
  return { visible: true, color };
}

/** The row's bar length (px) per its volume, for the "Volume" input. */
function rowVolume(
  row: VolumeProfileRow,
  volume: VolumeProfileProperties["inputs"]["volume"]
): number {
  switch (volume) {
    case "upDown":
    case "total":
      return row.up + row.down;
    case "delta":
      return Math.abs(row.up - row.down);
  }
}

/**
 * A volume profile (TradingView docs): the box over the range's high-low, one histogram row per
 * price row (up and down volume side by side, the total, or the delta), longest row
 * `widthPercent` of the box from its `placement` side, value-area rows in their colours, the
 * POC line (extended to the pane's right edge with "Extend right") and the value-area lines.
 */
export function volumeProfilePrimitives(
  input: VolumeProfileGeometryInput
): DrawingPrimitive[] {
  const { properties, profile, toY } = input;
  const { style, inputs } = properties;
  const left = Math.min(input.left, input.right);
  const right = Math.max(input.left, input.right);
  const top = toY(profile.top);
  const bottom = toY(profile.bottom);
  const primitives: DrawingPrimitive[] = [
    {
      kind: "polygon",
      key: "box",
      points: [
        { x: left, y: top },
        { x: right, y: top },
        { x: right, y: bottom },
        { x: left, y: bottom },
      ],
      fill: style.boxFill.visible
        ? style.boxFill
        : { visible: true, color: { ...style.boxFill.color, opacity: 0 } },
      border: null,
      events: true,
    },
  ];
  const width = ((right - left) * style.widthPercent) / 100;
  const largest = Math.max(
    0,
    ...profile.rows.map((row) => rowVolume(row, inputs.volume))
  );
  const area = profile.valueArea;
  const bar = (
    key: string,
    from: number,
    length: number,
    rowTop: number,
    rowBottom: number,
    fill: DrawingFill
  ): DrawingPrimitive => {
    const [x0, x1] =
      style.placement === "right"
        ? [right - from - length, right - from]
        : [left + from, left + from + length];
    return {
      kind: "polygon",
      key,
      points: [
        { x: x0, y: rowTop },
        { x: x1, y: rowTop },
        { x: x1, y: rowBottom },
        { x: x0, y: rowBottom },
      ],
      fill,
      border: null,
      events: true,
    };
  };
  if (largest > 0) {
    profile.rows.forEach((row, index) => {
      const rowTop = toY(row.high);
      const rowBottom = toY(row.low);
      const inArea = area !== null && index >= area.low && index <= area.high;
      const scale = width / largest;
      switch (inputs.volume) {
        case "upDown": {
          const up = row.up * scale;
          const down = row.down * scale;
          if (up > 0) {
            primitives.push(
              bar(
                `row:${index}:up`,
                0,
                up,
                rowTop,
                rowBottom,
                rowFill(properties, inArea, true)
              )
            );
          }
          if (down > 0) {
            primitives.push(
              bar(
                `row:${index}:down`,
                up,
                down,
                rowTop,
                rowBottom,
                rowFill(properties, inArea, false)
              )
            );
          }
          break;
        }
        case "total":
        case "delta": {
          const length = rowVolume(row, inputs.volume) * scale;
          if (length > 0) {
            primitives.push(
              bar(
                `row:${index}`,
                0,
                length,
                rowTop,
                rowBottom,
                rowFill(properties, inArea, row.up >= row.down)
              )
            );
          }
          break;
        }
      }
    });
  }
  const lineEnd = inputs.extendRight ? input.paneWidth : right;
  const level = (
    key: string,
    y: number,
    stroke: VolumeProfileProperties["style"]["poc"]["stroke"]
  ): DrawingPrimitive => ({
    kind: "segment",
    key,
    from: { x: left, y },
    to: { x: lineEnd, y },
    stroke,
    events: true,
  });
  const pocRow = profile.poc === null ? undefined : profile.rows[profile.poc];
  if (style.poc.visible && pocRow !== undefined) {
    primitives.push(
      level("poc", toY((pocRow.high + pocRow.low) / 2), style.poc.stroke)
    );
  }
  const high = area === null ? undefined : profile.rows[area.high];
  const low = area === null ? undefined : profile.rows[area.low];
  if (style.valueAreaLines.visible && high !== undefined && low !== undefined) {
    primitives.push(
      level("vah", toY(high.high), style.valueAreaLines.stroke),
      level("val", toY(low.low), style.valueAreaLines.stroke)
    );
  }
  return primitives;
}

// ---------------------------------------------------------------------------------------------
// Anchored VWAP
// ---------------------------------------------------------------------------------------------

/** One bar of an anchored VWAP: the VWAP and the bands that are on, in their order. */
export type VwapPoint = {
  timestamp: number;
  vwap: number;
  bands: { upper: number; lower: number }[];
};

/**
 * The anchored VWAP from the anchor bar to the last bar (`@ltx-lab/ta` `AnchoredVwap`): the source of
 * every bar (hlc3 by default) weighted by its volume (buy + sell quantity of the bars), with
 * the bands that are on (± multiplier × standard deviation, or × 1 % of the VWAP). Bars
 * before the first volume have no VWAP.
 */
export function anchoredVwapSeries(
  bars: readonly VolumeToolBar[],
  anchorTime: number,
  inputs: AnchoredVwapProperties["inputs"]
): VwapPoint[] {
  const vwap = new AnchoredVwap({
    bandsMode:
      inputs.bandsMode === "stdev" ? "standardDeviation" : "percentage",
    multipliers: inputs.bands
      .filter(({ enabled }) => enabled)
      .map(({ multiplier }) => multiplier),
  });
  const points: VwapPoint[] = [];
  for (const bar of bars) {
    if (bar.timestamp < anchorTime) {
      continue;
    }
    const output = vwap.next(
      priceSourceValue(bar, inputs.source),
      bar.volume ?? 0
    );
    if (output !== undefined) {
      points.push({
        timestamp: bar.timestamp,
        vwap: output.vwap,
        bands: output.bands,
      });
    }
  }
  return points;
}

/**
 * The anchored VWAP's lines (VWAP, and each band's upper and lower line) and the area
 * between the first band's lines (unverified: the band "Background").
 */
export function anchoredVwapPrimitives(
  series: readonly VwapPoint[],
  properties: AnchoredVwapProperties,
  toX: (timestamp: number) => number,
  toY: (price: number) => number
): DrawingPrimitive[] {
  if (series.length === 0) {
    return [];
  }
  const line = (
    price: (point: VwapPoint) => number | undefined
  ): Coordinate[] =>
    series.flatMap((point) => {
      const value = price(point);
      return value === undefined
        ? []
        : [{ x: toX(point.timestamp), y: toY(value) }];
    });
  const primitives: DrawingPrimitive[] = [];
  const bandCount = series[0]?.bands.length ?? 0;
  const firstUpper = line((point) => point.bands[0]?.upper);
  const firstLower = line((point) => point.bands[0]?.lower);
  if (properties.areaFill.visible && bandCount > 0) {
    primitives.push({
      kind: "polygon",
      key: "area",
      points: [...firstUpper, ...[...firstLower].reverse()],
      fill: properties.areaFill,
      border: null,
      events: false,
    });
  }
  for (let band = 0; band < bandCount; band += 1) {
    primitives.push(
      {
        kind: "polyline",
        key: `band:${band}:upper`,
        points:
          band === 0 ? firstUpper : line((point) => point.bands[band]?.upper),
        stroke: properties.upperStroke,
        events: true,
      },
      {
        kind: "polyline",
        key: `band:${band}:lower`,
        points:
          band === 0 ? firstLower : line((point) => point.bands[band]?.lower),
        stroke: properties.lowerStroke,
        events: true,
      }
    );
  }
  primitives.push({
    kind: "polyline",
    key: "vwap",
    points: line((point) => point.vwap),
    stroke: properties.vwapStroke,
    events: true,
  });
  return primitives;
}
