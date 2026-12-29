import {
  FORECAST_SWING_SIZES,
  FORECAST_VOLATILITY_SCALES,
  forecastSwingSizeChoice,
  forecastVolatilityChoice,
} from "@ltx-lab/backtest";
import type { Point } from "klinecharts";
import { CircleMinus, CirclePlus, PencilLine } from "lucide-react";

import type { DrawingFieldOption } from "../drawings/settings/fieldTypes";
import { FORECAST_LABEL } from "../drawings/toolbarGroups";
import type {
  TransientDrawingAction,
  TransientDrawingPress,
  TransientDrawingRegistration,
} from "../drawings/transientDrawings";
import type { JsonObject, JsonValue } from "../types/client/json";
import type { KLineChartNotice } from "../types/client/notice";
import type {
  ChartForecastSpec,
  ForecastAnchor,
  ForecastOrigin,
  ForecastSwingSize,
  ForecastVolatilityScale,
} from "./types";

/** The forecast's bar: the synthetic bars are 1m. */
export const ONE_MINUTE_MS = 60_000;
/** Lowest anchor price, as a share of P0. */
const PRICE_FLOOR_SHARE = 0.01;

/** A point of the path overlay: what klinecharts reports of a click or a dragged anchor. */
export type ForecastPathPoint = Partial<Pick<Point, "timestamp" | "value">>;

/**
 * The anchor time of a click on the display bucket opening at `bucketOpen`: "this bucket
 * closes at this price", so the last 1m bar of the bucket (`bucketOpen` itself on 1m).
 */
export function forecastAnchorTime(
  bucketOpen: number,
  periodMs: number
): number {
  return bucketOpen + periodMs - ONE_MINUTE_MS;
}

/**
 * Where a point of the path anchors, before any rule of the path: a point at the time of a
 * `previous` anchor keeps that time (another anchor was dragged, the period changed); any other
 * point is a click on a bucket (`forecastAnchorTime`). The time is rounded to the 1m grid of
 * T0, and the price is the point's own. `null` for a point without a finite time and price
 * (off the chart's scales).
 */
function forecastPointAnchor(
  { timestamp, value }: ForecastPathPoint,
  previousTimes: ReadonlySet<number>,
  origin: ForecastOrigin,
  periodMs: number
): ForecastAnchor | null {
  if (
    timestamp === undefined ||
    value === undefined ||
    !Number.isFinite(timestamp) ||
    !Number.isFinite(value)
  ) {
    return null;
  }
  const time = previousTimes.has(timestamp)
    ? timestamp
    : forecastAnchorTime(timestamp, periodMs);
  const bar = Math.round((time - origin.time) / ONE_MINUTE_MS);
  return { time: origin.time + bar * ONE_MINUTE_MS, price: value };
}

/**
 * The anchors of the path's points, in order (`forecastPointAnchor`). A path has any number of
 * points, at any time after T0: points at or before T0 and points off the chart's scales are
 * not placed (`unplacedForecastPoints` counts them for a notice); anchors are sorted by bar and
 * the last point of a bar wins; prices are floored at 1 % of P0.
 */
export function normalizeForecastAnchors(
  points: readonly ForecastPathPoint[],
  previous: readonly ForecastAnchor[],
  origin: ForecastOrigin,
  periodMs: number
): ForecastAnchor[] {
  const previousTimes = new Set(previous.map(({ time }) => time));
  const floor = origin.price * PRICE_FLOOR_SHARE;
  const byTime = new Map<number, ForecastAnchor>();
  points.forEach((point) => {
    const anchor = forecastPointAnchor(point, previousTimes, origin, periodMs);
    if (anchor === null || anchor.time <= origin.time) {
      return;
    }
    // A later point of the same bar replaces the earlier one.
    byTime.set(anchor.time, {
      time: anchor.time,
      price: Math.max(anchor.price, floor),
    });
  });
  return [...byTime.values()].sort((a, b) => a.time - b.time);
}

/**
 * How many of `points` give no anchor: a point off the chart's scales, or one at or before
 * `after` (T0 for a path, the path's last point for a continuation), read as
 * `normalizeForecastAnchors` reads them. Equal points count once: a double-click gives its
 * point twice. A point that shares its 1m bar with another one is placed (the later one wins
 * the bar).
 */
export function unplacedForecastPoints(
  points: readonly ForecastPathPoint[],
  previous: readonly ForecastAnchor[],
  origin: ForecastOrigin,
  periodMs: number,
  after: number = origin.time
): number {
  const previousTimes = new Set(previous.map(({ time }) => time));
  const unplaced = new Set<string>();
  points.forEach((point) => {
    const anchor = forecastPointAnchor(point, previousTimes, origin, periodMs);
    if (anchor === null || anchor.time <= after) {
      unplaced.add(`${point.timestamp}:${point.value}`);
    }
  });
  return unplaced.size;
}

/** Why a point of a drawn path, or a dragged point, was not placed. */
export const FORECAST_POINT_AFTER_START =
  "each point must be after the forecast start";
/** Why a point of a continuation (Continue drawing) was not placed. */
export const FORECAST_POINT_AFTER_LAST =
  "each new point must be after the path's last point";
/** The rule a point that was not placed broke. */
export type ForecastPointRule =
  | typeof FORECAST_POINT_AFTER_START
  | typeof FORECAST_POINT_AFTER_LAST;

/**
 * The notice the app shows (`onNotice`) for `count` points that were not placed, with the
 * rule they broke; `null` when every point was placed.
 */
export function forecastUnplacedNotice(
  count: number,
  rule: ForecastPointRule
): KLineChartNotice | null {
  if (count <= 0) {
    return null;
  }
  const points =
    count === 1 ? "1 forecast point was" : `${count} forecast points were`;
  return { kind: "limit", message: `${points} not placed: ${rule}` };
}

/** Whether two paths have the same anchors. */
export function sameForecastAnchors(
  a: readonly ForecastAnchor[],
  b: readonly ForecastAnchor[]
): boolean {
  return (
    a.length === b.length &&
    a.every((anchor, index) => {
      const other = b[index];
      return (
        other !== undefined &&
        other.time === anchor.time &&
        other.price === anchor.price
      );
    })
  );
}

/**
 * The points of the path overlay after a drag: a point still where it was written
 * (`written[i]`) is the anchor `anchors[i]` again, so it keeps its time even when the overlay
 * shows it at the open of the real bar that holds it; a moved point stays as klinecharts
 * reports it (a bucket open).
 */
export function forecastPointsWithAnchorTimes(
  points: readonly ForecastPathPoint[],
  written: readonly ForecastPathPoint[],
  anchors: readonly ForecastAnchor[]
): ForecastPathPoint[] {
  return points.map((point, index) => {
    const before = written[index];
    const anchor = anchors[index];
    return before !== undefined &&
      anchor !== undefined &&
      point.timestamp === before.timestamp &&
      point.value === before.value
      ? { timestamp: anchor.time, value: anchor.price }
      : point;
  });
}

// ---------------------------------------------------------------------------------------------
// Editing a drawn path: Continue drawing, Add point, Remove point, a point dragged out of the line
// ---------------------------------------------------------------------------------------------

/**
 * The anchors after a continuation (Continue drawing): its clicks (`points`, bucket opens as
 * klinecharts reports them) become anchors as in a first drawing (`normalizeForecastAnchors`);
 * those after the path's last anchor follow it and the others are not placed, so the points
 * stay in time order (`unplacedForecastPoints` from the last anchor counts them for a notice).
 */
export function continuedForecastAnchors(
  points: readonly ForecastPathPoint[],
  anchors: readonly ForecastAnchor[],
  origin: ForecastOrigin,
  periodMs: number
): ForecastAnchor[] {
  const last = anchors[anchors.length - 1];
  const added = normalizeForecastAnchors(points, [], origin, periodMs).filter(
    ({ time }) => last === undefined || time > last.time
  );
  return [...anchors, ...added];
}

/**
 * The drawn line's price at `time`: the line from (T0, P0) through the anchors, which the
 * synthetic bars drift on (straight between two points). `null` before T0, after the last
 * anchor and without anchors.
 */
export function forecastLinePrice(
  anchors: readonly ForecastAnchor[],
  origin: ForecastOrigin,
  time: number
): number | null {
  if (time < origin.time) {
    return null;
  }
  let before: ForecastAnchor = origin;
  for (const anchor of anchors) {
    if (time <= anchor.time) {
      const span = anchor.time - before.time;
      return span <= 0
        ? anchor.price
        : before.price +
            ((anchor.price - before.price) * (time - before.time)) / span;
    }
    before = anchor;
  }
  return null;
}

/**
 * Add point (the menu of the line): the anchors with a point on the line in the display bucket
 * that opens at `bucketOpen`, at its last 1m bar (`forecastAnchorTime`) and at the line's price
 * there, so the line keeps its shape. `null` when the bucket already holds the path's start
 * (T0) or a point, or the bucket is not on the line.
 */
export function forecastAnchorsWithPointAt(
  anchors: readonly ForecastAnchor[],
  origin: ForecastOrigin,
  bucketOpen: number,
  periodMs: number
): ForecastAnchor[] | null {
  const held = [origin, ...anchors].some(
    ({ time }) => time >= bucketOpen && time < bucketOpen + periodMs
  );
  const bar = Math.round(
    (forecastAnchorTime(bucketOpen, periodMs) - origin.time) / ONE_MINUTE_MS
  );
  const time = origin.time + bar * ONE_MINUTE_MS;
  const price = forecastLinePrice(anchors, origin, time);
  if (held || bar < 1 || price === null) {
    return null;
  }
  return [...anchors, { time, price }].sort((a, b) => a.time - b.time);
}

/**
 * Remove point (the menu of a point): the anchors without anchor `index`. `null` on a path of
 * one point (Remove clears the whole path) and for an index the path does not have.
 */
export function forecastAnchorsWithoutPoint(
  anchors: readonly ForecastAnchor[],
  index: number
): ForecastAnchor[] | null {
  if (anchors.length <= 1 || index < 0 || index >= anchors.length) {
    return null;
  }
  return anchors.filter((_anchor, at) => at !== index);
}

/**
 * The anchors after a point was dragged out of the line (a press on the line, then a drag):
 * the dropped `point` (a bucket open as klinecharts reports it) is read as a click
 * (`normalizeForecastAnchors`) and takes its place in time order; the other anchors keep their
 * times, and the dropped point wins its 1m bar. Unchanged for a drop before T0 + 1m (not
 * placed, `unplacedForecastPoints`).
 */
export function forecastAnchorsWithDroppedPoint(
  anchors: readonly ForecastAnchor[],
  point: ForecastPathPoint,
  origin: ForecastOrigin,
  periodMs: number
): ForecastAnchor[] {
  return normalizeForecastAnchors(
    [
      ...anchors.map(({ time, price }) => ({ timestamp: time, value: price })),
      point,
    ],
    anchors,
    origin,
    periodMs
  );
}

/**
 * The path overlay's points while a point is dragged out of the line: the anchors' points
 * (`written`, in the anchors' order) with the dragged `point` among them in time order.
 */
export function forecastPointsWithDragged(
  written: readonly ForecastPathPoint[],
  anchors: readonly ForecastAnchor[],
  point: ForecastPathPoint,
  periodMs: number
): ForecastPathPoint[] {
  const { timestamp } = point;
  const time =
    timestamp === undefined ? null : forecastAnchorTime(timestamp, periodMs);
  const index =
    time === null
      ? written.length
      : anchors.filter((anchor) => anchor.time < time).length;
  return [...written.slice(0, index), point, ...written.slice(index)];
}

// ---------------------------------------------------------------------------------------------
// Volatility and swings (the path's floating toolbar and its Settings Inputs tab)
// ---------------------------------------------------------------------------------------------

/** Key of the volatility in the path's fields. */
export const FORECAST_VOLATILITY_KEY = "volatility";
/** Key of the swings in the path's fields. */
export const FORECAST_SWINGS_KEY = "swings";
/** Key of the swing size in the path's fields. */
export const FORECAST_SWING_SIZE_KEY = "swingSize";

/** The label of a volatility: "0×" to "16×". */
export function forecastVolatilityLabel(
  scale: ForecastVolatilityScale
): string {
  return `${scale}×`;
}

/** The Volatility buttons: 0× / 2× / 4× / 8× / 16×. */
export const FORECAST_VOLATILITY_OPTIONS: readonly DrawingFieldOption[] =
  FORECAST_VOLATILITY_SCALES.map((scale) => ({
    value: String(scale),
    label: forecastVolatilityLabel(scale),
  }));

/** The label of a swing size: "5%" to "75%". */
export function forecastSwingSizeLabel(size: ForecastSwingSize): string {
  return `${size}%`;
}

/** The Swing size buttons: 5% / 10% / 25% / 50% / 75%. */
export const FORECAST_SWING_SIZE_OPTIONS: readonly DrawingFieldOption[] =
  FORECAST_SWING_SIZES.map((size) => ({
    value: String(size),
    label: forecastSwingSizeLabel(size),
  }));

/**
 * The number of a button's value (its digits); `null` for a value that is not a whole number.
 */
function optionNumber(value: JsonValue): number | null {
  return typeof value === "string" && /^\d+$/.test(value)
    ? Number(value)
    : null;
}

/**
 * The scale of a Volatility button's value, or `null` for a value that is not a whole number.
 * An earlier button (1×) gives the nearest scale (`forecastVolatilityChoice`).
 */
export function forecastVolatilityScale(
  value: JsonValue
): ForecastVolatilityScale | null {
  const number = optionNumber(value);
  return number === null ? null : forecastVolatilityChoice(number);
}

/**
 * The size of a Swing size button's value, or `null` for a value that is not a whole number.
 * An earlier button (1×, 2×, 3×) gives the default size (`forecastSwingSizeChoice`).
 */
export function forecastSwingSize(value: JsonValue): ForecastSwingSize | null {
  const number = optionNumber(value);
  return number === null ? null : forecastSwingSizeChoice(number);
}

/**
 * The path's field values: the swings (a number), and the Volatility and Swing size buttons'
 * values. A spec with an earlier volatility or swing size shows the choice it maps to.
 */
export function forecastFieldValues(spec: ChartForecastSpec): JsonObject {
  return {
    [FORECAST_VOLATILITY_KEY]: String(
      forecastVolatilityChoice(spec.volatilityScale)
    ),
    [FORECAST_SWINGS_KEY]: spec.swings,
    [FORECAST_SWING_SIZE_KEY]: String(forecastSwingSizeChoice(spec.swingSize)),
  };
}

/**
 * The spec with a field edit of the path: a volatility, the swings or a swing size. `null`
 * when the value is not valid for the field or changes nothing, so nothing is emitted; so is
 * any other key (an earlier Seed).
 */
export function forecastSpecWithField(
  spec: ChartForecastSpec,
  key: string,
  value: JsonValue
): ChartForecastSpec | null {
  switch (key) {
    case FORECAST_VOLATILITY_KEY: {
      const scale = forecastVolatilityScale(value);
      return scale !== null && scale !== spec.volatilityScale
        ? { ...spec, volatilityScale: scale }
        : null;
    }
    case FORECAST_SWINGS_KEY:
      // Swings are a whole number from 0, with no upper limit (the field rounds the typed
      // number and keeps it at 0 or more).
      return typeof value === "number" &&
        Number.isInteger(value) &&
        value >= 0 &&
        value !== spec.swings
        ? { ...spec, swings: value }
        : null;
    case FORECAST_SWING_SIZE_KEY: {
      const size = forecastSwingSize(value);
      return size !== null && size !== spec.swingSize
        ? { ...spec, swingSize: size }
        : null;
    }
    default:
      return null;
  }
}

/**
 * A field edit of the forecast (the path's floating toolbar and Settings, the forecast bar):
 * the spec with it goes to `onChange`; an edit that is not valid or changes nothing emits
 * nothing (`forecastSpecWithField`). Each edit builds on the spec of the edits before it, so
 * the Settings dialog's Ok, which sends one edit per changed field, ends with a spec that holds
 * all of them.
 */
export function forecastFieldChange(
  spec: ChartForecastSpec,
  onChange: (spec: ChartForecastSpec) => void
): (key: string, value: JsonValue) => void {
  let current = spec;
  return (key, value) => {
    const next = forecastSpecWithField(current, key, value);
    if (next !== null) {
      current = next;
      onChange(next);
    }
  };
}

/** Continue drawing (the path's menu and floating toolbar). */
export const CONTINUE_DRAWING_LABEL = "Continue drawing";
/** Add point (the menu of the path's line). */
export const ADD_POINT_LABEL = "Add point";
/** Remove point (the menu of a point). */
export const REMOVE_POINT_LABEL = "Remove point";
/** Why Remove point is disabled on a path of one point (Remove clears the whole path). */
export const FORECAST_ONE_POINT = "The forecast has only one point";
/** Why Add point is disabled where the line already has a point or its start. */
export const FORECAST_POINT_TAKEN = "A point is already here";

/** What the path's latest right-click hit: one of its points, or its line in a display bucket. */
export type ForecastMenuTarget =
  | { kind: "point"; index: number }
  | { kind: "line"; bucketOpen: number };

/** What the path's menu rows read when its menu opens. */
export type ForecastMenuContext = {
  target: ForecastMenuTarget;
  origin: ForecastOrigin;
  /** The chart's period (ms). */
  periodMs: number;
};

/** What the forecast path's transient drawing calls. */
export type ForecastPathActions = {
  onChange: (spec: ChartForecastSpec) => void;
  onClear: () => void;
  /** Continue drawing: arms the forecast tool, which continues the path from its last point. */
  onContinue: () => void;
  /**
   * A touch long press at `press`: `true` when it is on a point or the line of the drawn path,
   * which then keeps what it hit for its menu as a right-click does.
   */
  takeLongPress: (press: TransientDrawingPress) => boolean;
  /**
   * What the path's latest right-click or long press hit, read when its menu opens; `null`
   * without one.
   */
  menuContext: () => ForecastMenuContext | null;
};

/** Continue drawing: arms the forecast tool, on a path of any number of points. */
export function forecastContinueAction(
  actions: Pick<ForecastPathActions, "onContinue">
): TransientDrawingAction {
  return {
    id: "continue_drawing",
    label: CONTINUE_DRAWING_LABEL,
    icon: PencilLine,
    disabledReason: null,
    onSelect: actions.onContinue,
  };
}

/**
 * The path's own rows of its right-click menu: Continue drawing; then Remove point on a point
 * (disabled on a path of one point) or Add point on the line (disabled where the line has a
 * point). Each edit emits a new spec; a disabled row emits nothing.
 */
export function forecastMenuActions(
  spec: ChartForecastSpec,
  context: ForecastMenuContext | null,
  actions: Pick<ForecastPathActions, "onChange" | "onContinue">
): TransientDrawingAction[] {
  const rows = [forecastContinueAction(actions)];
  if (context === null) {
    return rows;
  }
  const { anchors } = spec;
  const { target } = context;
  const edit = (next: readonly ForecastAnchor[] | null) => () => {
    if (next !== null) {
      actions.onChange({ ...spec, anchors: next });
    }
  };
  switch (target.kind) {
    case "point": {
      if (target.index >= anchors.length) {
        return rows;
      }
      const next = forecastAnchorsWithoutPoint(anchors, target.index);
      rows.push({
        id: "remove_point",
        label: REMOVE_POINT_LABEL,
        icon: CircleMinus,
        disabledReason: next === null ? FORECAST_ONE_POINT : null,
        onSelect: edit(next),
      });
      return rows;
    }
    case "line": {
      const next = forecastAnchorsWithPointAt(
        anchors,
        context.origin,
        target.bucketOpen,
        context.periodMs
      );
      rows.push({
        id: "add_point",
        label: ADD_POINT_LABEL,
        icon: CirclePlus,
        disabledReason: next === null ? FORECAST_POINT_TAKEN : null,
        onSelect: edit(next),
      });
      return rows;
    }
  }
}

/**
 * The forecast path as a transient drawing: its floating toolbar and Settings show
 * Volatility, Swings and Swing size, whose edits become a new spec; Remove, Delete, Backspace
 * and wheel click clear it; its menu has Settings…, the path's own rows (`forecastMenuActions`)
 * and Remove, and opens on a right-click or a touch long press on a point or the line; its
 * floating toolbar has Continue drawing; no undo entry.
 */
export function forecastTransientRegistration(
  id: string,
  spec: ChartForecastSpec,
  actions: ForecastPathActions
): TransientDrawingRegistration {
  return {
    id,
    kind: "forecast",
    label: FORECAST_LABEL,
    fields: forecastFieldValues(spec),
    onFieldChange: forecastFieldChange(spec, actions.onChange),
    onRemove: () => actions.onClear(),
    menuItems: ["settings", "remove"],
    menuActions: () =>
      forecastMenuActions(spec, actions.menuContext(), actions),
    takesLongPress: (press) => actions.takeLongPress(press),
    toolbarActions: [forecastContinueAction(actions)],
    undoable: false,
  };
}
