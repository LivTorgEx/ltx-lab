import type { PriceSpan } from "../display/priceScaleRange";
import { hasHorizontalLine, hasVerticalLine } from "../drawings/geometry/lines";
import type {
  ChartDrawingPoint,
  DrawingTool,
  LevelLineTool,
} from "../drawings/types";
import { CANDLE_PANE_ID } from "../indicators/indicatorOperations";
import { agentTimeMs } from "./chartCommandResult";
import type { ChartControlId, ChartLocateTarget } from "./chartCommandTypes";

/** A box on the screen: CSS px from the viewport's top left. */
export type AgentScreenBox = {
  left: number;
  top: number;
  width: number;
  height: number;
};

/** A pixel of a pane's drawing area: CSS px from its top left. */
export type AgentPanePixel = { x: number; y: number };

/** A drawing as the chart draws it now: its tool, the pane it is on and its points. */
export type AgentShownDrawing = {
  tool: DrawingTool;
  paneId: string;
  points: readonly ChartDrawingPoint[];
};

/** What `locate` reads of the chart when it runs. */
export type AgentLocateContext = {
  /** The screen box of a pane's drawing area (beside its price axis); `null` without the pane. */
  paneBox: (paneId: string) => AgentScreenBox | null;
  /** The pixels of `points` in the pane's drawing area, in order; `null` when it places none. */
  pixels: (
    points: readonly ChartDrawingPoint[],
    paneId: string
  ) => readonly AgentPanePixel[] | null;
  /**
   * The drawing `id` as the chart draws it now; `null` when it does not (no such drawing, hidden,
   * not on this interval or chart).
   */
  shownDrawing: (id: string) => AgentShownDrawing | null;
  /** The screen box of the control's mounted element; `null` when none is mounted. */
  controlBox: (id: ChartControlId) => AgentScreenBox | null;
};

/** Whether a box has room on the screen (an element that is not laid out has none). */
function laidOut(box: AgentScreenBox): boolean {
  return box.width > 0 && box.height > 0;
}

/** A line through one point: its tool, or `null` for the other tools. */
function levelLineTool(tool: DrawingTool | null): LevelLineTool | null {
  switch (tool) {
    case "horizontalLine":
    case "horizontalRay":
    case "verticalLine":
    case "crossLine":
      return tool;
    default:
      return null;
  }
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Which lines of a line through one point cross a pane. */
type LevelLineReach = {
  /** Its horizontal line: a horizontal ray's only while its point is not right of the pane. */
  horizontal: boolean;
  /** Its vertical line crosses the pane. */
  vertical: boolean;
};

/** Which lines of a line through one point cross the pane (`levelLinePrimitives` draws them). */
function levelLineReach(
  tool: LevelLineTool,
  at: AgentPanePixel,
  pane: Pick<AgentScreenBox, "width" | "height">
): LevelLineReach {
  const inWidth = at.x >= 0 && at.x <= pane.width;
  const inHeight = at.y >= 0 && at.y <= pane.height;
  return {
    horizontal:
      hasHorizontalLine(tool) &&
      inHeight &&
      (tool !== "horizontalRay" || at.x <= pane.width),
    vertical: hasVerticalLine(tool) && inWidth,
  };
}

/**
 * The pixel `locate` shows a line through one point at: its point, moved along a line it draws
 * into the pane (to the left edge for a horizontal ray whose point is left of the view);
 * `null` while none of its lines crosses the pane.
 */
function levelLinePixel(
  tool: LevelLineTool,
  at: AgentPanePixel,
  pane: AgentScreenBox
): AgentPanePixel | null {
  const reach = levelLineReach(tool, at, pane);
  if (reach.vertical) {
    return { x: at.x, y: clamp(at.y, 0, pane.height) };
  }
  return reach.horizontal ? { x: clamp(at.x, 0, pane.width), y: at.y } : null;
}

/**
 * The screen box around `pixels`, cut to the pane's drawing area: `null` when no part of it is
 * inside. One pixel gives a box without size at that pixel.
 */
function boxInPane(
  pixels: readonly AgentPanePixel[],
  pane: AgentScreenBox
): AgentScreenBox | null {
  if (
    pixels.length === 0 ||
    pixels.some(({ x, y }) => !Number.isFinite(x) || !Number.isFinite(y))
  ) {
    return null;
  }
  const xs = pixels.map(({ x }) => x);
  const ys = pixels.map(({ y }) => y);
  const left = Math.max(0, Math.min(...xs));
  const right = Math.min(pane.width, Math.max(...xs));
  const top = Math.max(0, Math.min(...ys));
  const bottom = Math.min(pane.height, Math.max(...ys));
  if (left > right || top > bottom) {
    return null;
  }
  return {
    left: pane.left + left,
    top: pane.top + top,
    width: right - left,
    height: bottom - top,
  };
}

/** The laid-out pane `paneId` and the pixels of all of `points` on it; `null` without them. */
function placedPoints(
  context: AgentLocateContext,
  points: readonly ChartDrawingPoint[],
  paneId: string
): { pane: AgentScreenBox; pixels: readonly AgentPanePixel[] } | null {
  const pane = context.paneBox(paneId);
  if (pane === null || !laidOut(pane)) {
    return null;
  }
  const pixels = context.pixels(points, paneId);
  return pixels === null || pixels.length !== points.length
    ? null
    : { pane, pixels };
}

/**
 * The screen box of `points` on the pane `paneId`; `null` while none of it is in view. A line
 * through one point (`tool`) is where its line crosses the pane (`levelLinePixel`).
 */
function pointsBox(
  context: AgentLocateContext,
  points: readonly ChartDrawingPoint[],
  paneId: string,
  tool: DrawingTool | null
): AgentScreenBox | null {
  const placed = placedPoints(context, points, paneId);
  if (placed === null) {
    return null;
  }
  const { pane, pixels } = placed;
  const level = levelLineTool(tool);
  const [at] = pixels;
  if (level === null || at === undefined) {
    return boxInPane(pixels, pane);
  }
  const pixel = levelLinePixel(level, at, pane);
  return pixel === null ? null : boxInPane([pixel], pane);
}

/**
 * Where `target` is on the screen now: a point of the price pane (its pixel), a drawing (the
 * box of its points; a line through one point where its line crosses the pane), each cut to its
 * pane's drawing area, or a control (its element's box). `null` while it is not shown there.
 */
export function agentLocate(
  context: AgentLocateContext,
  target: ChartLocateTarget
): AgentScreenBox | null {
  switch (target.kind) {
    case "point": {
      const timestamp = agentTimeMs(target.time);
      return timestamp === null || !Number.isFinite(target.price)
        ? null
        : pointsBox(
            context,
            [{ timestamp, value: target.price }],
            CANDLE_PANE_ID,
            null
          );
    }
    case "drawing": {
      const shown = context.shownDrawing(target.id);
      return shown === null
        ? null
        : pointsBox(context, shown.points, shown.paneId, shown.tool);
    }
    case "control": {
      const box = context.controlBox(target.id);
      return box !== null && laidOut(box) ? box : null;
    }
  }
}

/** A time span of the chart (ms): `from` is not after `to`. */
export type AgentTimeSpan = { from: number; to: number };

/**
 * What Bring into view moves so a target shows: `span`, the time span the view fits to
 * (`null`: the view shows the target's times now), and `prices`, the prices the price axis
 * shows besides the bars in view (`null`: none; the view keeps its time and shows them now, the
 * target spans every price, or it is on another pane).
 */
export type AgentTargetPlace = {
  span: AgentTimeSpan | null;
  prices: PriceSpan | null;
};

/**
 * Whether the view shows a line through one point in time: a horizontal line at every time, a
 * horizontal ray while its point is not right of the view, a vertical line while its point's
 * time is in view, a crossline while either of its lines crosses the pane.
 */
function levelLineTimesShown(
  tool: LevelLineTool,
  at: AgentPanePixel,
  pane: AgentScreenBox
): boolean {
  const reach = levelLineReach(tool, at, pane);
  switch (tool) {
    case "horizontalLine":
      return true;
    case "horizontalRay":
      return at.x <= pane.width;
    case "verticalLine":
      return reach.vertical;
    case "crossLine":
      return reach.vertical || reach.horizontal;
  }
}

/** The place of `points` drawn on `paneId` with `tool` (`null`: a point); `null` without points. */
function pointsPlace(
  context: AgentLocateContext,
  points: readonly ChartDrawingPoint[],
  paneId: string,
  tool: DrawingTool | null
): AgentTargetPlace | null {
  const times = points.map(({ timestamp }) => timestamp);
  const values = points.map(({ value }) => value);
  if (
    points.length === 0 ||
    [...times, ...values].some((value) => !Number.isFinite(value))
  ) {
    return null;
  }
  const span = { from: Math.min(...times), to: Math.max(...times) };
  const prices = { from: Math.min(...values), to: Math.max(...values) };
  const placed = placedPoints(context, points, paneId);
  const level = levelLineTool(tool);
  const [at] = placed?.pixels ?? [];
  // What shows now, and whether the target's prices need to be in view for it to show.
  let timesShown: boolean;
  let pricesShown: boolean;
  let pricesNeeded: boolean;
  if (placed === null) {
    timesShown = false;
    pricesShown = false;
    pricesNeeded = true;
  } else if (level === null || at === undefined) {
    const { pane, pixels } = placed;
    timesShown = pixels.every(({ x }) => x >= 0 && x <= pane.width);
    pricesShown = pixels.every(({ y }) => y >= 0 && y <= pane.height);
    pricesNeeded = true;
  } else {
    timesShown = levelLineTimesShown(level, at, placed.pane);
    pricesShown = at.y >= 0 && at.y <= placed.pane.height;
    // A vertical line shows at every price; a crossline too once its time is in view.
    pricesNeeded = !hasVerticalLine(level);
  }
  return {
    span: timesShown ? null : span,
    prices:
      !pricesNeeded || paneId !== CANDLE_PANE_ID || (timesShown && pricesShown)
        ? null
        : prices,
  };
}

/**
 * What Bring into view moves to show `target` (`AgentTargetPlace`): a point, or a drawing as the
 * chart draws it now, whose time span is its first to its last point. A line through one point
 * keeps the view's time while its line crosses the view in time (a horizontal line always, a
 * horizontal ray while its point is not right of the view). `null` for a control, a point
 * `locate` cannot place (not a time or a price) and a drawing the chart does not draw now.
 */
export function agentTargetPlace(
  context: AgentLocateContext,
  target: ChartLocateTarget
): AgentTargetPlace | null {
  switch (target.kind) {
    case "point": {
      const time = agentTimeMs(target.time);
      return time === null
        ? null
        : pointsPlace(
            context,
            [{ timestamp: time, value: target.price }],
            CANDLE_PANE_ID,
            null
          );
    }
    case "drawing": {
      const shown = context.shownDrawing(target.id);
      return shown === null
        ? null
        : pointsPlace(context, shown.points, shown.paneId, shown.tool);
    }
    case "control":
      return null;
  }
}
