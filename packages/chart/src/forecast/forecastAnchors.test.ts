import assert from "node:assert/strict";
import { test } from "node:test";
import type {
  ActionCallback,
  ActionType,
  Coordinate,
  KLineData,
  OverlayFilter,
  Point,
} from "klinecharts";

import { createChartClipboard } from "../drawings/drawingClipboard";
import {
  createDrawingController,
  type DrawingControllerChart,
  type DrawingControllerEvent,
  type DrawingControllerOverlay,
} from "../drawings/drawingController";
import { DEFAULT_DRAWINGS } from "../drawings/drawingSettings";
import { FORECAST_FIELD_TABLES } from "../drawings/settings/forecastFields";
import {
  applyTransientFields,
  fieldNumber,
  fieldNumberInput,
  fieldOption,
  parseSeed,
  withFieldValue,
} from "../drawings/settings/fieldTypes";
import {
  createTransientDrawingRegistry,
  transientMenuItems,
} from "../drawings/transientDrawings";
import type { Drawing, DrawingStorage } from "../drawings/types";
import type { KLineChartNotice } from "../types/client/notice";
import type { UndoEntry } from "../undo/undoStack";
import {
  continuedForecastAnchors,
  FORECAST_ONE_POINT,
  FORECAST_POINT_AFTER_LAST,
  FORECAST_POINT_AFTER_START,
  FORECAST_POINT_TAKEN,
  FORECAST_SWING_SIZE_KEY,
  FORECAST_SWINGS_KEY,
  FORECAST_VOLATILITY_KEY,
  forecastAnchorsWithDroppedPoint,
  forecastAnchorsWithoutPoint,
  forecastAnchorsWithPointAt,
  forecastAnchorTime,
  forecastFieldChange,
  forecastFieldValues,
  forecastLinePrice,
  forecastMenuActions,
  forecastPointsWithAnchorTimes,
  forecastPointsWithDragged,
  forecastSpecWithField,
  forecastTransientRegistration,
  forecastUnplacedNotice,
  normalizeForecastAnchors,
  unplacedForecastPoints,
  type ForecastMenuContext,
  type ForecastPathPoint,
} from "./forecastAnchors";
import { forecastAnchorDisplayPoints } from "./forecastDisplayBars";
import {
  applyForecastContinueRoom,
  applyForecastRightRoom,
  FORECAST_CONTINUE_ID,
  FORECAST_LINE_KEY,
  FORECAST_PATH_COLOR,
  FORECAST_PATH_ID,
  forecastContinueCallbacks,
  forecastContinueOverlay,
  forecastPathActions,
  forecastPathFigures,
  forecastPathOverlay,
  forecastPathOverlayState,
  forecastToolCallbacks,
  releaseForecastRightRoom,
  type ForecastPathChart,
  type ForecastPathState,
  type ForecastRightRoom,
} from "./forecastPathOverlay";
import type {
  ChartForecastProps,
  ChartForecastSpec,
  ForecastAnchor,
  ForecastOrigin,
} from "./types";
import { forecastToolArmed } from "./useForecastTool";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const WEEK = 7 * DAY;
/** T0: the open of the newest closed 1m bar, 2026-12-23 10:37 UTC (a Wednesday). */
const T0 = Date.UTC(2026, 11, 23, 10, 37);
const ORIGIN: ForecastOrigin = { time: T0, price: 100 };
const SPEC: ChartForecastSpec = {
  anchors: [],
  volatilityScale: 2,
  swings: 0,
  swingSize: 25,
};

function at(hours: number, minutes: number): number {
  return Date.UTC(2026, 11, 23, hours, minutes);
}

function minutesAfterT0(minutes: number): number {
  return T0 + minutes * MINUTE;
}

// ---------------------------------------------------------------------------------------------
// Anchors
// ---------------------------------------------------------------------------------------------

test("a click on a bucket anchors at its last 1m bar on 1m, 1h and 1W", () => {
  assert.equal(
    forecastAnchorTime(minutesAfterT0(5), MINUTE),
    minutesAfterT0(5)
  );
  assert.equal(forecastAnchorTime(at(11, 0), HOUR), at(11, 59));
  const nextWeek = Date.UTC(2026, 11, 28);
  assert.equal(
    forecastAnchorTime(nextWeek, WEEK),
    Date.UTC(2027, 0, 3, 23, 59)
  );

  assert.deepEqual(
    normalizeForecastAnchors(
      [{ timestamp: minutesAfterT0(5), value: 104 }],
      [],
      ORIGIN,
      MINUTE
    ),
    [{ time: minutesAfterT0(5), price: 104 }]
  );
  assert.deepEqual(
    normalizeForecastAnchors(
      [{ timestamp: at(11, 0), value: 104 }],
      [],
      ORIGIN,
      HOUR
    ),
    [{ time: at(11, 59), price: 104 }]
  );
  assert.deepEqual(
    normalizeForecastAnchors(
      [{ timestamp: nextWeek, value: 104 }],
      [],
      ORIGIN,
      WEEK
    ),
    [{ time: Date.UTC(2027, 0, 3, 23, 59), price: 104 }]
  );
});

test("an unchanged point keeps its time when another anchor is dragged", () => {
  // Drawn on 1m, shown on 1h; a newer real 11:00 bar now holds the first anchor.
  const previous: ForecastAnchor[] = [
    { time: at(10, 47), price: 101 },
    { time: at(12, 59), price: 104 },
  ];
  const bars = [at(8, 0), at(9, 0), at(10, 0), at(11, 0)].map((timestamp) => ({
    timestamp,
  }));
  const written = forecastAnchorDisplayPoints(previous, bars);
  // Klinecharts draws a time inside the data at the nearest bar: the overlay holds the
  // open of the bar that holds the anchor.
  assert.deepEqual(written, [
    { timestamp: at(10, 0), value: 101 },
    { timestamp: at(12, 59), value: 104 },
  ]);
  const dragged: ForecastPathPoint[] = [
    written[0] ?? {},
    { timestamp: at(13, 0), value: 105 },
  ];

  assert.deepEqual(
    normalizeForecastAnchors(
      forecastPointsWithAnchorTimes(dragged, written, previous),
      previous,
      ORIGIN,
      HOUR
    ),
    [
      { time: at(10, 47), price: 101 },
      { time: at(13, 59), price: 105 },
    ]
  );
  // Without the written slots the first point would become a click on the 10:00 bucket.
  assert.deepEqual(
    normalizeForecastAnchors(dragged, previous, ORIGIN, HOUR)[0],
    { time: at(10, 59), price: 101 }
  );
});

test("an unchanged point keeps its time after a period switch", () => {
  const previous: ForecastAnchor[] = [
    { time: minutesAfterT0(3), price: 101 },
    { time: minutesAfterT0(7), price: 102 },
  ];
  // The overlay comes back on 5m at the anchors' times (after the last real bar).
  const points = forecastAnchorDisplayPoints(previous, [
    { timestamp: at(10, 35) },
  ]);
  assert.deepEqual(
    normalizeForecastAnchors(points, previous, ORIGIN, 5 * MINUTE),
    previous
  );
});

test("anchors round to the 1m grid before bars before T0 + 1m are dropped", () => {
  assert.deepEqual(
    normalizeForecastAnchors(
      [
        { timestamp: T0 + 29_000, value: 101 },
        { timestamp: T0 + 30_000, value: 102 },
        { timestamp: T0 - MINUTE, value: 103 },
      ],
      [],
      ORIGIN,
      MINUTE
    ),
    [{ time: minutesAfterT0(1), price: 102 }]
  );
});

test("anchors are sorted, and the last point of a bar wins", () => {
  assert.deepEqual(
    normalizeForecastAnchors(
      [
        { timestamp: minutesAfterT0(9), value: 109 },
        { timestamp: minutesAfterT0(2), value: 102 },
        { timestamp: minutesAfterT0(9), value: 119 },
        { timestamp: minutesAfterT0(5), value: 105 },
      ],
      [],
      ORIGIN,
      MINUTE
    ),
    [
      { time: minutesAfterT0(2), price: 102 },
      { time: minutesAfterT0(5), price: 105 },
      { time: minutesAfterT0(9), price: 119 },
    ]
  );
});

test("prices are floored at 1 % of P0, and points without a time or price are dropped", () => {
  assert.deepEqual(
    normalizeForecastAnchors(
      [
        { timestamp: minutesAfterT0(1), value: 0.2 },
        { timestamp: minutesAfterT0(2), value: -5 },
        { timestamp: minutesAfterT0(3) },
        { value: 100 },
        { timestamp: minutesAfterT0(4), value: Number.NaN },
      ],
      [],
      ORIGIN,
      MINUTE
    ),
    [
      { time: minutesAfterT0(1), price: 1 },
      { time: minutesAfterT0(2), price: 1 },
    ]
  );
});

test("a path keeps every point after T0, however many and however far", () => {
  const many = Array.from({ length: 300 }, (_, index) => ({
    timestamp: minutesAfterT0(index + 1),
    value: 100 + index,
  }));
  const kept = normalizeForecastAnchors(many, [], ORIGIN, MINUTE);
  assert.equal(kept.length, 300);
  assert.deepEqual(kept[kept.length - 1], {
    time: minutesAfterT0(300),
    price: 399,
  });

  // Clicks 20 days, 2 months and a year ahead on 1D: each anchors at its day's last 1m bar.
  const day = (days: number) => Date.UTC(2026, 11, 23 + days);
  assert.deepEqual(
    normalizeForecastAnchors(
      [
        { timestamp: day(20), value: 118 },
        { timestamp: day(45), value: 40 },
        { timestamp: day(60), value: 80 },
        { timestamp: day(365), value: 90 },
      ],
      [],
      ORIGIN,
      DAY
    ),
    [
      { time: day(21) - MINUTE, price: 118 },
      { time: day(46) - MINUTE, price: 40 },
      { time: day(61) - MINUTE, price: 80 },
      { time: day(366) - MINUTE, price: 90 },
    ]
  );
});

test("points at or before T0, or off the scales, are counted as not placed; a double-click's twin counts once", () => {
  const points: ForecastPathPoint[] = [
    { timestamp: minutesAfterT0(2), value: 101 },
    // Before T0, twice (a double-click there), and at T0 itself.
    { timestamp: T0 - 5 * MINUTE, value: 99 },
    { timestamp: T0 - 5 * MINUTE, value: 99 },
    { timestamp: T0, value: 100 },
    // Off the chart's scales.
    { timestamp: minutesAfterT0(4) },
    // Two points of one bar: the later one wins it, both are placed.
    { timestamp: minutesAfterT0(6), value: 104 },
    { timestamp: minutesAfterT0(6), value: 106 },
  ];
  assert.equal(unplacedForecastPoints(points, [], ORIGIN, MINUTE), 3);
  // From the last point of a path (a continuation): also the points up to it.
  assert.equal(
    unplacedForecastPoints(points, [], ORIGIN, MINUTE, minutesAfterT0(2)),
    4
  );
  assert.equal(
    unplacedForecastPoints(points.slice(0, 1), [], ORIGIN, MINUTE),
    0
  );

  assert.equal(forecastUnplacedNotice(0, FORECAST_POINT_AFTER_START), null);
  assert.deepEqual(forecastUnplacedNotice(1, FORECAST_POINT_AFTER_START), {
    kind: "limit",
    message:
      "1 forecast point was not placed: each point must be after the forecast start",
  });
  assert.deepEqual(forecastUnplacedNotice(3, FORECAST_POINT_AFTER_LAST), {
    kind: "limit",
    message:
      "3 forecast points were not placed: each new point must be after the path's last point",
  });
});

// ---------------------------------------------------------------------------------------------
// Volatility and swings
// ---------------------------------------------------------------------------------------------

test("seed text: digits up to 4294967295 only (empty, decimal, exponent, over uint32 invalid)", () => {
  assert.equal(parseSeed(""), null);
  assert.equal(parseSeed("1.5"), null);
  assert.equal(parseSeed("1e3"), null);
  assert.equal(parseSeed("4294967296"), null);
  assert.equal(parseSeed("-1"), null);
  assert.equal(parseSeed("4294967295"), 4294967295);
  assert.equal(parseSeed("7"), 7);
});

test("a volatility edit is a new spec; a Seed or other values change nothing", () => {
  assert.deepEqual(forecastSpecWithField(SPEC, FORECAST_VOLATILITY_KEY, "16"), {
    ...SPEC,
    volatilityScale: 16,
  });
  assert.deepEqual(forecastSpecWithField(SPEC, FORECAST_VOLATILITY_KEY, "0"), {
    ...SPEC,
    volatilityScale: 0,
  });
  assert.equal(forecastSpecWithField(SPEC, FORECAST_VOLATILITY_KEY, "2"), null);
  // An earlier 1× button is the nearest current choice, 2×: the scale already shown.
  assert.equal(forecastSpecWithField(SPEC, FORECAST_VOLATILITY_KEY, "1"), null);
  assert.deepEqual(
    forecastSpecWithField(
      { ...SPEC, volatilityScale: 0 },
      FORECAST_VOLATILITY_KEY,
      "1"
    ),
    SPEC
  );
  assert.equal(forecastSpecWithField(SPEC, FORECAST_VOLATILITY_KEY, "x"), null);
  assert.equal(forecastSpecWithField(SPEC, FORECAST_VOLATILITY_KEY, 4), null);
  // The forecast has no Seed: an earlier Seed edit changes nothing.
  assert.equal(forecastSpecWithField(SPEC, "seed", 7), null);
  assert.equal(forecastSpecWithField(SPEC, "anchors", []), null);
});

test("a swings or swing size edit is a new spec; values out of range change nothing", () => {
  assert.deepEqual(forecastSpecWithField(SPEC, FORECAST_SWINGS_KEY, 5), {
    ...SPEC,
    swings: 5,
  });
  // Swings have no upper limit.
  assert.deepEqual(forecastSpecWithField(SPEC, FORECAST_SWINGS_KEY, 21), {
    ...SPEC,
    swings: 21,
  });
  assert.deepEqual(forecastSpecWithField(SPEC, FORECAST_SWINGS_KEY, 5000), {
    ...SPEC,
    swings: 5000,
  });
  assert.equal(forecastSpecWithField(SPEC, FORECAST_SWINGS_KEY, 0), null);
  assert.equal(forecastSpecWithField(SPEC, FORECAST_SWINGS_KEY, -1), null);
  assert.equal(forecastSpecWithField(SPEC, FORECAST_SWINGS_KEY, 2.5), null);
  assert.equal(forecastSpecWithField(SPEC, FORECAST_SWINGS_KEY, "5"), null);
  assert.equal(forecastSpecWithField(SPEC, FORECAST_SWINGS_KEY, null), null);

  assert.deepEqual(forecastSpecWithField(SPEC, FORECAST_SWING_SIZE_KEY, "75"), {
    ...SPEC,
    swingSize: 75,
  });
  assert.equal(
    forecastSpecWithField(SPEC, FORECAST_SWING_SIZE_KEY, "25"),
    null
  );
  // An earlier size in ATRs (1×, 2×, 3×) is the default 25 %.
  assert.equal(forecastSpecWithField(SPEC, FORECAST_SWING_SIZE_KEY, "3"), null);
  assert.deepEqual(
    forecastSpecWithField(
      { ...SPEC, swingSize: 5 },
      FORECAST_SWING_SIZE_KEY,
      "2"
    ),
    SPEC
  );
  assert.equal(forecastSpecWithField(SPEC, FORECAST_SWING_SIZE_KEY, 50), null);
});

/** The path's transient drawing for `spec`, with the specs it emits. */
function recordedRegistration(spec: ChartForecastSpec) {
  const changes: ChartForecastSpec[] = [];
  const registration = forecastTransientRegistration(FORECAST_PATH_ID, spec, {
    onChange: (next) => {
      changes.push(next);
    },
    onClear: () => undefined,
    onContinue: () => undefined,
    takeLongPress: () => false,
    menuContext: () => null,
  });
  return { registration, changes };
}

test("the path's Volatility shows its scale, and each option edits the spec", () => {
  const { inputs } = FORECAST_FIELD_TABLES.forecast;
  const volatility = inputs.find((field) => field.label === "Volatility");
  assert.ok(volatility !== undefined && volatility.kind === "group_choice");
  assert.deepEqual(
    volatility.options.map((option) => option.label),
    ["0×", "2×", "4×", "8×", "16×"]
  );

  assert.equal(
    fieldOption(
      forecastFieldValues({ ...SPEC, volatilityScale: 8 }),
      volatility.path,
      volatility.options
    )?.label,
    "8×"
  );

  // Choosing an option emits the spec that shows it; the option already shown emits nothing.
  const shownBefore = fieldOption(
    forecastFieldValues(SPEC),
    volatility.path,
    volatility.options
  );
  assert.equal(shownBefore?.label, "2×");
  for (const option of volatility.options) {
    const { registration, changes } = recordedRegistration(SPEC);
    applyTransientFields(
      registration,
      withFieldValue(registration.fields, volatility.path, option.value)
    );
    const shown = changes[changes.length - 1] ?? SPEC;
    assert.equal(
      fieldOption(
        forecastFieldValues(shown),
        volatility.path,
        volatility.options
      ),
      option
    );
    assert.equal(changes.length, option === shownBefore ? 0 : 1);
  }
});

test("the path's Swings take a typed whole number from 0 and its Swing size buttons pick 5 % to 75 %", () => {
  const { inputs, toolbar } = FORECAST_FIELD_TABLES.forecast;
  // Inputs and the floating toolbar list the same fields: Volatility, Swings, Swing size (no
  // Seed).
  assert.deepEqual(
    inputs.map((field) => field.label),
    ["Volatility", "Swings", "Swing size"]
  );
  assert.deepEqual(
    toolbar.map((item) => (item.kind === "field" ? item.field : null)),
    inputs
  );
  const swings = inputs.find((field) => field.label === "Swings");
  const size = inputs.find((field) => field.label === "Swing size");
  assert.ok(swings !== undefined && swings.kind === "number");
  assert.ok(size !== undefined && size.kind === "group_choice");

  // Swings 0 (off) and Swing size 25 %.
  const values = forecastFieldValues(SPEC);
  assert.equal(fieldNumber(values, swings.path), 0);
  assert.equal(fieldOption(values, size.path, size.options)?.label, "25%");
  assert.deepEqual(
    size.options.map((option) => option.label),
    ["5%", "10%", "25%", "50%", "75%"]
  );

  // Typed text through the Swings field: rounded, at least 0, with no upper limit.
  const typedSwings = (text: string): ChartForecastSpec[] => {
    const typed = fieldNumberInput(swings, text);
    const { registration, changes } = recordedRegistration(SPEC);
    if (typed.kind === "value") {
      applyTransientFields(
        registration,
        withFieldValue(registration.fields, swings.path, typed.value)
      );
    }
    return changes;
  };
  assert.deepEqual(typedSwings("4"), [{ ...SPEC, swings: 4 }]);
  assert.deepEqual(typedSwings("3.6"), [{ ...SPEC, swings: 4 }]);
  assert.deepEqual(typedSwings("25"), [{ ...SPEC, swings: 25 }]);
  assert.deepEqual(typedSwings("1000"), [{ ...SPEC, swings: 1000 }]);
  assert.deepEqual(typedSwings("0"), []);
  assert.deepEqual(typedSwings("-3"), []);
  assert.deepEqual(typedSwings(""), []);

  // Each Swing size button emits the spec that shows it; the shown one emits nothing.
  for (const option of size.options) {
    const { registration, changes } = recordedRegistration(SPEC);
    applyTransientFields(
      registration,
      withFieldValue(registration.fields, size.path, option.value)
    );
    const shown = changes[changes.length - 1] ?? SPEC;
    assert.equal(
      fieldOption(forecastFieldValues(shown), size.path, size.options),
      option
    );
    assert.equal(changes.length, option.label === "25%" ? 0 : 1);
  }
});

test("the Settings dialog's Ok with several changed fields gives one spec with all of them", () => {
  const { registration, changes } = recordedRegistration(SPEC);
  // Ok sends one edit per changed field (`applyTransientFields`).
  applyTransientFields(registration, {
    ...registration.fields,
    [FORECAST_SWINGS_KEY]: 3,
    [FORECAST_SWING_SIZE_KEY]: "50",
    [FORECAST_VOLATILITY_KEY]: "0",
  });
  assert.deepEqual(changes[changes.length - 1], {
    ...SPEC,
    volatilityScale: 0,
    swings: 3,
    swingSize: 50,
  });
});

test("the forecast bar's fields edit the spec before and after a path is drawn, as the path's own fields do", () => {
  const swings = FORECAST_FIELD_TABLES.forecast.inputs.find(
    (field) => field.label === "Swings"
  );
  assert.ok(swings !== undefined);
  const drawn: ChartForecastSpec = {
    ...SPEC,
    anchors: [{ time: T0 + 2 * MINUTE, price: 101 }],
  };
  for (const spec of [SPEC, drawn]) {
    const changes: ChartForecastSpec[] = [];
    const bar = {
      fields: forecastFieldValues(spec),
      onFieldChange: forecastFieldChange(spec, (next) => {
        changes.push(next);
      }),
    };
    applyTransientFields(bar, withFieldValue(bar.fields, swings.path, 7));
    // The path (or its absence) stays; only the swings change.
    assert.deepEqual(changes, [{ ...spec, swings: 7 }]);

    // The same edit in the path's floating toolbar or Settings gives the same spec.
    const path = recordedRegistration(spec);
    applyTransientFields(
      path.registration,
      withFieldValue(path.registration.fields, swings.path, 7)
    );
    assert.deepEqual(path.changes, changes);

    // Values the bar already shows emit nothing.
    applyTransientFields(bar, forecastFieldValues(spec));
    assert.equal(changes.length, 1);
  }
});

// ---------------------------------------------------------------------------------------------
// The path on a chart, through the drawing controller
// ---------------------------------------------------------------------------------------------

type FakeOverlay = {
  options: DrawingControllerOverlay;
  currentStep: number;
  points: Array<Partial<Point>>;
};

/** The chart API the controller and the forecast path use, with overlays in memory. */
class FakeChart implements DrawingControllerChart, ForecastPathChart {
  readonly id = "chart_a";
  readonly overlays = new Map<string, FakeOverlay>();
  readonly rightRoom: number[] = [];
  /** The distances of `scrollByDistance` (negative: towards the future). */
  readonly scrolls: number[] = [];
  data: KLineData[] = [];

  getOverlays(filter: OverlayFilter = {}) {
    return [...this.overlays.values()]
      .filter(
        ({ options }) =>
          (filter.id === undefined || filter.id === options.id) &&
          (filter.groupId === undefined || filter.groupId === options.groupId)
      )
      .map(({ options, currentStep }) => ({
        id: options.id ?? "",
        currentStep,
        needDefaultPointFigure: options.needDefaultPointFigure ?? false,
        needDefaultXAxisFigure: options.needDefaultXAxisFigure ?? false,
        needDefaultYAxisFigure: options.needDefaultYAxisFigure ?? false,
      }));
  }

  createOverlay(value: DrawingControllerOverlay) {
    const id = value.id ?? `overlay_${this.overlays.size}`;
    if (this.overlays.has(id)) {
      return null;
    }
    const points = value.points ?? [];
    this.overlays.set(id, {
      options: { ...value, id },
      currentStep: points.length > 0 ? -1 : 1,
      points: [...points],
    });
    return id;
  }

  overrideOverlay(override: Partial<DrawingControllerOverlay>) {
    const overlay =
      override.id === undefined ? undefined : this.overlays.get(override.id);
    if (overlay === undefined) {
      return false;
    }
    overlay.options = { ...overlay.options, ...override };
    if (override.points !== undefined && override.points.length > 0) {
      overlay.points = [...override.points];
      overlay.currentStep = -1;
    }
    return true;
  }

  removeOverlay(filter: OverlayFilter = {}) {
    const targets = [...this.overlays.values()].filter(
      ({ options }) =>
        (filter.id === undefined || filter.id === options.id) &&
        (filter.groupId === undefined || filter.groupId === options.groupId)
    );
    targets.forEach((overlay) => {
      this.overlays.delete(overlay.options.id ?? "");
      overlay.options.onRemoved?.(this.eventOf(overlay));
    });
    return targets.length > 0;
  }

  getDataList() {
    return this.data;
  }

  subscribeAction(_type: ActionType, _callback: ActionCallback) {}

  unsubscribeAction(_type: ActionType, _callback?: ActionCallback) {}

  getIndicators() {
    return [];
  }

  /** The pixel of a time and price; (0, 0) by default. */
  pointPixel: (point: Partial<Point>) => Partial<Coordinate> = () => ({
    x: 0,
    y: 0,
  });

  convertToPixel(points: Array<Partial<Point>>) {
    return points.map((point) => this.pointPixel(point));
  }

  /** The time and price at a pixel; none by default. */
  pixelPoint: (coordinate: Partial<Coordinate>) => Partial<Point> = () => ({});

  convertFromPixel(coordinates: Array<Partial<Coordinate>>) {
    return coordinates.map((coordinate) => this.pixelPoint(coordinate));
  }

  getSymbol() {
    return { pricePrecision: 2 };
  }

  getBarSpace() {
    return { bar: 10 };
  }

  setBarSpace(_space: number) {}

  getVisibleRange() {
    return { from: 0, to: this.data.length };
  }

  scrollToTimestamp(_timestamp: number) {}

  getSize() {
    return { width: 1000, height: 600 };
  }

  setOffsetRightDistance(distance: number) {
    this.rightRoom.push(distance);
  }

  scrollByDistance(distance: number) {
    this.scrolls.push(distance);
  }

  overlay(id: string): FakeOverlay {
    const overlay = this.overlays.get(id);
    assert.ok(overlay, `overlay ${id} exists`);
    return overlay;
  }

  eventOf(overlay: FakeOverlay): DrawingControllerEvent {
    return {
      overlay: {
        id: overlay.options.id ?? "",
        paneId: overlay.options.paneId ?? "candle_pane",
        points: overlay.points,
        currentStep: overlay.currentStep,
      },
    };
  }

  /** Klinecharts finishes the overlay in progress at `points` (a double-click). */
  finish(id: string, points: Array<Partial<Point>>) {
    const overlay = this.overlay(id);
    overlay.points = points;
    overlay.currentStep = -1;
    overlay.options.onDrawEnd?.(this.eventOf(overlay));
  }

  click(id: string) {
    const overlay = this.overlay(id);
    overlay.options.onClick?.(this.eventOf(overlay));
    overlay.options.onSelected?.(this.eventOf(overlay));
  }

  doubleClick(id: string) {
    const overlay = this.overlay(id);
    overlay.options.onDoubleClick?.(this.eventOf(overlay));
  }

  /**
   * A right-click on the overlay, on the figure `key` at (`x`, `y`) when given; returns
   * whether the menu was prevented.
   */
  rightClick(id: string, key?: string, x = 0, y = 0): boolean {
    const overlay = this.overlay(id);
    let prevented = false;
    overlay.options.onRightClick?.({
      ...this.eventOf(overlay),
      ...(key === undefined ? {} : { figure: { key }, x, y }),
      preventDefault: () => {
        prevented = true;
      },
    });
    return prevented;
  }

  /**
   * A press on the overlay's line, the pointer moves to each of `moves` (klinecharts first
   * moves the whole path, `OverlayImp.eventPressedOtherMove`), then the release.
   */
  pressLine(
    id: string,
    moves: ReadonlyArray<Coordinate>
  ): Array<Array<Partial<Point>>> {
    const overlay = this.overlay(id);
    const figure = { key: FORECAST_LINE_KEY };
    const shown: Array<Array<Partial<Point>>> = [];
    overlay.options.onPressedMoveStart?.({ ...this.eventOf(overlay), figure });
    moves.forEach(({ x, y }) => {
      overlay.points = overlay.points.map((point) => ({
        ...point,
        value: (point.value ?? 0) + 1,
      }));
      overlay.options.onPressedMoving?.({
        ...this.eventOf(overlay),
        figure,
        x,
        y,
      });
      shown.push(overlay.points.map((point) => ({ ...point })));
    });
    overlay.options.onPressedMoveEnd?.({ ...this.eventOf(overlay), figure });
    return shown;
  }

  /**
   * Drags point `index` of the overlay to `point` as klinecharts does
   * (`OverlayImp.eventPressedPointMove`): the time and price are written into the overlay's
   * point object itself.
   */
  drag(id: string, index: number, point: Partial<Point>) {
    const overlay = this.overlay(id);
    overlay.options.onPressedMoveStart?.(this.eventOf(overlay));
    const moved = overlay.points[index];
    assert.ok(moved, `point ${index} exists`);
    if (point.timestamp !== undefined) {
      moved.timestamp = point.timestamp;
    }
    if (point.value !== undefined) {
      moved.value = point.value;
    }
    overlay.options.onPressedMoveEnd?.(this.eventOf(overlay));
  }
}

const NO_DRAWINGS: DrawingStorage = {
  load: async (): Promise<readonly Drawing[]> => [],
  upsert: async () => undefined,
  remove: async () => undefined,
};

function settle(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

/** A chart with its drawing controller, a Simulation forecast and the forecast path's state. */
async function forecastChart(
  spec: ChartForecastSpec,
  options: { keepDrawing?: boolean; periodMs?: number } = {}
) {
  const chart = new FakeChart();
  chart.data = [at(10, 33), at(10, 34), at(10, 35), at(10, 36), at(10, 37)].map(
    (timestamp) => ({
      timestamp,
      open: 100,
      high: 100,
      low: 100,
      close: 100,
    })
  );
  const transients = createTransientDrawingRegistry();
  const clipboard = createChartClipboard();
  const entries: UndoEntry[] = [];
  const controller = createDrawingController({
    chart,
    symbolKey: "EXCHANGE#BASE-QUOTE#SWAP",
    storage: NO_DRAWINGS,
    drawingsEnabled: true,
    target: { chartId: "chart_settings", layoutId: null },
    settings: {
      ...DEFAULT_DRAWINGS,
      keepDrawing: options.keepDrawing ?? false,
    },
    magnet: "normal",
    timeframe: null,
    hideAfter: null,
    styles: () => ({}),
    clipboard,
    transients,
    push: (entry) => entries.push(entry),
    onChange: () => undefined,
    onSaved: () => undefined,
  });
  await settle();
  const changes: ChartForecastSpec[] = [];
  const notices: KLineChartNotice[] = [];
  let clears = 0;
  const forecast: ChartForecastProps = {
    origin: ORIGIN,
    spec,
    bars: [],
    onChange: (next) => changes.push(next),
    onClear: () => {
      clears += 1;
    },
    isTimeframeAllowed: () => true,
  };
  const state: ForecastPathState = {
    forecast,
    session: {
      get armed() {
        return controller.getState().armed;
      },
      armTool: (tool) => controller.armTool(tool),
      disarm: () => controller.disarm(),
      requestSettings: () => controller.requestSettings(),
      transientCallbacks: (id) => controller.transientCallbacks(id),
    },
    periodMs: options.periodMs ?? MINUTE,
    onNotice: (notice) => notices.push(notice),
    written: [],
    pressing: false,
    linePress: null,
    menuTarget: null,
  };
  const feed = { origin: ORIGIN, color: FORECAST_PATH_COLOR };
  return {
    chart,
    controller,
    transients,
    clipboard,
    entries,
    changes,
    notices,
    clears: () => clears,
    state,
    /** What the forecast tool does when the session arms it: the path in progress. */
    startPath: () =>
      chart.createOverlay(
        forecastPathOverlay(feed, forecastToolCallbacks(state, chart))
      ),
    /** What the forecast tool does with a spec that has a path: the drawn path, registered. */
    showPath: () => {
      const points = forecastAnchorDisplayPoints(
        spec.anchors,
        chart.getDataList()
      );
      state.written = points;
      chart.createOverlay(
        forecastPathOverlay(feed, forecastToolCallbacks(state, chart), points)
      );
      return transients.register(
        forecastTransientRegistration(
          FORECAST_PATH_ID,
          spec,
          forecastPathActions(state, chart)
        )
      );
    },
    /**
     * What the forecast tool does when the session arms it with a drawn path: a continuation
     * from the path's last anchor.
     */
    startContinuation: () => {
      const last = spec.anchors[spec.anchors.length - 1];
      assert.ok(last !== undefined, "the path has an anchor");
      return chart.createOverlay(
        forecastContinueOverlay(
          { origin: last, color: FORECAST_PATH_COLOR },
          forecastContinueCallbacks(state, chart)
        )
      );
    },
  };
}

const DRAWN: ChartForecastSpec = {
  ...SPEC,
  anchors: [
    { time: minutesAfterT0(2), price: 101 },
    { time: minutesAfterT0(5), price: 103 },
  ],
};

test("a double-click finishes the path: anchors emitted, the tool disarms and Keep drawing never arms it again", async () => {
  const { chart, controller, changes, startPath } = await forecastChart(SPEC, {
    keepDrawing: true,
  });
  controller.armTool({ kind: "forecast" });
  startPath();
  applyForecastRightRoom(chart, { applied: false, marginRightBars: 8 });
  assert.equal(forecastPathOverlayState(chart), "drawing");
  // Room for the forecast: 40 % of the 1000 px pane.
  assert.deepEqual(chart.rightRoom, [400]);

  // Two clicks and the duplicate point of the double-click.
  chart.finish(FORECAST_PATH_ID, [
    { timestamp: minutesAfterT0(2), value: 101 },
    { timestamp: minutesAfterT0(5), value: 103 },
    { timestamp: minutesAfterT0(5), value: 103 },
  ]);

  assert.equal(controller.getState().armed, null);
  assert.deepEqual(changes, [DRAWN]);
  assert.equal(forecastPathOverlayState(chart), "drawn");
  assert.deepEqual(chart.overlay(FORECAST_PATH_ID).points, [
    { timestamp: minutesAfterT0(2), value: 101 },
    { timestamp: minutesAfterT0(5), value: 103 },
  ]);
  await settle();
  assert.equal(controller.getState().armed, null);
});

test("the right room gives the Canvas right margin back once it is no longer needed", () => {
  const chart = new FakeChart();
  const room: ForecastRightRoom = { applied: false, marginRightBars: 8 };
  // Nothing to give back before the tool armed or a path was shown.
  releaseForecastRightRoom(chart, room);
  applyForecastRightRoom(chart, room);
  // A period change while the path is shown applies the room again.
  applyForecastRightRoom(chart, room);
  // The Canvas margin changed meanwhile; then Remove clears the path.
  room.marginRightBars = 12;
  releaseForecastRightRoom(chart, room);
  releaseForecastRightRoom(chart, room);
  // 40 % of the 1000 px pane twice, then 12 bars of 10 px once.
  assert.deepEqual(chart.rightRoom, [400, 400, 120]);
  assert.equal(room.applied, false);
});

test("after a shown path the room goes and the bars stay where they are; otherwise the view returns", () => {
  const keep = new FakeChart();
  keep.data = Array.from({ length: 50 }, (_, index) => ({
    timestamp: index * 60_000,
    open: 1,
    high: 1,
    low: 1,
    close: 1,
  }));
  // As klinecharts places bars: the newest one sits the right offset left of the edge.
  keep.pointPixel = ({ dataIndex }) => ({
    x:
      1000 -
      (keep.rightRoom[keep.rightRoom.length - 1] ?? 0) -
      (keep.data.length - 1 - (dataIndex ?? 0) + 0.5) * 10,
  });
  const room: ForecastRightRoom = { applied: false, marginRightBars: 12 };
  applyForecastRightRoom(keep, room);

  // Clear or Exit: the 400 px room becomes 12 bars of 10 px, which would move the newest bar
  // 280 px right; the chart scrolls 280 px towards the future instead.
  releaseForecastRightRoom(keep, room, true);
  assert.deepEqual(keep.rightRoom, [400, 120]);
  assert.deepEqual(keep.scrolls, [-280]);

  // Cancelled before a path was shown: back to the newest bar, no scroll.
  applyForecastRightRoom(keep, room);
  releaseForecastRightRoom(keep, room);
  assert.deepEqual(keep.rightRoom, [400, 120, 400, 120]);
  assert.deepEqual(keep.scrolls, [-280]);
});

test("a path without an anchor after T0 is not drawn, and the app is told why", async () => {
  const { chart, controller, changes, notices, startPath } =
    await forecastChart(SPEC);
  controller.armTool({ kind: "forecast" });
  startPath();
  chart.finish(FORECAST_PATH_ID, [
    { timestamp: at(10, 30), value: 99 },
    { timestamp: at(10, 30), value: 99 },
  ]);
  assert.equal(forecastPathOverlayState(chart), "none");
  assert.deepEqual(changes, []);
  assert.equal(controller.getState().armed, null);
  assert.deepEqual(notices, [
    forecastUnplacedNotice(1, FORECAST_POINT_AFTER_START),
  ]);
});

test("a finished path keeps its points after T0 and reports the ones before it", async () => {
  const { chart, changes, notices, startPath } = await forecastChart(SPEC);
  startPath();
  chart.finish(FORECAST_PATH_ID, [
    { timestamp: at(10, 30), value: 99 },
    { timestamp: minutesAfterT0(2), value: 101 },
    { timestamp: minutesAfterT0(5), value: 103 },
    { timestamp: minutesAfterT0(5), value: 103 },
  ]);
  assert.deepEqual(changes, [DRAWN]);
  assert.deepEqual(notices, [
    forecastUnplacedNotice(1, FORECAST_POINT_AFTER_START),
  ]);
});

test("the far-future path of 118 → 40 → 80 over two months on 1D is drawn and continued in full", async () => {
  const day = (days: number) => Date.UTC(2026, 11, 23 + days);
  const { chart, changes, notices, state, startPath } = await forecastChart(
    SPEC,
    { periodMs: DAY }
  );
  startPath();
  // Four clicks 20, 45, 60 and 50 days ahead, and the double-click's twin of the last one.
  chart.finish(FORECAST_PATH_ID, [
    { timestamp: day(20), value: 118 },
    { timestamp: day(45), value: 40 },
    { timestamp: day(60), value: 80 },
    { timestamp: day(50), value: 60 },
    { timestamp: day(50), value: 60 },
  ]);
  const drawn = [
    { time: day(21) - MINUTE, price: 118 },
    { time: day(46) - MINUTE, price: 40 },
    { time: day(51) - MINUTE, price: 60 },
    { time: day(61) - MINUTE, price: 80 },
  ];
  assert.deepEqual(changes, [{ ...SPEC, anchors: drawn }]);

  // Continue drawing from the last point: two more points, 45 and 60 days past it.
  const last = drawn[drawn.length - 1];
  assert.ok(last !== undefined);
  const forecast = state.forecast;
  assert.ok(forecast !== null);
  state.forecast = { ...forecast, spec: { ...SPEC, anchors: drawn } };
  chart.createOverlay(
    forecastContinueOverlay(
      { origin: last, color: FORECAST_PATH_COLOR },
      forecastContinueCallbacks(state, chart)
    )
  );
  chart.finish(FORECAST_CONTINUE_ID, [
    { timestamp: day(105), value: 90 },
    { timestamp: day(120), value: 70 },
    { timestamp: day(120), value: 70 },
  ]);
  assert.deepEqual(changes[1], {
    ...SPEC,
    anchors: [
      ...drawn,
      { time: day(106) - MINUTE, price: 90 },
      { time: day(121) - MINUTE, price: 70 },
    ],
  });
  assert.deepEqual(notices, []);
});

test("right-click while drawing cancels the tool; arming another tool removes the path in progress", async () => {
  const { chart, controller, changes, startPath } = await forecastChart(SPEC);
  controller.armTool({ kind: "forecast" });
  startPath();
  assert.equal(chart.rightClick(FORECAST_PATH_ID), true);
  assert.equal(controller.getState().armed, null);
  assert.equal(forecastPathOverlayState(chart), "none");

  controller.armTool({ kind: "forecast" });
  startPath();
  controller.armTool({ kind: "eraser" });
  assert.equal(forecastPathOverlayState(chart), "none");
  assert.deepEqual(changes, []);
});

test("Remove objects keeps the path; Delete on the selected path calls onClear, Ctrl+C copies nothing, no undo entry", async () => {
  const {
    chart,
    controller,
    transients,
    clipboard,
    entries,
    clears,
    showPath,
  } = await forecastChart(DRAWN);
  showPath();
  const registration = transients.get(FORECAST_PATH_ID);
  assert.ok(registration !== null);
  assert.deepEqual(transientMenuItems(registration), ["settings", "remove"]);
  assert.equal(registration.undoable, false);

  chart.click(FORECAST_PATH_ID);
  assert.deepEqual(controller.getState().selection, {
    kind: "transient",
    id: FORECAST_PATH_ID,
  });
  assert.deepEqual(controller.getState().summaries, []);

  controller.removeAllDrawings();
  assert.equal(forecastPathOverlayState(chart), "drawn");
  assert.equal(clears(), 0);

  assert.equal(controller.copySelection(), false);
  assert.equal(clipboard.read(), null);

  assert.equal(controller.removeSelection(), true);
  assert.equal(clears(), 1);
  assert.deepEqual(entries, []);
});

test("the path's menu and double-click open its Settings; its fields edit the spec", async () => {
  const { chart, controller, transients, changes, showPath } =
    await forecastChart(DRAWN);
  showPath();
  chart.click(FORECAST_PATH_ID);
  // A right-click on the drawn path opens the chart's menu for it (no browser menu).
  assert.equal(chart.rightClick(FORECAST_PATH_ID), true);
  chart.doubleClick(FORECAST_PATH_ID);
  assert.deepEqual(controller.getState().settingsRequest, {
    kind: "transient",
    id: FORECAST_PATH_ID,
  });

  const registration = transients.get(FORECAST_PATH_ID);
  assert.ok(registration !== null);
  registration.onFieldChange(FORECAST_SWINGS_KEY, 7);
  registration.onFieldChange(FORECAST_SWINGS_KEY, -1);
  registration.onFieldChange(FORECAST_VOLATILITY_KEY, "0");
  // Each edit builds on the one before it, so the swings edit is not lost.
  assert.deepEqual(changes, [
    { ...DRAWN, swings: 7 },
    { ...DRAWN, swings: 7, volatilityScale: 0 },
  ]);
});

test("a dragged anchor emits the new path; the other anchor keeps its time", async () => {
  const { chart, changes, notices, state, showPath } =
    await forecastChart(DRAWN);
  showPath();
  chart.drag(FORECAST_PATH_ID, 1, {
    timestamp: minutesAfterT0(8),
    value: 106,
  });
  assert.equal(state.pressing, false);
  assert.deepEqual(changes, [
    {
      ...DRAWN,
      anchors: [
        { time: minutesAfterT0(2), price: 101 },
        { time: minutesAfterT0(8), price: 106 },
      ],
    },
  ]);

  assert.deepEqual(notices, []);

  // A drag before T0 of the only remaining anchors would leave none: the path goes back.
  const single: ChartForecastSpec = {
    ...SPEC,
    anchors: [{ time: minutesAfterT0(2), price: 101 }],
  };
  const other = await forecastChart(single);
  other.showPath();
  other.chart.drag(FORECAST_PATH_ID, 0, { timestamp: at(10, 0), value: 90 });
  assert.deepEqual(other.changes, []);
  assert.deepEqual(other.chart.overlay(FORECAST_PATH_ID).points, [
    { timestamp: minutesAfterT0(2), value: 101 },
  ]);
  // Either way the anchor dragged before T0 is reported.
  assert.deepEqual(other.notices, [
    forecastUnplacedNotice(1, FORECAST_POINT_AFTER_START),
  ]);
  const two = await forecastChart(DRAWN);
  two.showPath();
  two.chart.drag(FORECAST_PATH_ID, 0, { timestamp: at(10, 0), value: 90 });
  assert.deepEqual(two.changes, [{ ...DRAWN, anchors: [DRAWN.anchors[1]] }]);
  assert.deepEqual(two.notices, [
    forecastUnplacedNotice(1, FORECAST_POINT_AFTER_START),
  ]);
});

// ---------------------------------------------------------------------------------------------
// Editing a drawn path: Continue drawing, Add point, Remove point, a point dragged out of the line
// ---------------------------------------------------------------------------------------------

/** A path of `count` anchors, one per minute from T0 + 1 min. */
function pathOf(count: number): ForecastAnchor[] {
  return Array.from({ length: count }, (_, index) => ({
    time: minutesAfterT0(index + 1),
    price: 100 + index,
  }));
}

/** The line (T0, 100) → (T0 + 2 min, 102) → (T0 + 6 min, 98). */
const LINE: readonly ForecastAnchor[] = [
  { time: minutesAfterT0(2), price: 102 },
  { time: minutesAfterT0(6), price: 98 },
];

test("a continuation adds its clicks after the last point; earlier clicks go, and a path takes any number of points", () => {
  assert.deepEqual(
    continuedForecastAnchors(
      [
        // Before the last point, and in its bar: dropped.
        { timestamp: minutesAfterT0(4), value: 99 },
        { timestamp: minutesAfterT0(5), value: 98 },
        { timestamp: minutesAfterT0(9), value: 108 },
        { timestamp: minutesAfterT0(7), value: 105 },
        // The duplicate point of the double-click: the last point of a bar wins.
        { timestamp: minutesAfterT0(9), value: 110 },
      ],
      DRAWN.anchors,
      ORIGIN,
      MINUTE
    ),
    [
      ...DRAWN.anchors,
      { time: minutesAfterT0(7), price: 105 },
      { time: minutesAfterT0(9), price: 110 },
    ]
  );
  // On 1h a click anchors at the last 1m bar of its bucket, as in a first drawing.
  assert.deepEqual(
    continuedForecastAnchors(
      [{ timestamp: at(12, 0), value: 104 }],
      DRAWN.anchors,
      ORIGIN,
      HOUR
    ),
    [...DRAWN.anchors, { time: at(12, 59), price: 104 }]
  );
  // 300 points and two clicks: both are added.
  const continued = continuedForecastAnchors(
    [
      { timestamp: minutesAfterT0(400), value: 130 },
      { timestamp: minutesAfterT0(401), value: 131 },
    ],
    pathOf(300),
    ORIGIN,
    MINUTE
  );
  assert.equal(continued.length, 302);
  assert.deepEqual(continued.slice(-2), [
    { time: minutesAfterT0(400), price: 130 },
    { time: minutesAfterT0(401), price: 131 },
  ]);
});

test("the line's price is the straight line between two points, from (T0, P0)", () => {
  assert.equal(forecastLinePrice(LINE, ORIGIN, T0), 100);
  assert.equal(forecastLinePrice(LINE, ORIGIN, minutesAfterT0(1)), 101);
  assert.equal(forecastLinePrice(LINE, ORIGIN, minutesAfterT0(2)), 102);
  assert.equal(forecastLinePrice(LINE, ORIGIN, minutesAfterT0(4)), 100);
  assert.equal(forecastLinePrice(LINE, ORIGIN, minutesAfterT0(6)), 98);
  // Before T0, after the last point and without points there is no line.
  assert.equal(forecastLinePrice(LINE, ORIGIN, T0 - MINUTE), null);
  assert.equal(forecastLinePrice(LINE, ORIGIN, minutesAfterT0(7)), null);
  assert.equal(forecastLinePrice([], ORIGIN, minutesAfterT0(1)), null);
});

test("Add point puts a point on the line in the bucket right-clicked, so the line keeps its shape", () => {
  assert.deepEqual(
    forecastAnchorsWithPointAt(LINE, ORIGIN, minutesAfterT0(4), MINUTE),
    [
      { time: minutesAfterT0(2), price: 102 },
      { time: minutesAfterT0(4), price: 100 },
      { time: minutesAfterT0(6), price: 98 },
    ]
  );
  assert.deepEqual(
    forecastAnchorsWithPointAt(LINE, ORIGIN, minutesAfterT0(1), MINUTE),
    [
      { time: minutesAfterT0(1), price: 101 },
      { time: minutesAfterT0(2), price: 102 },
      { time: minutesAfterT0(6), price: 98 },
    ]
  );
  // On 1h the point goes to the last 1m bar of the bucket, on the line there.
  const hourly: ForecastAnchor[] = [{ time: at(13, 59), price: 130 }];
  const added = forecastAnchorsWithPointAt(hourly, ORIGIN, at(12, 0), HOUR);
  assert.deepEqual(added, [
    {
      time: at(12, 59),
      price: forecastLinePrice(hourly, ORIGIN, at(12, 59)),
    },
    ...hourly,
  ]);
  // The bucket of the start (T0) or of a point, or a bucket off the line: none.
  assert.equal(forecastAnchorsWithPointAt(LINE, ORIGIN, T0, MINUTE), null);
  assert.equal(
    forecastAnchorsWithPointAt(LINE, ORIGIN, minutesAfterT0(2), MINUTE),
    null
  );
  assert.equal(
    forecastAnchorsWithPointAt(hourly, ORIGIN, at(13, 0), HOUR),
    null
  );
  assert.equal(
    forecastAnchorsWithPointAt(hourly, ORIGIN, at(10, 0), HOUR),
    null
  );
  assert.equal(
    forecastAnchorsWithPointAt(LINE, ORIGIN, minutesAfterT0(7), MINUTE),
    null
  );
  // A path of many points takes one more between two of them.
  const long = pathOf(300).filter((_anchor, index) => index !== 149);
  assert.equal(
    forecastAnchorsWithPointAt(long, ORIGIN, minutesAfterT0(150), MINUTE)
      ?.length,
    300
  );
});

test("Remove point takes out one point; a path of one point keeps it (Remove clears the path)", () => {
  assert.deepEqual(forecastAnchorsWithoutPoint(LINE, 0), [
    { time: minutesAfterT0(6), price: 98 },
  ]);
  assert.deepEqual(forecastAnchorsWithoutPoint(LINE, 1), [
    { time: minutesAfterT0(2), price: 102 },
  ]);
  assert.equal(forecastAnchorsWithoutPoint(pathOf(1), 0), null);
  assert.equal(forecastAnchorsWithoutPoint(LINE, 2), null);
  assert.equal(forecastAnchorsWithoutPoint(LINE, -1), null);
});

test("a point dragged out of the line is added in time order where it was dropped", () => {
  assert.deepEqual(
    forecastAnchorsWithDroppedPoint(
      LINE,
      { timestamp: minutesAfterT0(3), value: 110 },
      ORIGIN,
      MINUTE
    ),
    [
      { time: minutesAfterT0(2), price: 102 },
      { time: minutesAfterT0(3), price: 110 },
      { time: minutesAfterT0(6), price: 98 },
    ]
  );
  // Dragged past the last point it becomes the last one.
  assert.deepEqual(
    forecastAnchorsWithDroppedPoint(
      LINE,
      { timestamp: minutesAfterT0(9), value: 95 },
      ORIGIN,
      MINUTE
    ),
    [...LINE, { time: minutesAfterT0(9), price: 95 }]
  );
  // Dropped in a point's bar, it wins that bar.
  assert.deepEqual(
    forecastAnchorsWithDroppedPoint(
      LINE,
      { timestamp: minutesAfterT0(6), value: 90 },
      ORIGIN,
      MINUTE
    ),
    [
      { time: minutesAfterT0(2), price: 102 },
      { time: minutesAfterT0(6), price: 90 },
    ]
  );
  // On 1h it anchors at the last 1m bar of its bucket.
  assert.deepEqual(
    forecastAnchorsWithDroppedPoint(
      LINE,
      { timestamp: at(11, 0), value: 97 },
      ORIGIN,
      HOUR
    ),
    [...LINE, { time: at(11, 59), price: 97 }]
  );
  // Dropped before T0 + 1 min: nothing is added (the point is not placed).
  assert.deepEqual(
    forecastAnchorsWithDroppedPoint(
      LINE,
      { timestamp: T0, value: 90 },
      ORIGIN,
      MINUTE
    ),
    [...LINE]
  );
  // On a path of many points it is added too.
  assert.equal(
    forecastAnchorsWithDroppedPoint(
      pathOf(300),
      { timestamp: minutesAfterT0(400), value: 90 },
      ORIGIN,
      MINUTE
    ).length,
    301
  );
  // While it is dragged, it shows among the points in time order.
  const written = forecastAnchorDisplayPoints(LINE, []);
  const dragged = { timestamp: minutesAfterT0(3), value: 110 };
  assert.deepEqual(forecastPointsWithDragged(written, LINE, dragged, MINUTE), [
    written[0],
    dragged,
    written[1],
  ]);
});

test("the path's menu: Continue drawing, then Remove point on a point or Add point on the line, disabled with the reason", () => {
  const changes: ChartForecastSpec[] = [];
  let continues = 0;
  const actions = {
    onChange: (next: ChartForecastSpec) => {
      changes.push(next);
    },
    onContinue: () => {
      continues += 1;
    },
  };
  const context = (
    target: ForecastMenuContext["target"]
  ): ForecastMenuContext => ({ target, origin: ORIGIN, periodMs: MINUTE });
  const drawn: ChartForecastSpec = { ...SPEC, anchors: LINE };
  const row = (
    spec: ChartForecastSpec,
    target: ForecastMenuContext | null,
    id: string
  ) =>
    forecastMenuActions(spec, target, actions).find((entry) => entry.id === id);
  const ids = (spec: ChartForecastSpec, target: ForecastMenuContext | null) =>
    forecastMenuActions(spec, target, actions).map(({ id }) => id);

  // Without a right-click on a point or on the line: Continue drawing only.
  assert.deepEqual(ids(drawn, null), ["continue_drawing"]);
  const continueRow = row(drawn, null, "continue_drawing");
  assert.equal(continueRow?.label, "Continue drawing");
  assert.equal(continueRow?.disabledReason, null);
  continueRow?.onSelect();
  assert.equal(continues, 1);

  // A point: Remove point.
  const point = context({ kind: "point", index: 0 });
  assert.deepEqual(ids(drawn, point), ["continue_drawing", "remove_point"]);
  const remove = row(drawn, point, "remove_point");
  assert.equal(remove?.label, "Remove point");
  assert.equal(remove?.disabledReason, null);
  remove?.onSelect();
  assert.deepEqual(changes, [{ ...drawn, anchors: [LINE[1]] }]);
  // One point left: disabled with the reason, and it emits nothing.
  const single: ChartForecastSpec = { ...SPEC, anchors: pathOf(1) };
  const last = row(single, point, "remove_point");
  assert.equal(last?.disabledReason, FORECAST_ONE_POINT);
  last?.onSelect();
  assert.equal(changes.length, 1);
  // A point the path no longer has: no row.
  assert.deepEqual(ids(drawn, context({ kind: "point", index: 2 })), [
    "continue_drawing",
  ]);

  // The line: Add point at the line's price.
  const line = context({ kind: "line", bucketOpen: minutesAfterT0(4) });
  assert.deepEqual(ids(drawn, line), ["continue_drawing", "add_point"]);
  const add = row(drawn, line, "add_point");
  assert.equal(add?.label, "Add point");
  assert.equal(add?.disabledReason, null);
  add?.onSelect();
  assert.deepEqual(changes[1], {
    ...drawn,
    anchors: [LINE[0], { time: minutesAfterT0(4), price: 100 }, LINE[1]],
  });
  // Where the line has a point: disabled with the reason.
  assert.equal(
    row(
      drawn,
      context({ kind: "line", bucketOpen: minutesAfterT0(2) }),
      "add_point"
    )?.disabledReason,
    FORECAST_POINT_TAKEN
  );

  // A path of many points: Continue drawing, Add point and Remove point stay available.
  const long: ChartForecastSpec = {
    ...SPEC,
    anchors: pathOf(300).filter((_anchor, index) => index !== 149),
  };
  const longLine = context({ kind: "line", bucketOpen: minutesAfterT0(150) });
  assert.equal(row(long, longLine, "continue_drawing")?.disabledReason, null);
  assert.equal(row(long, longLine, "add_point")?.disabledReason, null);
  row(long, longLine, "add_point")?.onSelect();
  assert.equal(changes[2]?.anchors.length, 300);
  assert.equal(
    row(long, context({ kind: "point", index: 3 }), "remove_point")
      ?.disabledReason,
    null
  );
});

test("the line takes a press on a path of any number of points", () => {
  const points = (count: number) =>
    Array.from({ length: count }, (_, index) => ({ x: index, y: index }));
  for (const count of [1, 19, 20, 300]) {
    const [line] = forecastPathFigures(
      { x: -1, y: 0 },
      points(count),
      "#000000"
    );
    assert.equal(line?.key, FORECAST_LINE_KEY);
    assert.equal(line?.ignoreEvent, undefined, `${count} points`);
  }
});

test("Continue drawing arms the tool; the continuation's clicks follow the last point, and the path shows them", async () => {
  const {
    chart,
    controller,
    transients,
    changes,
    notices,
    showPath,
    startContinuation,
  } = await forecastChart(DRAWN);
  showPath();
  const registration = transients.get(FORECAST_PATH_ID);
  assert.ok(registration !== null);
  const [button] = registration.toolbarActions ?? [];
  assert.equal(button?.label, "Continue drawing");
  assert.equal(button?.disabledReason, null);
  button?.onSelect();
  assert.deepEqual(controller.getState().armed, { kind: "forecast" });

  startContinuation();
  assert.equal(
    forecastPathOverlayState(chart, FORECAST_CONTINUE_ID),
    "drawing"
  );
  // The path stays as it is meanwhile.
  assert.equal(forecastPathOverlayState(chart), "drawn");

  chart.finish(FORECAST_CONTINUE_ID, [
    // Before the last point: not placed, and the app is told why.
    { timestamp: minutesAfterT0(4), value: 99 },
    { timestamp: minutesAfterT0(8), value: 106 },
    { timestamp: minutesAfterT0(8), value: 106 },
  ]);
  assert.equal(controller.getState().armed, null);
  assert.equal(forecastPathOverlayState(chart, FORECAST_CONTINUE_ID), "none");
  const continued = [...DRAWN.anchors, { time: minutesAfterT0(8), price: 106 }];
  assert.deepEqual(changes, [{ ...DRAWN, anchors: continued }]);
  assert.deepEqual(notices, [
    forecastUnplacedNotice(1, FORECAST_POINT_AFTER_LAST),
  ]);
  // The path shows the new point at once.
  assert.deepEqual(
    chart.overlay(FORECAST_PATH_ID).points,
    forecastAnchorDisplayPoints(continued, chart.getDataList())
  );
});

test("a continuation scrolls to make room after the path's last point when it has little; with room enough nothing moves", async () => {
  const { chart } = await forecastChart(DRAWN);
  const last = DRAWN.anchors[DRAWN.anchors.length - 1];
  assert.ok(last !== undefined);
  // The pane is 1000 px wide: the last point goes to 600 px, the room a new path gets.
  const placeLast = (x: number) => {
    chart.pointPixel = (point) =>
      point.timestamp === last.time && point.value === last.price
        ? { x, y: 300 }
        : { x: 0, y: 0 };
  };
  placeLast(950);
  applyForecastContinueRoom(chart, last);
  placeLast(1300);
  applyForecastContinueRoom(chart, last);
  assert.deepEqual(chart.scrolls, [-350, -700]);

  placeLast(600);
  applyForecastContinueRoom(chart, last);
  placeLast(-40);
  applyForecastContinueRoom(chart, last);
  assert.deepEqual(chart.scrolls, [-350, -700]);
});

test("a right-click or Esc cancels a continuation: only its points go, the path stays as it was", async () => {
  const { chart, controller, changes, showPath, startContinuation } =
    await forecastChart(DRAWN);
  showPath();
  const shown = forecastAnchorDisplayPoints(DRAWN.anchors, chart.getDataList());

  controller.armTool({ kind: "forecast" });
  startContinuation();
  assert.equal(chart.rightClick(FORECAST_CONTINUE_ID), true);
  assert.equal(controller.getState().armed, null);
  assert.equal(forecastPathOverlayState(chart, FORECAST_CONTINUE_ID), "none");

  // Esc disarms the tool, which removes the overlay in progress.
  controller.armTool({ kind: "forecast" });
  startContinuation();
  controller.disarm();
  assert.equal(forecastPathOverlayState(chart, FORECAST_CONTINUE_ID), "none");

  assert.equal(forecastPathOverlayState(chart), "drawn");
  assert.deepEqual(chart.overlay(FORECAST_PATH_ID).points, shown);
  assert.deepEqual(changes, []);
});

test("the host reads the tool as armed while a path is drawn; a double-click, a right-click, Esc or another tool ends it", async () => {
  const { chart, controller, state, changes, startPath } =
    await forecastChart(SPEC);
  const armedForHost = () =>
    forecastToolArmed(state.forecast, "candles", controller.getState().armed);
  assert.equal(armedForHost(), false);

  controller.armTool({ kind: "forecast" });
  startPath();
  assert.equal(armedForHost(), true);
  assert.equal(chart.rightClick(FORECAST_PATH_ID), true);
  assert.equal(armedForHost(), false);

  controller.armTool({ kind: "forecast" });
  startPath();
  assert.equal(armedForHost(), true);
  // Esc disarms the tool.
  controller.disarm();
  assert.equal(armedForHost(), false);

  controller.armTool({ kind: "forecast" });
  startPath();
  controller.armTool({ kind: "eraser" });
  assert.equal(armedForHost(), false);
  assert.deepEqual(changes, []);

  controller.armTool({ kind: "forecast" });
  startPath();
  assert.equal(armedForHost(), true);
  chart.finish(FORECAST_PATH_ID, [
    { timestamp: minutesAfterT0(2), value: 101 },
    { timestamp: minutesAfterT0(5), value: 103 },
    { timestamp: minutesAfterT0(5), value: 103 },
  ]);
  // The finished path reached the host, and the tool is no longer armed.
  assert.deepEqual(changes, [DRAWN]);
  assert.equal(armedForHost(), false);
});

test("the host reads a continuation as armed until it is finished or cancelled; the drawn path stays", async () => {
  const {
    chart,
    controller,
    transients,
    state,
    changes,
    showPath,
    startContinuation,
  } = await forecastChart(DRAWN);
  const armedForHost = () =>
    forecastToolArmed(state.forecast, "candles", controller.getState().armed);
  showPath();
  assert.equal(armedForHost(), false);

  controller.armTool({ kind: "forecast" });
  startContinuation();
  assert.equal(armedForHost(), true);
  controller.disarm();
  assert.equal(armedForHost(), false);
  assert.equal(forecastPathOverlayState(chart), "drawn");

  // Continue drawing in the path's floating toolbar arms it again.
  const [button] = transients.get(FORECAST_PATH_ID)?.toolbarActions ?? [];
  button?.onSelect();
  startContinuation();
  assert.equal(armedForHost(), true);
  chart.finish(FORECAST_CONTINUE_ID, [
    { timestamp: minutesAfterT0(8), value: 106 },
    { timestamp: minutesAfterT0(8), value: 106 },
  ]);
  assert.deepEqual(changes, [
    {
      ...DRAWN,
      anchors: [...DRAWN.anchors, { time: minutesAfterT0(8), price: 106 }],
    },
  ]);
  assert.equal(armedForHost(), false);
});

test("the host never reads the tool as armed without a forecast, on a price-based chart type or with another tool", () => {
  const forecast: ChartForecastProps = {
    origin: ORIGIN,
    spec: SPEC,
    bars: [],
    onChange: () => undefined,
    onClear: () => undefined,
    isTimeframeAllowed: () => true,
  };
  assert.equal(
    forecastToolArmed(forecast, "candles", { kind: "forecast" }),
    true
  );
  assert.equal(forecastToolArmed(forecast, "line", { kind: "forecast" }), true);
  assert.equal(forecastToolArmed(null, "candles", { kind: "forecast" }), false);
  assert.equal(
    forecastToolArmed(forecast, "renko", { kind: "forecast" }),
    false
  );
  assert.equal(
    forecastToolArmed(forecast, "point_and_figure", { kind: "forecast" }),
    false
  );
  assert.equal(
    forecastToolArmed(forecast, "candles", { kind: "measure" }),
    false
  );
  assert.equal(forecastToolArmed(forecast, "candles", null), false);
});

test("a right-click on a point offers Remove point, on the line Add point; each emits the new path", async () => {
  const { chart, transients, changes, showPath } = await forecastChart(DRAWN);
  showPath();
  const registration = transients.get(FORECAST_PATH_ID);
  assert.ok(registration !== null);
  const rows = () => registration.menuActions?.() ?? [];
  assert.deepEqual(
    rows().map(({ id }) => id),
    ["continue_drawing"]
  );

  // The handle of the second point.
  assert.equal(
    chart.rightClick(FORECAST_PATH_ID, "overlay_figure_point_1"),
    true
  );
  assert.deepEqual(
    rows().map(({ id }) => id),
    ["continue_drawing", "remove_point"]
  );
  rows()
    .find(({ id }) => id === "remove_point")
    ?.onSelect();
  assert.deepEqual(changes, [{ ...DRAWN, anchors: [DRAWN.anchors[0]] }]);

  // The line, in the bucket of T0 + 4 min.
  chart.pixelPoint = () => ({ timestamp: minutesAfterT0(4), value: 50 });
  assert.equal(
    chart.rightClick(FORECAST_PATH_ID, FORECAST_LINE_KEY, 300, 200),
    true
  );
  assert.deepEqual(
    rows().map(({ id }) => id),
    ["continue_drawing", "add_point"]
  );
  rows()
    .find(({ id }) => id === "add_point")
    ?.onSelect();
  assert.deepEqual(changes[1], {
    ...DRAWN,
    anchors: [
      DRAWN.anchors[0],
      {
        time: minutesAfterT0(4),
        price: forecastLinePrice(DRAWN.anchors, ORIGIN, minutesAfterT0(4)),
      },
      DRAWN.anchors[1],
    ],
  });
});

test("a touch long press near a point offers Remove point, near the line Add point (also on a long path); elsewhere it takes nothing", async () => {
  // 20 px a minute after T0 and 20 px a price unit above 100, from (0, 400).
  const pixelOf = ({ timestamp = 0, value = 0 }: Partial<Point>) => ({
    x: ((timestamp - T0) / MINUTE) * 20,
    y: 400 - (value - 100) * 20,
  });
  const { chart, transients, showPath } = await forecastChart(DRAWN);
  chart.pointPixel = pixelOf;
  chart.pixelPoint = () => ({ timestamp: minutesAfterT0(4), value: 50 });
  showPath();
  const registration = transients.get(FORECAST_PATH_ID);
  assert.ok(registration !== null);
  const press = (x: number, y: number, paneId = "candle_pane") =>
    registration.takesLongPress?.({ paneId, x, y }) ?? false;
  const rows = () => (registration.menuActions?.() ?? []).map(({ id }) => id);

  // Off the path, on another pane: nothing; the chart keeps its crosshair.
  assert.equal(press(70, 375), false);
  assert.equal(press(42, 383, "volume_pane"), false);
  assert.deepEqual(rows(), ["continue_drawing"]);

  // Near the first point (40, 380), also without the path selected.
  assert.equal(press(42, 383), true);
  assert.deepEqual(rows(), ["continue_drawing", "remove_point"]);

  // Near the line between the points (40, 380) and (100, 340), a finger's width off it.
  assert.equal(press(70, 368), true);
  assert.deepEqual(rows(), ["continue_drawing", "add_point"]);
  // Near the line from (T0, P0) at (0, 400).
  assert.equal(press(20, 392), true);
  assert.deepEqual(rows(), ["continue_drawing", "add_point"]);

  // A path of many points: a long press on its line opens its menu with Add point.
  const long: ChartForecastSpec = {
    ...SPEC,
    anchors: Array.from({ length: 300 }, (_, index) => ({
      time: minutesAfterT0(2 * (index + 1)),
      price: 100 + (index % 2),
    })),
  };
  const longChart = await forecastChart(long);
  longChart.chart.pointPixel = pixelOf;
  longChart.chart.pixelPoint = () => ({
    timestamp: minutesAfterT0(3),
    value: 50,
  });
  longChart.showPath();
  const longRegistration = longChart.transients.get(FORECAST_PATH_ID);
  assert.ok(longRegistration !== null);
  assert.equal(
    longRegistration.takesLongPress?.({ paneId: "candle_pane", x: 60, y: 390 }),
    true
  );
  const [, addPoint] = longRegistration.menuActions?.() ?? [];
  assert.equal(addPoint?.id, "add_point");
  assert.equal(addPoint?.disabledReason, null);
});

test("a touch long press takes nothing without a drawn path", async () => {
  const { chart, state, startPath } = await forecastChart(SPEC);
  const actions = forecastPathActions(state, chart);
  assert.equal(
    actions.takeLongPress({ paneId: "candle_pane", x: 0, y: 0 }),
    false
  );
  startPath();
  assert.equal(
    actions.takeLongPress({ paneId: "candle_pane", x: 0, y: 0 }),
    false
  );
  assert.equal(state.menuTarget, null);
});

test("a drag on the line drags a new point out of it; the other points never move, and a click adds nothing", async () => {
  const { chart, changes, notices, state, showPath } =
    await forecastChart(DRAWN);
  showPath();
  const shown = chart.overlay(FORECAST_PATH_ID).points.map((point) => ({
    ...point,
  }));

  // A press without a drag is a click: nothing is added.
  chart.pressLine(FORECAST_PATH_ID, []);
  assert.deepEqual(changes, []);
  assert.equal(state.pressing, false);
  assert.deepEqual(chart.overlay(FORECAST_PATH_ID).points, shown);

  chart.pixelPoint = () => ({ timestamp: minutesAfterT0(3), value: 110 });
  const during = chart.pressLine(FORECAST_PATH_ID, [
    { x: 10, y: 10 },
    { x: 20, y: 20 },
  ]);
  const withPoint = [
    { timestamp: minutesAfterT0(2), value: 101 },
    { timestamp: minutesAfterT0(3), value: 110 },
    { timestamp: minutesAfterT0(5), value: 103 },
  ];
  // While it moves, the new point shows among the points; klinecharts' move of the whole path
  // is overwritten.
  assert.deepEqual(during, [withPoint, withPoint]);
  assert.equal(state.pressing, false);
  assert.equal(state.linePress, null);
  assert.deepEqual(changes, [
    {
      ...DRAWN,
      anchors: [
        { time: minutesAfterT0(2), price: 101 },
        { time: minutesAfterT0(3), price: 110 },
        { time: minutesAfterT0(5), price: 103 },
      ],
    },
  ]);
  assert.deepEqual(chart.overlay(FORECAST_PATH_ID).points, withPoint);
  assert.deepEqual(notices, []);

  // Dropped before T0 + 1 min: nothing is added, and the app is told why.
  chart.pixelPoint = () => ({ timestamp: at(10, 20), value: 90 });
  chart.pressLine(FORECAST_PATH_ID, [{ x: 5, y: 5 }]);
  assert.equal(changes.length, 1);
  assert.deepEqual(notices, [
    forecastUnplacedNotice(1, FORECAST_POINT_AFTER_START),
  ]);
});
