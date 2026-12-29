import assert from "node:assert/strict";
import { test } from "node:test";

import { DRAWING_DEFAULTS } from "../drawingDefaults";
import type { DrawingPrimitive } from "../figures";
import type { VolumeProfileProperties } from "../types";
import {
  anchoredVwapPrimitives,
  anchoredVwapSeries,
  lowerTimeframeFor,
  profileBars,
  profileLayout,
  profileUpBarRule,
  volumeProfileOf,
  volumeProfilePrimitives,
  volumeProfileRange,
  type VolumeToolBar,
} from "./volumeTools";

const SECOND = 1;
const MINUTE = 60;
const HOUR = 3_600;
const DAY = 86_400;
const MS = 1_000;
const T0 = Date.UTC(2026, 0, 5, 0, 0);

function range(seconds: number) {
  return { from: T0, to: T0 + seconds * MS };
}

// ---------------------------------------------------------------------------------------------
// Lower timeframe (TradingView docs): 1, 5, 15, 30, 60, 240 min, 1D until the range has
// under 5 000 bars
// ---------------------------------------------------------------------------------------------

test("the lower timeframe is the first of the sequence with fewer than 5 000 bars in the range", () => {
  const all: readonly number[] = [];
  assert.equal(
    lowerTimeframeFor({
      ...range(3 * DAY),
      chartTimeframe: HOUR,
      supported: all,
    }),
    MINUTE
  );
  assert.equal(
    lowerTimeframeFor({
      ...range(5 * DAY),
      chartTimeframe: HOUR,
      supported: all,
    }),
    5 * MINUTE
  );
  assert.equal(
    lowerTimeframeFor({
      ...range(400 * DAY),
      chartTimeframe: DAY,
      supported: all,
    }),
    4 * HOUR
  );
  // A range too long for every timeframe takes the longest one, 1D.
  assert.equal(
    lowerTimeframeFor({
      ...range(40 * 365 * DAY),
      chartTimeframe: DAY,
      supported: all,
    }),
    DAY
  );
});

test("timeframes the symbol lacks are skipped; without any of them the chart's bars are used", () => {
  const supported = [5 * MINUTE, HOUR, DAY];
  assert.equal(
    lowerTimeframeFor({ ...range(2 * DAY), chartTimeframe: HOUR, supported }),
    5 * MINUTE
  );
  // 5 min has 8 640 bars in 30 days; 15 and 30 min are missing: 1 h.
  assert.equal(
    lowerTimeframeFor({ ...range(30 * DAY), chartTimeframe: HOUR, supported }),
    HOUR
  );
  assert.equal(
    lowerTimeframeFor({
      ...range(2 * DAY),
      chartTimeframe: 2 * HOUR,
      supported: [7_200],
    }),
    2 * HOUR
  );
});

test("a range of at most 5 minutes reads 1 min bars: the chart reads no seconds bars", () => {
  assert.equal(
    lowerTimeframeFor({
      ...range(5 * MINUTE),
      chartTimeframe: MINUTE,
      supported: [],
    }),
    MINUTE
  );
  assert.equal(
    lowerTimeframeFor({
      ...range(4 * MINUTE),
      chartTimeframe: MINUTE,
      supported: [SECOND, 5 * SECOND, MINUTE],
    }),
    MINUTE
  );
});

test("a fixed range covers its border bars; an anchored profile runs to the end of the data", () => {
  const points = [
    { timestamp: T0 + 10 * MINUTE * MS, value: 1 },
    { timestamp: T0, value: 2 },
  ];
  assert.deepEqual(
    volumeProfileRange(
      "fixedRangeVolumeProfile",
      points,
      MINUTE * MS,
      T0 + DAY * MS
    ),
    { from: T0, to: T0 + 11 * MINUTE * MS }
  );
  assert.deepEqual(
    volumeProfileRange(
      "anchoredVolumeProfile",
      points,
      MINUTE * MS,
      T0 + HOUR * MS
    ),
    { from: T0 + 10 * MINUTE * MS, to: T0 + HOUR * MS }
  );
  assert.equal(
    volumeProfileRange("anchoredVolumeProfile", points, MINUTE * MS, T0),
    null
  );
  assert.equal(
    volumeProfileRange(
      "fixedRangeVolumeProfile",
      points.slice(0, 1),
      MINUTE * MS,
      T0
    ),
    null
  );
});

function minuteBar(minute: number, volume = 1): VolumeToolBar {
  return {
    timestamp: T0 + minute * MINUTE * MS,
    open: 10,
    high: 11,
    low: 9,
    close: 10.5,
    volume,
  };
}

test("a profile reads the lower bars where they cover the range and the chart's bars elsewhere", () => {
  const chartBars = Array.from({ length: 10 }, (_, minute) =>
    minuteBar(minute)
  );
  const lower = Array.from({ length: 8 }, (_, index) => ({
    ...minuteBar(2),
    timestamp: T0 + (2 * MINUTE + index * 30) * MS,
  }));
  const bars = profileBars(
    chartBars,
    {
      timeframe: 30,
      from: T0 + 2 * MINUTE * MS,
      to: T0 + 6 * MINUTE * MS,
      bars: lower,
    },
    { from: T0, to: T0 + 10 * MINUTE * MS }
  );
  assert.deepEqual(
    bars.map(({ timestamp }) => (timestamp - T0) / MS),
    [0, 60, 120, 150, 180, 210, 240, 270, 300, 330, 360, 420, 480, 540]
  );
  assert.equal(
    profileBars(chartBars, null, { from: T0, to: T0 + 3 * MINUTE * MS }).length,
    3
  );
});

test("a fixed range over one bar counts close = open as down volume; otherwise as up", () => {
  assert.equal(
    profileUpBarRule("fixedRangeVolumeProfile", 1),
    "closeAboveOpen"
  );
  assert.equal(
    profileUpBarRule("fixedRangeVolumeProfile", 2),
    "closeAtOrAboveOpen"
  );
  assert.equal(
    profileUpBarRule("anchoredVolumeProfile", 1),
    "closeAtOrAboveOpen"
  );
});

test("ticks per row needs the symbol's tick; without it the profile takes rows", () => {
  const inputs = {
    ...DRAWING_DEFAULTS.volumeProfile("fixedRangeVolumeProfile").inputs,
    rowsLayout: "ticksPerRow" as const,
    rowSize: 4,
  };
  assert.deepEqual(profileLayout(inputs, 0.5), {
    kind: "ticksPerRow",
    ticks: 4,
  });
  assert.deepEqual(profileLayout(inputs, null), {
    kind: "numberOfRows",
    rows: 24,
  });
});

// ---------------------------------------------------------------------------------------------
// Volume profile rows and figures
// ---------------------------------------------------------------------------------------------

const PROFILE_BARS: VolumeToolBar[] = [
  { timestamp: T0, open: 10, high: 12, low: 10, close: 12, volume: 100 },
  {
    timestamp: T0 + MINUTE * MS,
    open: 12,
    high: 12,
    low: 11,
    close: 11,
    volume: 50,
  },
];

function profileProperties(
  change: Partial<VolumeProfileProperties["inputs"]> = {},
  style: Partial<VolumeProfileProperties["style"]> = {}
): VolumeProfileProperties {
  const defaults = DRAWING_DEFAULTS.volumeProfile("fixedRangeVolumeProfile");
  return {
    inputs: { ...defaults.inputs, rowSize: 2, ...change },
    style: { ...defaults.style, ...style },
  };
}

function polygonXs(
  primitives: readonly DrawingPrimitive[],
  key: string
): number[] {
  const item = primitives.find((primitive) => primitive.key === key);
  assert.ok(item?.kind === "polygon", key);
  return [item.points[0]?.x ?? NaN, item.points[1]?.x ?? NaN];
}

test("the profile spreads each bar over its rows, finds the POC and the value area", () => {
  const profile = volumeProfileOf(
    PROFILE_BARS,
    profileProperties().inputs,
    null,
    "closeAtOrAboveOpen"
  );
  assert.ok(profile !== null);
  assert.deepEqual(
    profile.rows.map(({ up, down }) => [up, down]),
    [
      [50, 0],
      [50, 50],
    ]
  );
  assert.equal(profile.poc, 1);
  assert.deepEqual(
    profile.valueArea && [profile.valueArea.low, profile.valueArea.high],
    [1, 1]
  );
  assert.equal(
    volumeProfileOf([], profileProperties().inputs, null, "closeAboveOpen"),
    null
  );
});

test("the histogram grows from the placement side, its longest row at the width percent", () => {
  const profile = volumeProfileOf(
    PROFILE_BARS,
    profileProperties().inputs,
    null,
    "closeAtOrAboveOpen"
  );
  assert.ok(profile !== null);
  const draw = (properties: VolumeProfileProperties) =>
    volumeProfilePrimitives({
      properties,
      profile,
      left: 100,
      right: 300,
      toY: (price) => 1000 - 10 * price,
      paneWidth: 800,
    });
  const right = draw(profileProperties());
  assert.deepEqual(polygonXs(right, "row:1:up"), [270, 300]);
  assert.deepEqual(polygonXs(right, "row:1:down"), [240, 270]);
  assert.deepEqual(polygonXs(right, "row:0:up"), [270, 300]);
  const valueAreaRow = right.find(({ key }) => key === "row:1:up");
  const outside = right.find(({ key }) => key === "row:0:up");
  assert.ok(valueAreaRow?.kind === "polygon" && outside?.kind === "polygon");
  assert.deepEqual(
    valueAreaRow.fill?.color,
    profileProperties().style.valueAreaUpColor
  );
  assert.deepEqual(outside.fill?.color, profileProperties().style.upColor);
  const left = draw(profileProperties({}, { placement: "left" }));
  assert.deepEqual(polygonXs(left, "row:1:up"), [100, 130]);
  // The POC line runs at the middle of its row, to the pane's edge with Extend right.
  const poc = right.find(({ key }) => key === "poc");
  assert.ok(poc?.kind === "segment");
  assert.deepEqual(
    [poc.from, poc.to],
    [
      { x: 100, y: 885 },
      { x: 300, y: 885 },
    ]
  );
  const extended = draw(profileProperties({ extendRight: true })).find(
    ({ key }) => key === "poc"
  );
  assert.ok(extended?.kind === "segment");
  assert.equal(extended.to.x, 800);
});

test("the delta histogram draws one bar per row coloured by the larger side", () => {
  const profile = volumeProfileOf(
    PROFILE_BARS,
    profileProperties().inputs,
    null,
    "closeAtOrAboveOpen"
  );
  assert.ok(profile !== null);
  const primitives = volumeProfilePrimitives({
    properties: profileProperties({ volume: "delta" }),
    profile,
    left: 100,
    right: 300,
    toY: (price) => price,
    paneWidth: 800,
  });
  // Row 0 has 50 more up than down; row 1 none.
  assert.deepEqual(polygonXs(primitives, "row:0"), [240, 300]);
  assert.equal(
    primitives.find(({ key }) => key === "row:1"),
    undefined
  );
});

// ---------------------------------------------------------------------------------------------
// Anchored VWAP
// ---------------------------------------------------------------------------------------------

const VWAP_BARS: VolumeToolBar[] = [
  { timestamp: T0, open: 1, high: 50, low: 40, close: 45, volume: 9 },
  { timestamp: T0 + MS, open: 10, high: 12, low: 10, close: 11, volume: 0 },
  { timestamp: T0 + 2 * MS, open: 10, high: 12, low: 10, close: 11, volume: 1 },
  { timestamp: T0 + 3 * MS, open: 12, high: 14, low: 12, close: 13, volume: 3 },
];

test("the anchored VWAP starts at the anchor bar and weights the source by volume", () => {
  const series = anchoredVwapSeries(
    VWAP_BARS,
    T0 + MS,
    DRAWING_DEFAULTS.anchoredVwap().inputs
  );
  // The anchor bar has no volume yet: no VWAP until the next one.
  assert.deepEqual(
    series.map(({ timestamp }) => timestamp - T0),
    [2 * MS, 3 * MS]
  );
  const last = series[1];
  assert.ok(last !== undefined);
  assert.equal(last.vwap, 12.5);
  assert.equal(last.bands.length, 1);
  assert.ok(
    Math.abs((last.bands[0]?.upper ?? 0) - (12.5 + Math.sqrt(0.75))) < 1e-9
  );
  const percent = anchoredVwapSeries(VWAP_BARS, T0 + MS, {
    ...DRAWING_DEFAULTS.anchoredVwap().inputs,
    bandsMode: "percentage",
    bands: [
      { enabled: true, multiplier: 2 },
      { enabled: true, multiplier: 1 },
    ],
  });
  assert.deepEqual(
    percent[1]?.bands.map(({ upper }) => Math.round(upper * 1000) / 1000),
    [12.75, 12.625]
  );
});

test("the anchored VWAP draws its line, the bands that are on and the area of the first band", () => {
  const properties = DRAWING_DEFAULTS.anchoredVwap();
  const series = anchoredVwapSeries(VWAP_BARS, T0, properties.inputs);
  const keys = anchoredVwapPrimitives(
    series,
    properties,
    (timestamp) => timestamp - T0,
    (price) => price
  ).map(({ key }) => key);
  assert.deepEqual(keys, ["area", "band:0:upper", "band:0:lower", "vwap"]);
  const noBands = anchoredVwapPrimitives(
    anchoredVwapSeries(VWAP_BARS, T0, {
      ...properties.inputs,
      bands: properties.inputs.bands.map((band) => ({
        ...band,
        enabled: false,
      })),
    }),
    properties,
    (timestamp) => timestamp - T0,
    (price) => price
  ).map(({ key }) => key);
  assert.deepEqual(noBands, ["vwap"]);
});
