import assert from "node:assert/strict";
import { test } from "node:test";
import type { AxisRange, Coordinate, Point } from "klinecharts";

import {
  hitTest,
  seriesShapesAt,
  type HitLayers,
  type HitPane,
  type HitPoint,
  type HitTestChart,
  type HitTestIndicator,
  type SeriesShapes,
} from "./hitTest";

// The chart in the viewport: the candle pane, a volume pane under it and the time axis. Each
// pane's drawing area is 440 px wide; its price axis takes the 60 px on its right.
const CANDLE: HitPane = {
  paneId: "candle_pane",
  root: { left: 20, top: 40, width: 500, height: 300 },
  main: { left: 20, top: 40, width: 440, height: 300 },
};
const VOLUME: HitPane = {
  paneId: "volume_pane",
  root: { left: 20, top: 342, width: 500, height: 100 },
  main: { left: 20, top: 342, width: 440, height: 100 },
};
const TIME_AXIS = { left: 20, top: 444, width: 500, height: 28 };

const LAYERS: HitLayers = {
  drawing: null,
  series: [],
  panes: [CANDLE, VOLUME],
  timeAxis: TIME_AXIS,
};

/** A flat line at y 140 (viewport) across the candle pane. */
const LINE: SeriesShapes = {
  indicatorId: "ma",
  paneId: "candle_pane",
  shapes: [
    { kind: "segment", from: { x: 20, y: 140 }, to: { x: 460, y: 140 } },
  ],
};

test("a drawing under the pointer wins over a series there", () => {
  const point = { x: 100, y: 140 };
  assert.deepEqual(
    hitTest(point, {
      ...LAYERS,
      drawing: { kind: "stored", id: "trend" },
      series: [LINE],
    }),
    { kind: "drawing", drawing: { kind: "stored", id: "trend" } }
  );
  // A transient drawing (the forecast path) is a drawing too.
  assert.deepEqual(
    hitTest(point, {
      ...LAYERS,
      drawing: { kind: "transient", id: "forecast" },
      series: [LINE],
    }),
    { kind: "drawing", drawing: { kind: "transient", id: "forecast" } }
  );
});

test("a series within 2 px of its segment is hit, at 3 px the chart is", () => {
  const layers = { ...LAYERS, series: [LINE] };
  assert.deepEqual(hitTest({ x: 100, y: 141 }, layers), {
    kind: "series",
    indicatorId: "ma",
    paneId: "candle_pane",
  });
  assert.deepEqual(hitTest({ x: 100, y: 138.1 }, layers), {
    kind: "series",
    indicatorId: "ma",
    paneId: "candle_pane",
  });
  assert.deepEqual(hitTest({ x: 100, y: 143 }, layers), {
    kind: "chart",
    pane: CANDLE,
  });
  // Exactly 2 px is outside, as klinecharts' own line tolerance.
  assert.equal(hitTest({ x: 100, y: 142 }, layers)?.kind, "chart");
});

test("a series of another pane is not hit on this pane", () => {
  const volumeLine: SeriesShapes = {
    ...LINE,
    indicatorId: "vol_ma",
    paneId: "volume_pane",
  };
  assert.equal(
    hitTest({ x: 100, y: 140 }, { ...LAYERS, series: [volumeLine] })?.kind,
    "chart"
  );
});

test("off the drawing areas: the price axis of the pane, then the time axis", () => {
  assert.deepEqual(hitTest({ x: 480, y: 100 }, LAYERS), {
    kind: "price_axis",
    paneId: "candle_pane",
  });
  assert.deepEqual(hitTest({ x: 500, y: 400 }, LAYERS), {
    kind: "price_axis",
    paneId: "volume_pane",
  });
  // A drawing or a series never takes a right-click on the axis.
  assert.deepEqual(
    hitTest(
      { x: 480, y: 140 },
      {
        ...LAYERS,
        drawing: { kind: "stored", id: "trend" },
        series: [LINE],
      }
    ),
    { kind: "price_axis", paneId: "candle_pane" }
  );
  assert.deepEqual(hitTest({ x: 200, y: 460 }, LAYERS), { kind: "time_axis" });
});

test("the chart is hit last, and nothing between the panes", () => {
  assert.deepEqual(hitTest({ x: 200, y: 400 }, LAYERS), {
    kind: "chart",
    pane: VOLUME,
  });
  assert.equal(hitTest({ x: 200, y: 341 }, LAYERS), null);
  assert.equal(hitTest({ x: 200, y: 20 }, LAYERS), null);
  // Before the chart is laid out there is no time axis.
  assert.equal(
    hitTest({ x: 200, y: 460 }, { ...LAYERS, timeAxis: null }),
    null
  );
});

// ---------------------------------------------------------------------------------------------
// The series layer read from the chart
// ---------------------------------------------------------------------------------------------

/** Bars are 10 px wide; a value v is drawn at y = 200 - v in the drawing area. */
const BAR_PX = 10;

const RANGE: AxisRange = {
  from: 0,
  to: 200,
  range: 200,
  realFrom: 0,
  realTo: 200,
  realRange: 200,
  displayFrom: 0,
  displayTo: 200,
  displayRange: 200,
};

function pixelOf(point: Partial<Point>): Partial<Coordinate> {
  return {
    x: (point.dataIndex ?? 0) * BAR_PX + BAR_PX / 2,
    y: 200 - (point.value ?? 0),
  };
}

function fakeChart(indicators: readonly HitTestIndicator[]): HitTestChart {
  return {
    convertToPixel: (points) =>
      Array.isArray(points) ? points.map(pixelOf) : pixelOf(points),
    convertFromPixel: (coordinates) =>
      coordinates.map(({ x }) => ({
        dataIndex: Math.floor((x ?? 0) / BAR_PX),
      })),
    getIndicators: (filter) =>
      indicators.filter(
        ({ paneId }) => filter?.paneId === undefined || paneId === filter.paneId
      ),
    getBarSpace: () => ({ gapBar: 8 }),
    getYAxes: () => [{ id: "normal", getRange: () => RANGE }],
  };
}

/** A line indicator of `values`, one per bar. */
function lineIndicator(
  id: string,
  values: readonly number[],
  extra: Partial<HitTestIndicator> = {}
): HitTestIndicator {
  return {
    id,
    name: "MA",
    paneId: "candle_pane",
    yAxisId: "normal",
    visible: true,
    zLevel: 0,
    result: values.map((ma) => ({ ma })),
    figures: [{ key: "ma", type: "line" }],
    ...extra,
  };
}

const FLAT = [60, 60, 60, 60, 60, 60, 60, 60];
const ALL = () => true;

/** The viewport point at bar `index` of the candle pane, `dy` px under the value 60. */
function onBar(index: number, dy: number): HitPoint {
  return {
    x: CANDLE.main.left + index * BAR_PX + BAR_PX / 2,
    y: CANDLE.main.top + (200 - 60) + dy,
  };
}

test("a right-click near an indicator line hits it; 3 px away it does not", () => {
  const chart = fakeChart([lineIndicator("ma", FLAT)]);
  const near = onBar(4, 1);
  const series = seriesShapesAt(chart, CANDLE, near, ALL);
  assert.deepEqual(hitTest(near, { ...LAYERS, series }), {
    kind: "series",
    indicatorId: "ma",
    paneId: "candle_pane",
  });
  const far = onBar(4, 3);
  assert.equal(
    hitTest(far, {
      ...LAYERS,
      series: seriesShapesAt(chart, CANDLE, far, ALL),
    })?.kind,
    "chart"
  );
});

test("a sloped line is hit along its segment between two bars", () => {
  // 40 at bar 2, 80 at bar 3: halfway the line is at 60.
  const chart = fakeChart([lineIndicator("ma", [40, 40, 40, 80, 80])]);
  const point = {
    x: CANDLE.main.left + 2 * BAR_PX + BAR_PX,
    y: CANDLE.main.top + 140,
  };
  const series = seriesShapesAt(chart, CANDLE, point, ALL);
  assert.equal(hitTest(point, { ...LAYERS, series })?.kind, "series");
  // The distance is to the segment, not straight down: 4 px under a steep line is under 1 px
  // from it, 12 px under it nearly 3 px.
  assert.equal(
    hitTest({ ...point, y: point.y + 4 }, { ...LAYERS, series })?.kind,
    "series"
  );
  assert.equal(
    hitTest({ ...point, y: point.y + 12 }, { ...LAYERS, series })?.kind,
    "chart"
  );
});

test("hidden indicators and indicators without a series menu are not hit", () => {
  const point = onBar(3, 0);
  const hidden = fakeChart([lineIndicator("ma", FLAT, { visible: false })]);
  assert.deepEqual(seriesShapesAt(hidden, CANDLE, point, ALL), []);

  const compare = fakeChart([lineIndicator("compare", FLAT)]);
  assert.deepEqual(
    seriesShapesAt(compare, CANDLE, point, ({ id }) => id !== "compare"),
    []
  );
});

test("of two lines on each other the topmost is hit: higher visual order, then the later one", () => {
  const point = onBar(5, 0);
  const byOrder = fakeChart([
    lineIndicator("front", FLAT, { zLevel: 2 }),
    lineIndicator("back", FLAT, { zLevel: 1 }),
  ]);
  const hit = hitTest(point, {
    ...LAYERS,
    series: seriesShapesAt(byOrder, CANDLE, point, ALL),
  });
  assert.equal(hit?.kind === "series" ? hit.indicatorId : null, "front");

  const sameOrder = fakeChart([
    lineIndicator("first", FLAT),
    lineIndicator("second", FLAT),
  ]);
  const later = hitTest(point, {
    ...LAYERS,
    series: seriesShapesAt(sameOrder, CANDLE, point, ALL),
  });
  assert.equal(later?.kind === "series" ? later.indicatorId : null, "second");
});

test("a histogram bar is hit inside it, down to the axis base", () => {
  const volume: HitTestIndicator = {
    id: "vol",
    name: "VOL",
    paneId: "volume_pane",
    yAxisId: "normal",
    visible: true,
    zLevel: 0,
    result: [{ volume: 150 }, { volume: 150 }, { volume: 150 }],
    figures: [{ key: "volume", type: "bar" }],
  };
  const chart = fakeChart([volume]);
  // Bar 1 spans x 10..20 (8 px wide around 15) and y 50..200 of the pane's drawing area.
  const inside = { x: VOLUME.main.left + 15, y: VOLUME.main.top + 90 };
  const hit = hitTest(inside, {
    ...LAYERS,
    series: seriesShapesAt(chart, VOLUME, inside, ALL),
  });
  assert.deepEqual(hit, {
    kind: "series",
    indicatorId: "vol",
    paneId: "volume_pane",
  });
  // Above the bar's top by 3 px: the chart.
  const above = { x: VOLUME.main.left + 15, y: VOLUME.main.top + 47 };
  assert.equal(
    hitTest(above, {
      ...LAYERS,
      series: seriesShapesAt(chart, VOLUME, above, ALL),
    })?.kind,
    "chart"
  );
});

test("text figures and missing values draw nothing to hit", () => {
  const point = onBar(2, 0);
  const text = fakeChart([
    {
      ...lineIndicator("labels", FLAT),
      figures: [{ key: "ma", type: "text" }],
    },
  ]);
  assert.deepEqual(seriesShapesAt(text, CANDLE, point, ALL), []);

  // No value at bars 1-3 (the indicator's warm-up): no segment around bar 2.
  const warmUp = fakeChart([
    {
      ...lineIndicator("ma", FLAT),
      result: [{ ma: 60 }, {}, {}, {}, { ma: 60 }],
    },
  ]);
  assert.deepEqual(seriesShapesAt(warmUp, CANDLE, point, ALL), []);
});
