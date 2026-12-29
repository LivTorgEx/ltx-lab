import assert from "node:assert/strict";
import { test } from "node:test";
import type {
  AxisCreateRangeCallback,
  AxisTick,
  PaneOptions,
  YAxisOverride,
} from "klinecharts";

import {
  linearAxisRange,
  regularAxisName,
  regularAxisTemplate,
} from "./priceScale";
import {
  DEFAULT_AXIS_NAME,
  priceSeriesAxisName,
  syncPriceSeriesAxes,
  type PriceSeriesAxesChart,
  type PriceSeriesAxis,
  type PriceSeriesIndicator,
} from "./priceSeriesAxes";

const CANDLE = "candle_pane";
const MACD_PANE = "pane_macd";

/** act/usdt: 6 decimals of its own; Settings → Symbol → Precision 0.0001 labels with 4. */
const OWN_PRECISION = 6;
const LABEL_PRECISION = 4;

const keptRange: AxisCreateRangeCallback = ({ defaultRange }) => defaultRange;

function pane(id: string, order: number): PaneOptions {
  return {
    id,
    order,
    height: 100,
    minHeight: 30,
    dragEnabled: true,
    state: "normal",
  };
}

function axis(
  id: string,
  fields: Partial<PriceSeriesAxis> = {}
): PriceSeriesAxis {
  return {
    id,
    name: DEFAULT_AXIS_NAME,
    reverse: false,
    inside: false,
    position: "right",
    scrollZoomEnabled: true,
    gap: { top: 0.2, bottom: 0.1 },
    createRange: ({ defaultRange }) => defaultRange,
    ...fields,
  };
}

type PlacedIndicator = PriceSeriesIndicator & { paneId: string };

/** The chart's panes and axes; `overrideYAxis` records each override and keeps its fields. */
function fakeChart(
  panes: readonly PaneOptions[],
  axes: Map<string, PriceSeriesAxis[]>,
  indicators: readonly PlacedIndicator[],
  withoutWidget: ReadonlySet<string> = new Set()
) {
  const overrides: YAxisOverride[] = [];
  const chart: PriceSeriesAxesChart = {
    getPaneOptions: () => [...panes],
    getIndicators: (filter) =>
      indicators.filter((item) => item.paneId === filter?.paneId),
    getYAxes: ({ paneId, id }) =>
      (paneId === undefined ? [] : (axes.get(paneId) ?? [])).filter(
        (item) => id === undefined || item.id === id
      ),
    getDom: (paneId) => (withoutWidget.has(paneId) ? null : {}),
    overrideYAxis: (override) => {
      overrides.push(override);
      const list =
        override.paneId === undefined ? [] : axes.get(override.paneId);
      const index = list?.findIndex((item) => item.id === override.id) ?? -1;
      const current = list?.[index];
      if (list !== undefined && current !== undefined) {
        list[index] = {
          ...current,
          ...(override.name === undefined ? {} : { name: override.name }),
          ...(override.reverse === undefined
            ? {}
            : { reverse: override.reverse }),
        };
      }
    },
  };
  return { chart, overrides };
}

const options = (noScale: ReadonlySet<string> = new Set()) => ({
  pricePrecision: OWN_PRECISION,
  tickLabels: () => ({
    precision: LABEL_PRECISION,
    textSize: 12,
    format: (fixed: string) => fixed,
  }),
  isNoScaleAxis: (axisId: string) => noScale.has(axisId),
});

/** klinecharts' ticks of the MACD range: steps of 0.000005, written with 4 decimals. */
function macdDefaultTicks(): AxisTick[] {
  return [-0.00001, -0.000005, 0, 0.000005, 0.00001, 0.000015].map((value) => ({
    coord: 0,
    value: value.toFixed(6),
    text: value.toFixed(LABEL_PRECISION),
  }));
}

test("an axis takes the Regular template while it shows a price series, other templates stay", () => {
  const regular = regularAxisName(OWN_PRECISION);
  assert.equal(
    priceSeriesAxisName(DEFAULT_AXIS_NAME, true, OWN_PRECISION),
    regular
  );
  assert.equal(priceSeriesAxisName(regular, true, OWN_PRECISION), null);
  assert.equal(
    priceSeriesAxisName(regular, false, OWN_PRECISION),
    DEFAULT_AXIS_NAME
  );
  assert.equal(
    priceSeriesAxisName(DEFAULT_AXIS_NAME, false, OWN_PRECISION),
    null
  );
  // A compare's own scale keeps the compared symbol's template.
  assert.equal(
    priceSeriesAxisName("ltxCompareScale2", true, OWN_PRECISION),
    null
  );
});

test("a coarser Precision keeps MACD's pane fitted to its values, with one label per whole step", () => {
  const axes = new Map([
    [CANDLE, [axis("candle_axis")]],
    [
      MACD_PANE,
      [
        axis("macd_axis", {
          reverse: true,
          position: "left",
          gap: { top: 8, bottom: 4 },
          createRange: keptRange,
        }),
      ],
    ],
  ]);
  const { chart, overrides } = fakeChart(
    [pane(CANDLE, 0), pane(MACD_PANE, 1)],
    axes,
    [
      // An average on the price axis: that axis has its scale mode's template.
      { paneId: CANDLE, yAxisId: "candle_axis", series: "price", precision: 4 },
      {
        paneId: MACD_PANE,
        yAxisId: "macd_axis",
        series: "price",
        precision: 4,
      },
    ]
  );

  assert.deepEqual(syncPriceSeriesAxes(chart, options()), [MACD_PANE]);
  assert.equal(overrides.length, 1);
  const override = overrides[0];
  assert.ok(override !== undefined);
  // The smallest span is one 0.000001 step, under the 0.00002 the MACD values span, so
  // klinecharts does not widen the pane to 0.0008 (4 label steps on each side).
  assert.equal(override.name, regularAxisTemplate(OWN_PRECISION).name);
  assert.equal(
    regularAxisTemplate(OWN_PRECISION).minSpan?.(LABEL_PRECISION),
    0.000001
  );
  // Invert, placement, gaps, the range Auto off keeps and the widget stay.
  assert.equal(override.paneId, MACD_PANE);
  assert.equal(override.id, "macd_axis");
  assert.equal(override.reverse, true);
  assert.equal(override.position, "left");
  assert.deepEqual(override.gap, { top: 8, bottom: 4 });
  assert.equal(override.createRange, keptRange);
  assert.equal(override.needWidget, true);

  // klinecharts writes all six ticks as "0.0000"; only the whole step 0 stays, at its price.
  const range = linearAxisRange({ from: -0.000012, to: 0.000016 });
  const bounding = {
    width: 60,
    height: 200,
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
  };
  const ticks = override.createTicks?.({
    range,
    bounding,
    defaultTicks: macdDefaultTicks(),
  });
  // Inverted: 0 sits 0.000012 of 0.000028 from the top.
  assert.deepEqual(
    ticks?.map((tick) => [tick.text, tick.coord]),
    [["0.0000", 86]]
  );

  // Already on its template: nothing is overridden again.
  assert.deepEqual(syncPriceSeriesAxes(chart, options()), []);
  assert.equal(overrides.length, 1);
});

test("Default precision keeps klinecharts' MACD ticks", () => {
  const axes = new Map([
    [CANDLE, [axis("candle_axis")]],
    [MACD_PANE, [axis("macd_axis")]],
  ]);
  const { chart, overrides } = fakeChart(
    [pane(CANDLE, 0), pane(MACD_PANE, 1)],
    axes,
    [{ paneId: MACD_PANE, yAxisId: "macd_axis", series: "price", precision: 6 }]
  );
  syncPriceSeriesAxes(chart, options());
  const defaultTicks = [-0.00001, -0.000005, 0, 0.000005, 0.00001].map(
    (value) => ({ coord: 0, value: value.toFixed(6), text: value.toFixed(6) })
  );
  const ticks = overrides[0]?.createTicks?.({
    range: linearAxisRange({ from: -0.000012, to: 0.000016 }),
    bounding: { width: 60, height: 200, left: 0, right: 0, top: 0, bottom: 0 },
    defaultTicks,
  });
  assert.equal(ticks, defaultTicks);
});

test("a No-scale axis stays without a widget and a new scale keeps its own", () => {
  const axes = new Map([
    [
      CANDLE,
      [
        axis("candle_axis"),
        axis("new_left", { position: "left" }),
        axis("no_scale"),
      ],
    ],
  ]);
  const { chart, overrides } = fakeChart([pane(CANDLE, 0)], axes, [
    { paneId: CANDLE, yAxisId: "new_left", series: "price", precision: 4 },
    { paneId: CANDLE, yAxisId: "no_scale", series: "price", precision: 4 },
  ]);
  // Only a pane's first axis is fitted again by the Auto state.
  assert.deepEqual(
    syncPriceSeriesAxes(chart, options(new Set(["no_scale"]))),
    []
  );
  assert.deepEqual(
    overrides.map((item) => [
      item.id,
      item.name,
      item.needWidget,
      item.position,
    ]),
    [
      ["new_left", regularAxisName(OWN_PRECISION), true, "left"],
      ["no_scale", regularAxisName(OWN_PRECISION), false, "right"],
    ]
  );
});

test("an axis whose price series left goes back to klinecharts' own template and ticks", () => {
  const regular = regularAxisName(OWN_PRECISION);
  const axes = new Map([
    [CANDLE, [axis("candle_axis")]],
    [MACD_PANE, [axis("macd_axis", { name: regular }), axis("macd_new_right")]],
  ]);
  const { chart, overrides } = fakeChart(
    [pane(CANDLE, 0), pane(MACD_PANE, 1)],
    axes,
    // MACD pinned to a new right scale of its pane: the pane's own scale shows nothing and has
    // no widget.
    [
      {
        paneId: MACD_PANE,
        yAxisId: "macd_new_right",
        series: "price",
        precision: 4,
      },
    ],
    new Set([MACD_PANE])
  );
  assert.deepEqual(syncPriceSeriesAxes(chart, options()), [MACD_PANE]);
  assert.deepEqual(
    overrides.map((item) => [item.id, item.name, item.needWidget]),
    [
      ["macd_axis", DEFAULT_AXIS_NAME, false],
      ["macd_new_right", regular, true],
    ]
  );
  assert.equal(overrides[0]?.createTicks, undefined);
  assert.notEqual(overrides[1]?.createTicks, undefined);
});
