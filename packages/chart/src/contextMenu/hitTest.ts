import type {
  BarSpace,
  Chart,
  Indicator,
  IndicatorFigure,
  IndicatorFilter,
  Nullable,
  YAxis,
  YAxisFilter,
} from "klinecharts";

import type { HoveredDrawing } from "../drawings/drawingController";
import { paneSequence } from "../indicators/indicatorOperations";

/**
 * The distance (px) under which the pointer is on an indicator figure: the tolerance
 * klinecharts gives its line figures (`DEVIATION`), used for every figure here.
 */
export const SERIES_HIT_DISTANCE = 2;

/** The klinecharts pane of the time axis. */
const TIME_AXIS_PANE_ID = "x_axis_pane";

/** A point in viewport (client) pixels, as `MouseEvent.clientX` / `clientY`. */
export type HitPoint = { x: number; y: number };

/** A rectangle in viewport (client) pixels. */
export type HitRect = {
  left: number;
  top: number;
  width: number;
  height: number;
};

/** One pane: its whole area, and its drawing area (the rest is its price axes). */
export type HitPane = { paneId: string; root: HitRect; main: HitRect };

/** What an indicator draws near the pointer, in viewport pixels. */
export type SeriesShape =
  | { kind: "segment"; from: HitPoint; to: HitPoint }
  | { kind: "rect"; rect: HitRect }
  | { kind: "circle"; center: HitPoint; radius: number };

/** The shapes one indicator draws near the pointer. */
export type SeriesShapes = {
  indicatorId: string;
  paneId: string;
  shapes: readonly SeriesShape[];
};

/** Everything a right-click can be on, read when it happens. */
export type HitLayers = {
  /** The drawing under the pointer (the drawing session's hover), stored or transient. */
  drawing: HoveredDrawing | null;
  /** The indicators near the pointer that have a menu, topmost first. */
  series: readonly SeriesShapes[];
  /** The shown panes, top to bottom. */
  panes: readonly HitPane[];
  /** The time axis under the panes; `null` before the chart is laid out. */
  timeAxis: HitRect | null;
};

/** What a right-click is on, in hit order: drawing, indicator series, price axis, time axis, chart. */
export type ChartHit =
  | { kind: "drawing"; drawing: HoveredDrawing }
  | { kind: "series"; indicatorId: string; paneId: string }
  | { kind: "price_axis"; paneId: string }
  | { kind: "time_axis" }
  | { kind: "chart"; pane: HitPane };

export function rectContains(rect: HitRect, point: HitPoint): boolean {
  return (
    point.x >= rect.left &&
    point.x <= rect.left + rect.width &&
    point.y >= rect.top &&
    point.y <= rect.top + rect.height
  );
}

/** The distance from `point` to the segment `from`–`to`. */
export function segmentDistance(
  point: HitPoint,
  from: HitPoint,
  to: HitPoint
): number {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const length = dx * dx + dy * dy;
  const along =
    length === 0
      ? 0
      : Math.min(
          1,
          Math.max(
            0,
            ((point.x - from.x) * dx + (point.y - from.y) * dy) / length
          )
        );
  return Math.hypot(
    point.x - (from.x + along * dx),
    point.y - (from.y + along * dy)
  );
}

/** The distance from `point` to the rectangle (0 inside it). */
export function rectDistance(point: HitPoint, rect: HitRect): number {
  const dx = Math.max(
    rect.left - point.x,
    0,
    point.x - (rect.left + rect.width)
  );
  const dy = Math.max(
    rect.top - point.y,
    0,
    point.y - (rect.top + rect.height)
  );
  return Math.hypot(dx, dy);
}

export function shapeDistance(point: HitPoint, shape: SeriesShape): number {
  switch (shape.kind) {
    case "segment":
      return segmentDistance(point, shape.from, shape.to);
    case "rect":
      return rectDistance(point, shape.rect);
    case "circle":
      return Math.max(
        0,
        Math.hypot(point.x - shape.center.x, point.y - shape.center.y) -
          shape.radius
      );
  }
}

/** The first of `series` (topmost first) that draws within `SERIES_HIT_DISTANCE` of `point`. */
export function seriesAt(
  point: HitPoint,
  series: readonly SeriesShapes[]
): SeriesShapes | null {
  return (
    series.find(({ shapes }) =>
      shapes.some((shape) => shapeDistance(point, shape) < SERIES_HIT_DISTANCE)
    ) ?? null
  );
}

/**
 * What a right-click at `point` is on: a drawing under the pointer, then an indicator series
 * within `SERIES_HIT_DISTANCE` of it, then the price axis of a pane, then the time axis, then
 * the chart (a pane's drawing area). `null` off the chart (a pane separator).
 */
export function hitTest(point: HitPoint, layers: HitLayers): ChartHit | null {
  const pane = layers.panes.find(({ root }) => rectContains(root, point));
  if (pane !== undefined && rectContains(pane.main, point)) {
    if (layers.drawing !== null) {
      return { kind: "drawing", drawing: layers.drawing };
    }
    const series = seriesAt(
      point,
      layers.series.filter(({ paneId }) => paneId === pane.paneId)
    );
    if (series !== null) {
      return {
        kind: "series",
        indicatorId: series.indicatorId,
        paneId: series.paneId,
      };
    }
    return { kind: "chart", pane };
  }
  if (pane !== undefined) {
    return { kind: "price_axis", paneId: pane.paneId };
  }
  if (layers.timeAxis !== null && rectContains(layers.timeAxis, point)) {
    return { kind: "time_axis" };
  }
  return null;
}

// ---------------------------------------------------------------------------------------------
// Reading the chart
// ---------------------------------------------------------------------------------------------

/** What the series layer reads of an indicator (a klinecharts `Indicator` is one). */
export type HitTestIndicator = Pick<
  Indicator,
  "id" | "name" | "paneId" | "yAxisId" | "visible" | "zLevel" | "result"
> & {
  figures: ReadonlyArray<Pick<IndicatorFigure, "key" | "type" | "baseValue">>;
};

/** The klinecharts calls the series layer uses (a `Chart` is one). */
export type HitTestChart = Pick<
  Chart,
  "convertToPixel" | "convertFromPixel"
> & {
  getIndicators: (filter?: IndicatorFilter) => readonly HitTestIndicator[];
  getBarSpace: () => Pick<BarSpace, "gapBar">;
  getYAxes: (
    filter: YAxisFilter
  ) => ReadonlyArray<Pick<YAxis, "id" | "getRange">>;
};

/** The value of `key` in an indicator result row when it is a finite number. */
function rowValue(row: object | null, key: string): number | null {
  if (row === null) {
    return null;
  }
  const entry = Object.entries(row).find(([name]) => name === key);
  const value = entry === undefined ? undefined : entry[1];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** The result row of `indicator` at `index`, when it is an object. */
function resultRow(
  indicator: Pick<HitTestIndicator, "result">,
  index: number
): object | null {
  const row = indicator.result[index];
  return typeof row === "object" && row !== null ? row : null;
}

/** The pixel points of `points` on the indicator's pane and axis, relative to its drawing area. */
function pixels(
  chart: HitTestChart,
  indicator: Pick<HitTestIndicator, "paneId" | "yAxisId">,
  points: readonly { dataIndex: number; value: number }[]
): HitPoint[] | null {
  const converted = chart.convertToPixel([...points], {
    paneId: indicator.paneId,
    yAxisId: indicator.yAxisId,
  });
  const list = Array.isArray(converted) ? converted : [converted];
  const result: HitPoint[] = [];
  for (const coordinate of list) {
    if (typeof coordinate.x !== "number" || typeof coordinate.y !== "number") {
      return null;
    }
    result.push({ x: coordinate.x, y: coordinate.y });
  }
  return result.length === points.length ? result : null;
}

/**
 * The shapes `indicator` draws around the bar `index` (its line segments to the bars beside it,
 * its bar and its circle), in viewport pixels of a drawing area whose top left is `origin`. Text
 * figures and figures without a type are not drawn as shapes.
 */
function indicatorShapes(
  chart: HitTestChart,
  indicator: HitTestIndicator,
  index: number,
  origin: HitPoint,
  gapBar: number
): SeriesShape[] {
  const shift = (point: HitPoint): HitPoint => ({
    x: point.x + origin.x,
    y: point.y + origin.y,
  });
  const shapes: SeriesShape[] = [];
  indicator.figures.forEach(({ key, type, baseValue }) => {
    switch (type) {
      case "line": {
        [index - 1, index].forEach((first) => {
          const from = rowValue(resultRow(indicator, first), key);
          const to = rowValue(resultRow(indicator, first + 1), key);
          if (from === null || to === null) {
            return;
          }
          const ends = pixels(chart, indicator, [
            { dataIndex: first, value: from },
            { dataIndex: first + 1, value: to },
          ]);
          const [start, end] = ends ?? [];
          if (start !== undefined && end !== undefined) {
            shapes.push({
              kind: "segment",
              from: shift(start),
              to: shift(end),
            });
          }
        });
        return;
      }
      case "bar":
      case "rect": {
        const value = rowValue(resultRow(indicator, index), key);
        const base =
          baseValue ??
          chart
            .getYAxes({ paneId: indicator.paneId, id: indicator.yAxisId })[0]
            ?.getRange().from;
        if (value === null || base === undefined) {
          return;
        }
        const ends = pixels(chart, indicator, [
          { dataIndex: index, value },
          { dataIndex: index, value: base },
        ]);
        const [top, bottom] = ends ?? [];
        if (top === undefined || bottom === undefined) {
          return;
        }
        const width = Math.max(1, gapBar);
        const start = shift({
          x: top.x - width / 2,
          y: Math.min(top.y, bottom.y),
        });
        shapes.push({
          kind: "rect",
          rect: {
            left: start.x,
            top: start.y,
            width,
            height: Math.max(1, Math.abs(top.y - bottom.y)),
          },
        });
        return;
      }
      case "circle": {
        const value = rowValue(resultRow(indicator, index), key);
        const center =
          value === null
            ? undefined
            : pixels(chart, indicator, [{ dataIndex: index, value }])?.[0];
        if (center !== undefined) {
          shapes.push({
            kind: "circle",
            center: shift(center),
            radius: Math.max(1, gapBar / 2),
          });
        }
        return;
      }
      default:
        return;
    }
  });
  return shapes;
}

/**
 * The shapes the indicators of `pane` that `withMenu` accepts draw around the bar under
 * `point` (`getIndicators` and `convertToPixel` of their figure values at that bar and the bars
 * beside it), topmost first: a higher `zLevel`, then the one drawn later. Hidden indicators
 * draw nothing.
 */
export function seriesShapesAt(
  chart: HitTestChart,
  pane: HitPane,
  point: HitPoint,
  withMenu: (indicator: Pick<Indicator, "id" | "name">) => boolean
): SeriesShapes[] {
  const origin = { x: pane.main.left, y: pane.main.top };
  const converted = chart.convertFromPixel([{ x: point.x - origin.x }], {
    paneId: pane.paneId,
  });
  const at = Array.isArray(converted) ? converted[0] : converted;
  const index = at?.dataIndex;
  if (typeof index !== "number" || !Number.isFinite(index)) {
    return [];
  }
  const { gapBar } = chart.getBarSpace();
  return chart
    .getIndicators({ paneId: pane.paneId })
    .map((indicator, order) => ({ indicator, order }))
    .filter(({ indicator }) => indicator.visible && withMenu(indicator))
    .sort(
      (a, b) => b.indicator.zLevel - a.indicator.zLevel || b.order - a.order
    )
    .map(({ indicator }) => ({
      indicatorId: indicator.id,
      paneId: indicator.paneId,
      shapes: indicatorShapes(chart, indicator, index, origin, gapBar),
    }))
    .filter(({ shapes }) => shapes.length > 0);
}

/** The viewport rectangle of `element`; `null` when it is not shown (no size). */
function elementRect(element: Nullable<HTMLElement>): HitRect | null {
  if (element === null) {
    return null;
  }
  const { left, top, width, height } = element.getBoundingClientRect();
  return width > 0 && height > 0 ? { left, top, width, height } : null;
}

/** What the pane layer reads of a chart (a klinecharts `Chart` is one). */
export type HitGeometryChart = Pick<Chart, "getDom" | "getPaneOptions">;

/**
 * The shown panes of `chart` and its time axis, in viewport pixels from the DOM. A maximized
 * pane hides the others (no height): they are left out.
 */
export function readHitGeometry(
  chart: HitGeometryChart
): Pick<HitLayers, "panes" | "timeAxis"> {
  const panes = paneSequence(chart).flatMap((paneId): HitPane[] => {
    const root = elementRect(chart.getDom(paneId, "root"));
    const main = elementRect(chart.getDom(paneId, "main"));
    return root === null || main === null ? [] : [{ paneId, root, main }];
  });
  return { panes, timeAxis: elementRect(chart.getDom(TIME_AXIS_PANE_ID)) };
}
