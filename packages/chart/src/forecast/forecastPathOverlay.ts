import type {
  Chart,
  Coordinate,
  OverlayFigure,
  OverlayTemplate,
} from "klinecharts";

import { resolveChartColor, themeColor } from "../display/chartColor";
import { readChartTheme } from "../display/chartTheme";
import type {
  DrawingArm,
  DrawingControllerCallbacks,
  DrawingControllerChart,
  DrawingControllerEvent,
  DrawingControllerOverlay,
} from "../drawings/drawingController";
import { pointIndexOfFigureKey } from "../drawings/handles";
import { isOverlayInProgress } from "../drawings/inProgressOverlay";
import type { TransientDrawingPress } from "../drawings/transientDrawings";
import { CANDLE_PANE_ID } from "../indicators/indicatorOperations";
import { canvasRightOffset } from "../settings/canvasStyles";
import type { ChartColor } from "../types/client/color";
import type { KLineChartNotice } from "../types/client/notice";
import {
  continuedForecastAnchors,
  FORECAST_POINT_AFTER_LAST,
  FORECAST_POINT_AFTER_START,
  forecastAnchorsWithDroppedPoint,
  forecastPointsWithAnchorTimes,
  forecastPointsWithDragged,
  forecastUnplacedNotice,
  normalizeForecastAnchors,
  sameForecastAnchors,
  unplacedForecastPoints,
  type ForecastMenuTarget,
  type ForecastPathActions,
  type ForecastPathPoint,
  type ForecastPointRule,
} from "./forecastAnchors";
import {
  forecastAnchorDisplayPoints,
  forecastDisplayTimestamp,
  sameForecastPoints,
} from "./forecastDisplayBars";
import {
  forecastSwingLines,
  type ForecastSwingSegment,
} from "./forecastSwings";
import type {
  ChartForecastProps,
  ForecastAnchor,
  ForecastOrigin,
} from "./types";

/** The registered overlay template of the forecast path (never saved). */
export const FORECAST_PATH_OVERLAY = "ltxForecastPath";
/** The overlay group of the forecast path. */
export const FORECAST_GROUP_ID = "ltx-forecast";
/** The id of the forecast path's overlay: one path per chart. */
export const FORECAST_PATH_ID = "ltx_forecast_path";
/**
 * The id of a continuation's overlay (Continue drawing): the new points from the path's last
 * point, drawn until the double-click; the path itself stays as it is meanwhile.
 */
export const FORECAST_CONTINUE_ID = "ltx_forecast_continue";
/** The figure key of the path's line (a press on it drags a new point out of it). */
export const FORECAST_LINE_KEY = "forecast:line";
/** The figure key of the path's swing lines (they take no event). */
export const FORECAST_SWINGS_KEY = "forecast:swings";
/**
 * Clicks of a path: points until the double-click (an open point count), so a drawing never
 * ends before it.
 */
const FORECAST_PATH_STEPS = Number.MAX_SAFE_INTEGER;
/** Room right of the last bar while the forecast is drawn: a share of the pane's width. */
export const FORECAST_RIGHT_ROOM = 0.4;
/**
 * Klinecharts' default count of the data's bars that stay in the pane at the right scroll
 * limit (`setLeftMinVisibleBarCount`): the scroll stops one pane minus these bars past the
 * newest data bar.
 */
const DEFAULT_LEFT_MIN_VISIBLE_BARS = 2;
/** The path's line width (px), and the swing lines' width. */
const PATH_WIDTH = 2;
/** While swing lines are drawn, the path's line is a thin dashed guide (px). */
const GUIDE_WIDTH = 1;
const GUIDE_DASH = [4, 4];

/** The path's colour: the theme's primary. */
export const FORECAST_PATH_COLOR: ChartColor = themeColor("primary");

/**
 * The swing segments of the path (`forecastSwingSegments`), read through a function:
 * klinecharts merges plain arrays into the previous ones on `overrideOverlay`, which would
 * keep the tail of a longer list. A new function is a new list.
 */
export type ForecastSwingFeed = () => readonly ForecastSwingSegment[];

/** The swing feed of a path without swing segments. */
export const NO_FORECAST_SWINGS: ForecastSwingFeed = () => [];

/** The path overlay's `extendData`: where the path starts, its colour and its swings. */
export type ForecastPathFeed = {
  /**
   * (T0, P0): the path starts here; it is not an overlay point, so it never moves. A
   * continuation starts at the path's last anchor.
   */
  origin: ForecastOrigin;
  color: ChartColor;
  /** The path's swing segments; none without it (a continuation, a path being drawn). */
  swings?: ForecastSwingFeed;
};

/**
 * The path's line from its start (`start`, `null` when it is not on the chart) through the
 * points (the anchors, and while it is drawn the point under the pointer). The line takes a
 * press: a drag drags a new point out of it (`forecastPathEvents`), and the path itself never
 * moves.
 *
 * `swingLines` (pixels, `forecastSwingLines`) are the forecast's up and down swings between
 * points: solid lines of the path's width that take no event. While there are any, the path's
 * line is a thin dashed guide; it still takes the presses, clicks and right-clicks.
 */
export function forecastPathFigures(
  start: Coordinate | null,
  coordinates: readonly Coordinate[],
  color: string,
  swingLines: readonly (readonly Coordinate[])[] = []
): OverlayFigure[] {
  const line = start === null ? [...coordinates] : [start, ...coordinates];
  if (line.length < 2) {
    return [];
  }
  const swings = swingLines
    .filter((swing) => swing.length > 1)
    .map((swing) => ({ coordinates: [...swing] }));
  const path: OverlayFigure = {
    key: FORECAST_LINE_KEY,
    type: "line",
    attrs: { coordinates: line },
    styles:
      swings.length === 0
        ? { style: "solid", size: PATH_WIDTH, color }
        : {
            style: "dashed",
            size: GUIDE_WIDTH,
            color,
            dashedValue: GUIDE_DASH,
          },
  };
  return swings.length === 0
    ? [path]
    : [
        path,
        {
          key: FORECAST_SWINGS_KEY,
          type: "line",
          ignoreEvent: true,
          attrs: swings,
          styles: { style: "solid", size: PATH_WIDTH, color },
        },
      ];
}

/**
 * The forecast path template (`FORECAST_PATH_OVERLAY`): the line from (T0, P0) through the
 * anchors, and the swing lines of its segments whose ends are where the overlay draws them
 * (`forecastSwingLines`), in the theme's primary. The point handles are klinecharts' own; they
 * drag single anchors. A continuation's overlay uses it too, with its line from the path's last
 * point and no swing lines.
 */
export const FORECAST_PATH_TEMPLATE: OverlayTemplate<
  ForecastPathFeed | undefined
> = {
  name: FORECAST_PATH_OVERLAY,
  totalStep: FORECAST_PATH_STEPS,
  needDefaultPointFigure: true,
  needDefaultXAxisFigure: false,
  needDefaultYAxisFigure: false,
  createPointFigures: ({ chart, overlay, coordinates, xAxis, yAxis }) => {
    const feed = overlay.extendData;
    if (feed === undefined) {
      return [];
    }
    const color = resolveChartColor(feed.color, readChartTheme(chart.getDom()));
    if (xAxis === null || yAxis === null) {
      return forecastPathFigures(null, coordinates, color);
    }
    const dataList = chart.getDataList();
    const pixelOf = ({ time, price }: ForecastAnchor): Coordinate => ({
      x: xAxis.convertTimestampToPixel(
        forecastDisplayTimestamp(time, dataList)
      ),
      y: yAxis.convertToPixel(price),
    });
    const startPoint = {
      timestamp: forecastDisplayTimestamp(feed.origin.time, dataList),
      value: feed.origin.price,
    };
    const swingLines = forecastSwingLines(
      feed.swings?.() ?? [],
      startPoint,
      overlay.points,
      dataList
    ).map((swing) => swing.map(pixelOf));
    return forecastPathFigures(
      pixelOf(feed.origin),
      coordinates,
      color,
      swingLines
    );
  },
};

/** What the forecast tool uses of the chart; a klinecharts `Chart` fits it. */
export type ForecastPathChart = Pick<
  DrawingControllerChart,
  | "getOverlays"
  | "createOverlay"
  | "overrideOverlay"
  | "removeOverlay"
  | "getDataList"
  | "getSize"
  | "getBarSpace"
  | "convertToPixel"
  | "convertFromPixel"
> &
  Pick<Chart, "setOffsetRightDistance" | "scrollByDistance">;

/**
 * The forecast path's overlay (or a continuation's, `FORECAST_CONTINUE_ID`) on the chart: none,
 * in progress (the tool is armed) or drawn.
 */
export type ForecastPathOverlayState = "none" | "drawing" | "drawn";

export function forecastPathOverlayState(
  chart: Pick<ForecastPathChart, "getOverlays">,
  id: string = FORECAST_PATH_ID
): ForecastPathOverlayState {
  const [overlay] = chart.getOverlays({ id });
  if (overlay === undefined) {
    return "none";
  }
  return isOverlayInProgress(overlay) ? "drawing" : "drawn";
}

/** What the forecast path does with its overlay's events, besides selection and hover. */
export type ForecastPathEvents = {
  /** The path was finished: a double-click, or the last click. */
  onDrawEnd: DrawingControllerCallbacks["onDrawEnd"];
  /**
   * A press on an anchor (it moves) or on the line (a drag drags a new point out of it), the
   * drag, and the drop.
   */
  onPressedMoveStart: DrawingControllerCallbacks["onPressedMoveStart"];
  onPressedMoving: DrawingControllerCallbacks["onPressedMoving"];
  onPressedMoveEnd: DrawingControllerCallbacks["onPressedMoveEnd"];
  /** A right-click while the path is drawn cancels the tool. */
  onCancel: () => void;
  /** A right-click on the drawn path: what it hit, for the rows of its menu. */
  onMenuTarget: (event: DrawingControllerEvent) => void;
  /** A double-click on the drawn path opens its Settings. */
  onOpenSettings: () => void;
  onRemoved: DrawingControllerCallbacks["onRemoved"];
};

/**
 * The overlay callbacks of the forecast path: the transient drawing's selection, hover and
 * context menu (`transient`, from the drawing session) and the path's own events. A
 * right-click on the path in progress cancels the tool instead of opening a menu.
 */
export function forecastPathCallbacks(
  transient: DrawingControllerCallbacks,
  events: ForecastPathEvents
): DrawingControllerCallbacks {
  return {
    ...transient,
    onDrawEnd: events.onDrawEnd,
    onPressedMoveStart: events.onPressedMoveStart,
    onPressedMoving: events.onPressedMoving,
    onPressedMoveEnd: events.onPressedMoveEnd,
    onRightClick: (event) => {
      if (isOverlayInProgress(event.overlay)) {
        event.preventDefault?.();
        events.onCancel();
        return;
      }
      events.onMenuTarget(event);
      transient.onRightClick?.(event);
    },
    onDoubleClick: (event) => {
      if (!isOverlayInProgress(event.overlay)) {
        events.onOpenSettings();
      }
    },
    onRemoved: (event) => {
      transient.onRemoved?.(event);
      events.onRemoved?.(event);
    },
  };
}

/**
 * The points given to the path overlay: copies. Klinecharts moves a dragged anchor by writing
 * into the overlay's point object (`OverlayImp.eventPressedPointMove`), so the overlay must not
 * hold the objects of `ForecastPathState.written`: the drag would change them too, and the drop
 * would read the moved anchor as unchanged and put it back.
 */
function overlayPoints(
  points: readonly ForecastPathPoint[]
): ForecastPathPoint[] {
  return points.map((point) => ({ ...point }));
}

/**
 * The `createOverlay` options of the forecast path: on the candle pane, in normal mode (no
 * magnet), at `points` (a restored path) or without points (the tool starts drawing it).
 */
export function forecastPathOverlay(
  feed: ForecastPathFeed,
  callbacks: DrawingControllerCallbacks,
  points?: readonly ForecastPathPoint[]
): DrawingControllerOverlay {
  return {
    id: FORECAST_PATH_ID,
    name: FORECAST_PATH_OVERLAY,
    groupId: FORECAST_GROUP_ID,
    paneId: CANDLE_PANE_ID,
    mode: "normal",
    extendData: feed,
    ...(points === undefined ? {} : { points: overlayPoints(points) }),
    ...callbacks,
  };
}

/**
 * The forecast's room right of the last bar: whether the chart has it, and the Canvas right
 * margin (Settings → Canvas, in bars) the chart gets back without it.
 */
export type ForecastRightRoom = {
  applied: boolean;
  marginRightBars: number;
};

/** Room for the forecast right of the last bar: `FORECAST_RIGHT_ROOM` of the pane's width. */
export function applyForecastRightRoom(
  chart: Pick<ForecastPathChart, "getSize" | "setOffsetRightDistance">,
  room: ForecastRightRoom
): void {
  const width = chart.getSize(CANDLE_PANE_ID, "main")?.width;
  if (width !== undefined && width > 0) {
    chart.setOffsetRightDistance(width * FORECAST_RIGHT_ROOM);
    room.applied = true;
  }
}

/**
 * The Canvas right margin again once the forecast needs no room (the path is cleared or
 * hidden, the tool is cancelled, the chart unmounts). Klinecharts keeps the last right offset
 * for Scroll to the most recent bar and for the next period or symbol, so without this the
 * room would stay. Nothing happens while the room is not applied. With `keepView` (the release
 * after a shown path: Clear or Exit) the bars stay where they are: klinecharts' new right
 * offset moves the newest bar to it, so the chart scrolls back by that move. Without it the
 * view returns to the newest bar, as it came.
 */
export function releaseForecastRightRoom(
  chart: Pick<
    ForecastPathChart,
    | "getBarSpace"
    | "setOffsetRightDistance"
    | "getDataList"
    | "convertToPixel"
    | "scrollByDistance"
  >,
  room: ForecastRightRoom,
  keepView = false
): void {
  if (!room.applied) {
    return;
  }
  room.applied = false;
  const newest = chart.getDataList().length - 1;
  const before = keepView ? dataIndexPixel(chart, newest) : null;
  chart.setOffsetRightDistance(
    canvasRightOffset(room, chart.getBarSpace().bar)
  );
  const after = before === null ? null : dataIndexPixel(chart, newest);
  if (before !== null && after !== null && before !== after) {
    chart.scrollByDistance(before - after);
  }
}

/**
 * The right scroll limit while the forecast needs room (the tool is armed or a path is shown):
 * a full pane past the data's newest bar, so the next point can land up to a pane after the
 * path's last point. The forecast candles enter the data page by page, and klinecharts asks for
 * the next page whenever the data's end comes into view, so once the pages reach the path's
 * last point the limit counts from it. Klinecharts keeps the limit through a period or symbol
 * change, so the returned function puts its default back.
 */
export function applyForecastScrollReach(
  chart: Pick<Chart, "setLeftMinVisibleBarCount">
): () => void {
  chart.setLeftMinVisibleBarCount(0);
  return () => {
    chart.setLeftMinVisibleBarCount(DEFAULT_LEFT_MIN_VISIBLE_BARS);
  };
}

/** The x pixel of the bar at `index` on the candle pane; `null` when it has none. */
export function dataIndexPixel(
  chart: Pick<ForecastPathChart, "convertToPixel">,
  index: number
): number | null {
  if (index < 0) {
    return null;
  }
  const converted = chart.convertToPixel([{ dataIndex: index }], {
    paneId: CANDLE_PANE_ID,
  });
  const x = (Array.isArray(converted) ? converted[0] : converted)?.x;
  return x === undefined || !Number.isFinite(x) ? null : x;
}

/**
 * Room after the path's last point for a continuation (Continue drawing), as a new path gets
 * room after the last bar: when `last` is right of `1 − FORECAST_RIGHT_ROOM` of the pane's
 * width, or past its right edge, the chart scrolls left until it is there, so the next clicks
 * can land after it. Klinecharts stops the scroll once the newest bar reaches the pane's left
 * edge; the continuation first adds the forecast candles up to `last` (`reachForecast`), so the
 * newest data bar is the forecast end and the room is always there. A point already left of
 * there moves nothing.
 */
export function applyForecastContinueRoom(
  chart: Pick<ForecastPathChart, "getSize" | "getDataList" | "convertToPixel"> &
    Pick<Chart, "scrollByDistance">,
  last: ForecastAnchor
): void {
  const width = chart.getSize(CANDLE_PANE_ID, "main")?.width;
  const pixel = pixelAtPoint(chart, {
    timestamp: forecastDisplayTimestamp(last.time, chart.getDataList()),
    value: last.price,
  });
  if (width === undefined || width <= 0 || pixel === null) {
    return;
  }
  const target = width * (1 - FORECAST_RIGHT_ROOM);
  if (pixel.x > target) {
    chart.scrollByDistance(target - pixel.x);
  }
}

// ---------------------------------------------------------------------------------------------
// The path's events
// ---------------------------------------------------------------------------------------------

/** What the forecast path uses of the chart's drawing session (a `DrawingSession` fits it). */
export type ForecastPathSession = {
  armed: DrawingArm | null;
  /** Continue drawing arms the forecast tool. */
  armTool: (tool: DrawingArm) => void;
  disarm: () => void;
  /** Settings… of the selection (the selected path). */
  requestSettings: () => void;
  /** The selection, hover and menu callbacks of a transient drawing's overlay. */
  transientCallbacks: (id: string) => DrawingControllerCallbacks;
};

/**
 * A press on the line: `point` is where the new point it drags out of the line is now (`null`
 * until the pointer moved: a press without a drag is a click, which adds nothing).
 */
export type ForecastLinePress = { point: ForecastPathPoint | null };

/**
 * What the path's overlay events read when they fire: the latest props and session, the
 * chart's period, the chart's notice callback, and the path's own state.
 */
export type ForecastPathState = {
  forecast: ChartForecastProps | null;
  session: ForecastPathSession | null;
  periodMs: number;
  /** `KLineChart`'s `onNotice`: points that were not placed are reported through it. */
  onNotice: ((notice: KLineChartNotice) => void) | undefined;
  /** The points last written to the path overlay (the anchors in their slots). */
  written: readonly ForecastPathPoint[];
  /** An anchor or the line is pressed: the overlay's points are not replaced meanwhile. */
  pressing: boolean;
  /** The line is pressed (a new point is dragged out of it); `null` otherwise. */
  linePress: ForecastLinePress | null;
  /** What the latest right-click on the drawn path hit (its menu's rows read it). */
  menuTarget: ForecastMenuTarget | null;
};

/** Writes `points` to the path overlay when they differ from the last written ones. */
export function writeForecastPathPoints(
  state: ForecastPathState,
  chart: Pick<ForecastPathChart, "overrideOverlay">,
  points: readonly ForecastPathPoint[]
): void {
  if (sameForecastPoints(points, state.written)) {
    return;
  }
  state.written = points;
  chart.overrideOverlay({
    id: FORECAST_PATH_ID,
    points: overlayPoints(points),
  });
}

/** The chart's time (a bucket open) and price at a pixel of the candle pane; `null` off its scales. */
function pointAtPixel(
  chart: Pick<ForecastPathChart, "convertFromPixel">,
  x: number,
  y: number
): ForecastPathPoint | null {
  const converted = chart.convertFromPixel([{ x, y }], {
    paneId: CANDLE_PANE_ID,
  });
  const [point] = Array.isArray(converted) ? converted : [converted];
  const timestamp = point?.timestamp;
  const value = point?.value;
  return timestamp !== undefined &&
    value !== undefined &&
    Number.isFinite(timestamp) &&
    Number.isFinite(value)
    ? { timestamp, value }
    : null;
}

/**
 * What a right-click on the drawn path hit: a point handle (klinecharts' point figure), or the
 * line in the bucket under the pointer; `null` for anything else.
 */
export function forecastMenuTargetOf(
  chart: Pick<ForecastPathChart, "convertFromPixel">,
  event: Pick<DrawingControllerEvent, "figure" | "x" | "y">
): ForecastMenuTarget | null {
  const key = event.figure?.key;
  const index = pointIndexOfFigureKey(key);
  if (index !== null) {
    return { kind: "point", index };
  }
  if (
    key !== FORECAST_LINE_KEY ||
    event.x === undefined ||
    event.y === undefined
  ) {
    return null;
  }
  const bucketOpen = pointAtPixel(chart, event.x, event.y)?.timestamp;
  return bucketOpen === undefined ? null : { kind: "line", bucketOpen };
}

/**
 * How near (px) a touch long press must be to a point or the line of the path to be on it:
 * klinecharts' touch radius. A finger is wider than the line and the point handles, which a
 * long press finds without the path being selected.
 */
export const FORECAST_LONG_PRESS_REACH = 10;

/** The candle pane pixel of `point`; `null` off its scales. */
function pixelAtPoint(
  chart: Pick<ForecastPathChart, "convertToPixel">,
  point: ForecastPathPoint
): Coordinate | null {
  const converted = chart.convertToPixel([point], { paneId: CANDLE_PANE_ID });
  const [pixel] = Array.isArray(converted) ? converted : [converted];
  const x = pixel?.x;
  const y = pixel?.y;
  return x !== undefined &&
    y !== undefined &&
    Number.isFinite(x) &&
    Number.isFinite(y)
    ? { x, y }
    : null;
}

/** The distance (px) from `at` to the segment from `from` to `to`. */
function segmentDistance(
  at: Coordinate,
  from: Coordinate,
  to: Coordinate
): number {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const length = dx * dx + dy * dy;
  const along =
    length === 0
      ? 0
      : Math.min(
          1,
          Math.max(0, ((at.x - from.x) * dx + (at.y - from.y) * dy) / length)
        );
  return Math.hypot(at.x - (from.x + along * dx), at.y - (from.y + along * dy));
}

/**
 * What a touch long press at `press` hit on the drawn path: the nearest of its points within
 * `FORECAST_LONG_PRESS_REACH`, else its line within that reach in the bucket under the finger;
 * `null` off the path, on another pane or without a drawn path.
 */
export function forecastLongPressTarget(
  chart: Pick<
    ForecastPathChart,
    "getOverlays" | "getDataList" | "convertToPixel" | "convertFromPixel"
  >,
  state: Pick<ForecastPathState, "forecast" | "written">,
  press: TransientDrawingPress
): ForecastMenuTarget | null {
  const props = state.forecast;
  if (
    props === null ||
    press.paneId !== CANDLE_PANE_ID ||
    forecastPathOverlayState(chart) !== "drawn"
  ) {
    return null;
  }
  const at = { x: press.x, y: press.y };
  const pixels = state.written.map((point) => pixelAtPoint(chart, point));
  let nearest: number | null = null;
  let nearestDistance = Infinity;
  for (const [index, pixel] of pixels.entries()) {
    const distance =
      pixel === null ? Infinity : Math.hypot(at.x - pixel.x, at.y - pixel.y);
    if (distance <= FORECAST_LONG_PRESS_REACH && distance < nearestDistance) {
      nearest = index;
      nearestDistance = distance;
    }
  }
  if (nearest !== null) {
    return { kind: "point", index: nearest };
  }
  const start = pixelAtPoint(chart, {
    timestamp: forecastDisplayTimestamp(props.origin.time, chart.getDataList()),
    value: props.origin.price,
  });
  let from: Coordinate | null = null;
  let onLine = false;
  for (const pixel of [start, ...pixels]) {
    if (pixel === null) {
      continue;
    }
    if (
      from !== null &&
      segmentDistance(at, from, pixel) <= FORECAST_LONG_PRESS_REACH
    ) {
      onLine = true;
    }
    from = pixel;
  }
  const bucketOpen = onLine
    ? pointAtPixel(chart, at.x, at.y)?.timestamp
    : undefined;
  return bucketOpen === undefined ? null : { kind: "line", bucketOpen };
}

/** Reports `count` points that were not placed, with the rule they broke; none: nothing. */
function reportUnplacedPoints(
  state: Pick<ForecastPathState, "onNotice">,
  count: number,
  rule: ForecastPointRule
): void {
  const notice = forecastUnplacedNotice(count, rule);
  if (notice !== null) {
    state.onNotice?.(notice);
  }
}

/** Writes `anchors` to the path overlay in their slots, also when the points look the same. */
function placeForecastPathAnchors(
  state: ForecastPathState,
  chart: Pick<ForecastPathChart, "overrideOverlay" | "getDataList">,
  anchors: readonly ForecastAnchor[]
): void {
  state.written = [];
  writeForecastPathPoints(
    state,
    chart,
    forecastAnchorDisplayPoints(anchors, chart.getDataList())
  );
}

/**
 * The path's own events (`forecastPathCallbacks`), reading `state` when they fire:
 * - Finished (the double-click): the tool disarms (Keep drawing never arms it again); the
 *   points become anchors (`normalizeForecastAnchors`) shown in their slots and emitted with
 *   `onChange`. Without an anchor after T0 nothing was drawn: the overlay goes.
 * - A dragged anchor: the anchors again, the others keeping their times; a change is emitted.
 *   A drag that would leave no anchor puts the path back (Remove clears it).
 * - A drag on the line drags a new point out of it: the overlay shows it among the anchors in
 *   time order (klinecharts' move of the whole path is overwritten), and the drop adds it
 *   (`forecastAnchorsWithDroppedPoint`); a change is emitted. A press without a drag adds
 *   nothing (a click selects the path).
 * - A point of a finished path, a dragged anchor or a dropped point that is not placed (at or
 *   before T0, off the chart's scales) is reported through `onNotice` (`unplacedForecastPoints`).
 * - Right-click while drawing cancels the tool; on the drawn path it keeps what it hit for the
 *   menu (`forecastMenuTargetOf`). Double-click on the path opens its Settings.
 */
export function forecastPathEvents(
  state: ForecastPathState,
  chart: Pick<
    ForecastPathChart,
    "overrideOverlay" | "removeOverlay" | "getDataList" | "convertFromPixel"
  >
): ForecastPathEvents {
  return {
    onDrawEnd: ({ overlay }) => {
      const props = state.forecast;
      state.session?.disarm();
      const next =
        props === null
          ? []
          : normalizeForecastAnchors(
              overlay.points,
              props.spec.anchors,
              props.origin,
              state.periodMs
            );
      if (props !== null) {
        reportUnplacedPoints(
          state,
          unplacedForecastPoints(
            overlay.points,
            props.spec.anchors,
            props.origin,
            state.periodMs
          ),
          FORECAST_POINT_AFTER_START
        );
      }
      if (props === null || next.length === 0) {
        chart.removeOverlay({ id: overlay.id });
        state.written = [];
        return;
      }
      placeForecastPathAnchors(state, chart, next);
      if (!sameForecastAnchors(next, props.spec.anchors)) {
        props.onChange({ ...props.spec, anchors: next });
      }
    },
    onPressedMoveStart: ({ figure }) => {
      state.pressing = true;
      state.linePress =
        figure?.key === FORECAST_LINE_KEY ? { point: null } : null;
    },
    onPressedMoving: ({ x, y }) => {
      const press = state.linePress;
      const props = state.forecast;
      if (
        press === null ||
        props === null ||
        x === undefined ||
        y === undefined
      ) {
        return;
      }
      const point = pointAtPixel(chart, x, y);
      if (point === null) {
        return;
      }
      press.point = point;
      chart.overrideOverlay({
        id: FORECAST_PATH_ID,
        points: overlayPoints(
          forecastPointsWithDragged(
            state.written,
            props.spec.anchors,
            point,
            state.periodMs
          )
        ),
      });
    },
    onPressedMoveEnd: ({ overlay }) => {
      state.pressing = false;
      const press = state.linePress;
      state.linePress = null;
      const props = state.forecast;
      if (props === null) {
        return;
      }
      const previous = props.spec.anchors;
      if (press !== null) {
        if (press.point === null) {
          return;
        }
        reportUnplacedPoints(
          state,
          unplacedForecastPoints(
            [press.point],
            previous,
            props.origin,
            state.periodMs
          ),
          FORECAST_POINT_AFTER_START
        );
        const added = forecastAnchorsWithDroppedPoint(
          previous,
          press.point,
          props.origin,
          state.periodMs
        );
        placeForecastPathAnchors(state, chart, added);
        if (!sameForecastAnchors(added, previous)) {
          props.onChange({ ...props.spec, anchors: added });
        }
        return;
      }
      const points = forecastPointsWithAnchorTimes(
        overlay.points,
        state.written,
        previous
      );
      reportUnplacedPoints(
        state,
        unplacedForecastPoints(points, previous, props.origin, state.periodMs),
        FORECAST_POINT_AFTER_START
      );
      const next = normalizeForecastAnchors(
        points,
        previous,
        props.origin,
        state.periodMs
      );
      const kept = next.length === 0 ? previous : next;
      placeForecastPathAnchors(state, chart, kept);
      if (!sameForecastAnchors(kept, previous)) {
        props.onChange({ ...props.spec, anchors: kept });
      }
    },
    onCancel: () => state.session?.disarm(),
    onMenuTarget: (event) => {
      state.menuTarget = forecastMenuTargetOf(chart, event);
    },
    onOpenSettings: () => state.session?.requestSettings(),
    onRemoved: () => {
      state.pressing = false;
      state.linePress = null;
      state.menuTarget = null;
      state.written = [];
    },
  };
}

/** The overlay callbacks of the forecast path: the session's and the path's own. */
export function forecastToolCallbacks(
  state: ForecastPathState,
  chart: Pick<
    ForecastPathChart,
    "overrideOverlay" | "removeOverlay" | "getDataList" | "convertFromPixel"
  >
): DrawingControllerCallbacks {
  return forecastPathCallbacks(
    state.session?.transientCallbacks(FORECAST_PATH_ID) ?? {},
    forecastPathEvents(state, chart)
  );
}

/**
 * The `createOverlay` options of a continuation (Continue drawing): a line from the path's
 * last anchor (`from`, in `feed.origin`) through the clicks, in progress until the
 * double-click. It is not a transient drawing: it is never selected and has no menu.
 */
export function forecastContinueOverlay(
  feed: ForecastPathFeed,
  callbacks: DrawingControllerCallbacks
): DrawingControllerOverlay {
  return {
    ...forecastPathOverlay(feed, callbacks),
    id: FORECAST_CONTINUE_ID,
  };
}

/**
 * The events of a continuation's overlay, reading `state` when they fire:
 * - Finished (the double-click): the tool disarms and the overlay goes; its clicks after the
 *   path's last anchor are added to the path (`continuedForecastAnchors`), which is shown with
 *   them at once, and a change is emitted. Clicks at or before the last anchor, or off the
 *   chart's scales, are not placed and are reported through `onNotice`.
 * - Right-click while drawing cancels the tool. Esc and arming another tool remove the
 *   overlay in progress. Either way only the continuation's points go; the path stays as it
 *   was.
 */
export function forecastContinueCallbacks(
  state: ForecastPathState,
  chart: Pick<
    ForecastPathChart,
    "overrideOverlay" | "removeOverlay" | "getDataList"
  >
): DrawingControllerCallbacks {
  return {
    onDrawEnd: ({ overlay }) => {
      const props = state.forecast;
      state.session?.disarm();
      chart.removeOverlay({ id: overlay.id });
      if (props === null) {
        return;
      }
      const previous = props.spec.anchors;
      reportUnplacedPoints(
        state,
        unplacedForecastPoints(
          overlay.points,
          [],
          props.origin,
          state.periodMs,
          previous[previous.length - 1]?.time ?? props.origin.time
        ),
        FORECAST_POINT_AFTER_LAST
      );
      const next = continuedForecastAnchors(
        overlay.points,
        previous,
        props.origin,
        state.periodMs
      );
      if (!sameForecastAnchors(next, previous)) {
        placeForecastPathAnchors(state, chart, next);
        props.onChange({ ...props.spec, anchors: next });
      }
    },
    onRightClick: (event) => {
      if (isOverlayInProgress(event.overlay)) {
        event.preventDefault?.();
        state.session?.disarm();
      }
    },
  };
}

/**
 * What the path's transient drawing calls (`forecastTransientRegistration`), reading `state`
 * when it runs: the latest `onChange` and `onClear`; Continue drawing arms the forecast tool;
 * a touch long press on the path (`forecastLongPressTarget`) keeps what it hit as a
 * right-click does; the menu's rows read the latest right-click or long press on the path,
 * with the path's origin and the chart's period.
 */
export function forecastPathActions(
  state: ForecastPathState,
  chart: Pick<
    ForecastPathChart,
    "getOverlays" | "getDataList" | "convertToPixel" | "convertFromPixel"
  >
): ForecastPathActions {
  return {
    onChange: (next) => state.forecast?.onChange(next),
    onClear: () => state.forecast?.onClear(),
    onContinue: () => state.session?.armTool({ kind: "forecast" }),
    takeLongPress: (press) => {
      const target = forecastLongPressTarget(chart, state, press);
      if (target === null) {
        return false;
      }
      state.menuTarget = target;
      return true;
    },
    menuContext: () => {
      const props = state.forecast;
      const target = state.menuTarget;
      return props === null || target === null
        ? null
        : { target, origin: props.origin, periodMs: state.periodMs };
    },
  };
}
