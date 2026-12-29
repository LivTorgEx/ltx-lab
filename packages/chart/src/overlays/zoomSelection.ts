import {
  registerOverlay,
  type Chart,
  type Coordinate,
  type OverlayFigure,
  type Point,
} from "klinecharts";

import { resolveChartColor, themeColor } from "../display/chartColor";
import { readChartTheme } from "../display/chartTheme";
import {
  ZOOM_OVERLAY_NAME,
  ZOOM_PRESS_OVERLAY_NAME,
} from "../drawings/drawingController";

/** Opacity of the band between the two clicks (unverified). */
const BAND_ALPHA = 0.15;

/** The colours of the zoom range: its edges and the band between them. */
export type ZoomSelectionColors = {
  edge: string;
  band: string;
};

/**
 * What the zoom tool draws over the pane's height: a line at the first click (and at the
 * pointer before it), then the band between the two points with a line at each edge. The
 * points may be in either order. The figures take no pointer events.
 */
export function zoomSelectionFigures(
  xs: readonly number[],
  height: number,
  colors: ZoomSelectionColors
): OverlayFigure[] {
  const edges = xs.slice(0, 2);
  const lines = edges.map(
    (x): OverlayFigure => ({
      type: "line",
      ignoreEvent: true,
      attrs: {
        coordinates: [
          { x, y: 0 },
          { x, y: height },
        ],
      },
      styles: { style: "solid", size: 1, color: colors.edge },
    })
  );
  const [first, second] = edges;
  if (first === undefined || second === undefined) {
    return lines;
  }
  const band: OverlayFigure = {
    type: "rect",
    ignoreEvent: true,
    attrs: {
      x: Math.min(first, second),
      y: 0,
      width: Math.abs(second - first),
      height,
    },
    styles: { style: "fill", color: colors.band },
  };
  return [band, ...lines];
}

/**
 * The x of the edges of a pressed zoom range: its first point (the pointer before the press,
 * then the press) and, once dragged, its last point (the pointer now). The library's
 * continuous mode keeps a point between bars (`dataIndex` with a fraction) and draws it half
 * a bar right of the pointer, so each edge is drawn on the bar under it (`barX` of the bar's
 * index), where the range of two clicks draws its points and the zoom takes its bars. Without
 * `barX` or an index, the drawn coordinate.
 */
export function zoomPressEdgeXs(
  points: ReadonlyArray<Partial<Point>>,
  coordinates: readonly Coordinate[],
  barX: ((index: number) => number) | null
): number[] {
  const edges = points.length > 1 ? [0, points.length - 1] : [0];
  return edges.flatMap((edge) => {
    const index = points[edge]?.dataIndex;
    if (barX !== null && index !== undefined) {
      return [barX(Math.floor(index))];
    }
    const coordinate = coordinates[edge];
    return coordinate === undefined ? [] : [coordinate.x];
  });
}

/** The zoom range's colours: the theme's primary token. */
function zoomSelectionColors(chart: Chart): ZoomSelectionColors {
  const theme = readChartTheme(chart.getDom());
  return {
    edge: resolveChartColor(themeColor("primary"), theme),
    band: resolveChartColor(themeColor("primary", BAND_ALPHA), theme),
  };
}

/**
 * The Zoom in tool's time range of two clicks (`ZOOM_OVERLAY_NAME`, never saved). The drawing
 * controller zooms the chart to the range when it ends and removes the overlay.
 */
registerOverlay({
  name: ZOOM_OVERLAY_NAME,
  totalStep: 3,
  needDefaultPointFigure: false,
  needDefaultXAxisFigure: true,
  needDefaultYAxisFigure: false,
  createPointFigures: ({ chart, coordinates, bounding }) =>
    zoomSelectionFigures(
      coordinates.map(({ x }) => x),
      bounding.height,
      zoomSelectionColors(chart)
    ),
});

/**
 * The Zoom in tool's first press (`ZOOM_PRESS_OVERLAY_NAME`, never saved): the library's
 * continuous drawing mode takes the press, so a drag draws the range instead of scrolling the
 * chart, and the release ends it. The drawing controller zooms to a dragged range; after a
 * click it goes on with the range of two clicks (`ZOOM_OVERLAY_NAME`).
 */
registerOverlay({
  name: ZOOM_PRESS_OVERLAY_NAME,
  totalStep: 2,
  drawingMode: "continuous",
  needDefaultPointFigure: false,
  needDefaultXAxisFigure: false,
  needDefaultYAxisFigure: false,
  createPointFigures: ({ chart, overlay, coordinates, bounding, xAxis }) =>
    zoomSelectionFigures(
      zoomPressEdgeXs(
        overlay.points,
        coordinates,
        xAxis === null ? null : (index) => xAxis.convertToPixel(index)
      ),
      bounding.height,
      zoomSelectionColors(chart)
    ),
});
