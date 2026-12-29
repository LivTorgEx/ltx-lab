import {
  registerOverlay,
  type OverlayFigure,
  type OverlayPerformEventParams,
  type OverlayTemplate,
  type Point,
} from "klinecharts";

import { DRAWING_DEFAULTS } from "../drawings/drawingDefaults";
import { handleFigures } from "../drawings/figures";
import {
  channelPrimitives,
  parallelChannelHandles,
  parallelChannelPrimitives,
  regressionChannel,
  regressionTrendHandles,
  regressionTrendPrimitives,
  type ChannelSectionTool,
} from "../drawings/geometry/channels";
import { isOverlayInProgress } from "../drawings/inProgressOverlay";
import type {
  ChannelProperties,
  ChannelTool,
  ParallelChannelProperties,
  RegressionTrendProperties,
} from "../drawings/types";
import {
  drawingFigureParams,
  overlayDrawingShape,
  pointTimeLabelFigures,
  selectionFigures,
  trendFigures,
  type DrawingFigureParams,
  type DrawingOverlayExtend,
} from "./lines";

/** The template of each CHANNELS tool. */
export const CHANNEL_OVERLAY_NAMES: Readonly<
  Record<ChannelSectionTool, string>
> = {
  parallelChannel: "ltxParallelChannel",
  regressionTrend: "ltxRegressionTrend",
  flatTopBottom: "ltxFlatTopBottom",
  disjointChannel: "ltxDisjointChannel",
};

// ---------------------------------------------------------------------------------------------
// Properties
// ---------------------------------------------------------------------------------------------

export function parallelChannelPropertiesOf(
  data: DrawingOverlayExtend
): ParallelChannelProperties {
  const shape = overlayDrawingShape("parallelChannel", data);
  return shape?.tool === "parallelChannel"
    ? shape.properties
    : DRAWING_DEFAULTS.parallelChannel();
}

export function regressionTrendPropertiesOf(
  data: DrawingOverlayExtend
): RegressionTrendProperties {
  const shape = overlayDrawingShape("regressionTrend", data);
  return shape?.tool === "regressionTrend"
    ? shape.properties
    : DRAWING_DEFAULTS.regressionTrend();
}

export function channelPropertiesOf(
  tool: ChannelTool,
  data: DrawingOverlayExtend
): ChannelProperties {
  const shape = overlayDrawingShape(tool, data);
  if (shape !== null) {
    switch (shape.tool) {
      case "flatTopBottom":
      case "disjointChannel":
        return shape.properties;
    }
  }
  return DRAWING_DEFAULTS.channel(tool);
}

// ---------------------------------------------------------------------------------------------
// Figures
// ---------------------------------------------------------------------------------------------

/**
 * The parallel channel's figures (`parallelChannelPrimitives`); while it is selected, also
 * its width handle at the middle of the parallel line and the point marks.
 */
export function parallelChannelFigures(
  params: DrawingFigureParams
): OverlayFigure[] {
  const properties = parallelChannelPropertiesOf(params.overlay.extendData);
  const figures = trendFigures(
    parallelChannelPrimitives(properties, params.coordinates, params.bounding),
    params.theme
  );
  const selected = params.overlay.extendData?.selected === true;
  return [
    ...figures,
    ...(selected
      ? handleFigures(parallelChannelHandles(params.coordinates), params.theme)
      : []),
    ...selectionFigures(params),
  ];
}

/**
 * The regression trend's figures over the chart's bars between the two points' times
 * (`regressionChannel`, `regressionTrendPrimitives`); none under two bars. While it is drawn,
 * hovered or selected, also its handles at the ends of its base line
 * (`regressionTrendHandles`): the prices of its points are not used, so the library's point
 * handles, at those prices, are off (the template).
 */
export function regressionTrendFigures(
  params: DrawingFigureParams
): OverlayFigure[] {
  const { chart, overlay, xAxis, yAxis } = params;
  const from = overlay.points[0]?.timestamp;
  const to = overlay.points[1]?.timestamp;
  if (
    from === undefined ||
    to === undefined ||
    xAxis === null ||
    yAxis === null
  ) {
    return selectionFigures(params);
  }
  const properties = regressionTrendPropertiesOf(overlay.extendData);
  const channel = regressionChannel(
    chart.getDataList(),
    from,
    to,
    properties.inputs
  );
  if (channel === null) {
    return selectionFigures(params);
  }
  const xOf = (timestamp: number) => xAxis.convertTimestampToPixel(timestamp);
  const yOf = (value: number) => yAxis.convertToPixel(value);
  const data = overlay.extendData;
  const handlesShown =
    isOverlayInProgress(overlay) ||
    data?.selected === true ||
    data?.hovered === true;
  return [
    ...trendFigures(
      regressionTrendPrimitives(channel, properties, xOf, yOf, params.bounding),
      params.theme
    ),
    ...(handlesShown
      ? handleFigures(regressionTrendHandles(channel, xOf, yOf), params.theme)
      : []),
  ];
}

/** The figures of a flat top/bottom or a disjoint channel (`channelPrimitives`). */
export function channelFigures(
  tool: ChannelTool,
  params: DrawingFigureParams
): OverlayFigure[] {
  const properties = channelPropertiesOf(tool, params.overlay.extendData);
  return [
    ...trendFigures(
      channelPrimitives(tool, properties, params.coordinates, params.bounding),
      params.theme
    ),
    ...selectionFigures(params),
  ];
}

// ---------------------------------------------------------------------------------------------
// The third point's time
// ---------------------------------------------------------------------------------------------

type TimedPoint = Partial<Pick<Point, "timestamp" | "dataIndex">>;

/** Gives the point at `target` the time (and bar) of the point at `source`. */
export function alignPointTime(
  points: TimedPoint[],
  target: number,
  source: number
): void {
  const from = points[source];
  const to = points[target];
  if (from === undefined || to === undefined) {
    return;
  }
  if (from.timestamp !== undefined) {
    to.timestamp = from.timestamp;
  }
  if (from.dataIndex !== undefined) {
    to.dataIndex = from.dataIndex;
  }
}

/**
 * The point whose time the third point keeps: the flat line's level sits at the second
 * point's time, the disjoint channel's second line starts at the first point's time
 * (unverified); so the third point moves vertically only and its handle stays on its line.
 */
export const THIRD_POINT_TIME_SOURCE: Readonly<Record<ChannelTool, number>> = {
  flatTopBottom: 1,
  disjointChannel: 0,
};

function alignThirdPoint(tool: ChannelTool) {
  return ({ points }: OverlayPerformEventParams) => {
    if (points.length >= 3) {
      alignPointTime(points, 2, THIRD_POINT_TIME_SOURCE[tool]);
    }
  };
}

// ---------------------------------------------------------------------------------------------
// Templates
// ---------------------------------------------------------------------------------------------

function channelTemplate(
  tool: ChannelTool
): OverlayTemplate<DrawingOverlayExtend> {
  return {
    name: CHANNEL_OVERLAY_NAMES[tool],
    totalStep: 4,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: true,
    createPointFigures: (params) =>
      channelFigures(tool, drawingFigureParams(params)),
    createXAxisFigures: pointTimeLabelFigures,
    performEventMoveForDrawing: alignThirdPoint(tool),
    performEventPressedMove: alignThirdPoint(tool),
  };
}

registerOverlay<DrawingOverlayExtend>({
  name: CHANNEL_OVERLAY_NAMES.parallelChannel,
  totalStep: 4,
  needDefaultPointFigure: true,
  needDefaultXAxisFigure: false,
  needDefaultYAxisFigure: true,
  createPointFigures: (params) =>
    parallelChannelFigures(drawingFigureParams(params)),
  createXAxisFigures: pointTimeLabelFigures,
});

registerOverlay<DrawingOverlayExtend>({
  name: CHANNEL_OVERLAY_NAMES.regressionTrend,
  totalStep: 3,
  // Its handles sit on its base line (`regressionTrendFigures`), not at its points' prices.
  needDefaultPointFigure: false,
  needDefaultXAxisFigure: false,
  needDefaultYAxisFigure: false,
  createPointFigures: (params) =>
    regressionTrendFigures(drawingFigureParams(params)),
  createXAxisFigures: pointTimeLabelFigures,
});

registerOverlay(channelTemplate("flatTopBottom"));
registerOverlay(channelTemplate("disjointChannel"));
