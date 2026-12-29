import assert from "node:assert/strict";
import { test } from "node:test";

import { DEFAULT_CHART_TYPE_STYLES } from "../display/chartTypeSettings";
import type { ChartFootprintTypeStyle } from "../types/client/chart";
import {
  FOOTPRINT_BAR_SPACE,
  addFootprintTrade,
  footprintBar,
  footprintGeometry,
  footprintIntrabarRequest,
  footprintLevels,
  footprintRowHeight,
  footprintShade,
  footprintTradeVolumes,
  intrabarVolume,
  type FootprintBar,
  type FootprintTradeLadder,
  type FootprintVolume,
} from "./footprint";
import type { IntrabarFrame } from "./lowerTimeframes";

const T0 = Date.UTC(2026, 11, 21, 10);
const HOUR_MS = 3_600_000;

const STYLE: ChartFootprintTypeStyle = {
  ...DEFAULT_CHART_TYPE_STYLES.volume_footprint,
  rowSize: { kind: "ticks", ticksPerRow: 1 },
  imbalance: { visible: true, percent: 300 },
  stackedLevels: { visible: true, count: 3 },
  unfinishedAuction: true,
};

const BAR = { timestamp: T0, open: 100, high: 104, low: 100, close: 103 };

/** Trades at single prices: [price, buy, sell]. */
function atPrices(levels: [number, number, number][]): FootprintVolume[] {
  return levels.map(([price, buy, sell]) => ({
    low: price,
    high: price,
    buy,
    sell,
  }));
}

// Rows 100 … 104 (one tick each), bottom up: buy / sell.
const LADDER = atPrices([
  [100, 5, 20],
  [101, 10, 8],
  [102, 40, 12],
  [103, 50, 9],
  [104, 30, 4],
]);

function footprint(
  volumes: readonly FootprintVolume[] = LADDER,
  style: ChartFootprintTypeStyle = STYLE
): FootprintBar {
  const result = footprintBar(BAR, volumes, 1, style, "intrabar");
  assert.notEqual(result, null);
  return result ?? assert.fail("no footprint");
}

test("manual rows are ticks per row times the tick size", () => {
  assert.equal(
    footprintRowHeight({ kind: "ticks", ticksPerRow: 100 }, [], 0.01),
    1
  );
  assert.equal(
    footprintRowHeight({ kind: "ticks", ticksPerRow: 4 }, [], null),
    null
  );
});

test("auto rows are 0.2 × ATR in whole ticks", () => {
  // Every bar spans 10 with the close in the middle: ATR 10.
  const bars = Array.from({ length: 30 }, () => ({
    high: 110,
    low: 100,
    close: 105,
  }));
  assert.equal(
    footprintRowHeight({ kind: "auto", atrLength: 14 }, bars, 0.5),
    2
  );
  // A tick larger than 0.2 × ATR: one tick.
  assert.equal(footprintRowHeight({ kind: "auto", atrLength: 14 }, bars, 5), 5);
  assert.equal(
    footprintRowHeight({ kind: "auto", atrLength: 14 }, [], 0.5),
    null
  );
});

test("rows hold the taker buy and sell volume of each price", () => {
  const bar = footprint();
  assert.deepEqual(
    bar.cells.map(({ low, high, buy, sell }) => [low, high, buy, sell]),
    [
      [100, 101, 5, 20],
      [101, 102, 10, 8],
      [102, 103, 40, 12],
      [103, 104, 50, 9],
      [104, 105, 30, 4],
    ]
  );
  assert.equal(bar.buy, 135);
  assert.equal(bar.sell, 53);
  assert.equal(bar.delta, 82);
  assert.equal(bar.total, 188);
});

test("an intrabar's volume is spread over the rows its range covers", () => {
  const bar = footprintBar(
    { timestamp: T0, open: 100, high: 102, low: 100, close: 101 },
    [intrabarVolume({ low: 100, high: 102, buy: 10, sell: -4 })],
    1,
    STYLE,
    "intrabar"
  );
  assert.deepEqual(
    bar?.cells.map(({ buy, sell }) => [buy, sell]),
    [
      [5, 2],
      [5, 2],
      [0, 0],
    ]
  );
});

test("the POC is the row with the largest volume and the value area holds 70 %", () => {
  const bar = footprint();
  // Totals 25, 18, 52, 59, 34 of 188: POC 103; 59 + 52 = 111 fits 131.6, + 34 does not.
  assert.equal(bar.poc, 3);
  assert.deepEqual(bar.valueArea, { low: 102, high: 104 });
  assert.deepEqual(
    bar.cells.map(({ inValueArea }) => inValueArea),
    [false, false, true, true, false]
  );
});

test("imbalances compare diagonally at 300 %", () => {
  const bar = footprint();
  // Buy at a row against sell one row below: 40 > 3 × 8, 50 > 3 × 12, 30 > 3 × 9.
  assert.deepEqual(
    bar.cells.map(({ buyImbalance }) => buyImbalance),
    [false, false, true, true, true]
  );
  // Sell at a row against buy one row above: none is over 300 %.
  assert.deepEqual(
    bar.cells.map(({ sellImbalance }) => sellImbalance),
    [false, false, false, false, false]
  );
});

test("imbalances need the minimal volume and skip zero pairs when asked", () => {
  const volumes = atPrices([
    [100, 0, 9],
    [101, 5, 1],
    [102, 1, 0],
  ]);
  // 5 > 3 × 9? no; 1 > 3 × 1? no. Sell 9 > 3 × 5? no.
  assert.deepEqual(
    footprint(volumes)
      .cells.slice(0, 3)
      .map(({ buyImbalance, sellImbalance }) => [buyImbalance, sellImbalance]),
    [
      [false, false],
      [false, false],
      [false, false],
    ]
  );
  const zeros = atPrices([
    [100, 2, 0],
    [101, 4, 0],
  ]);
  assert.equal(footprint(zeros).cells[1]?.buyImbalance, true);
  assert.equal(
    footprint(zeros, { ...STYLE, ignoreZeros: true }).cells[1]?.buyImbalance,
    false
  );
  assert.equal(
    footprint(zeros, { ...STYLE, minimalVolume: 4 }).cells[1]?.buyImbalance,
    false
  );
});

test("three consecutive imbalances on one side are a stacked level", () => {
  assert.deepEqual(footprint().stacked, [{ side: "buy", low: 102, high: 105 }]);
  const two = footprint(LADDER, {
    ...STYLE,
    stackedLevels: { visible: true, count: 4 },
  });
  assert.deepEqual(two.stacked, []);
});

test("sell volume at the high and buy volume at the low are unfinished auctions", () => {
  const bar = footprint();
  assert.equal(bar.unfinishedHigh, true);
  assert.equal(bar.unfinishedLow, true);
  const finished = footprint(
    atPrices([
      [100, 0, 3],
      [101, 2, 2],
      [102, 4, 0],
    ])
  );
  assert.equal(finished.unfinishedHigh, false);
  assert.equal(finished.unfinishedLow, false);
});

test("gradient bands split each side's range in quarters", () => {
  assert.equal(footprintShade(0, 0, 100), 0);
  assert.equal(footprintShade(30, 0, 100), 1);
  assert.equal(footprintShade(50, 0, 100), 2);
  assert.equal(footprintShade(100, 0, 100), 3);
  // Buy 5, 10, 40, 50, 30 between 5 and 50.
  assert.deepEqual(
    footprint().cells.map(({ buyShade }) => buyShade),
    [0, 0, 3, 3, 2]
  );
});

test("live trades fill each price exactly by the taker side", () => {
  const ladders = new Map<number, FootprintTradeLadder>();
  addFootprintTrade(ladders, T0, 100.5, 2, true);
  addFootprintTrade(ladders, T0, 100.5, 1, false);
  addFootprintTrade(ladders, T0, 101.25, 3, true);
  addFootprintTrade(ladders, T0 + HOUR_MS, 101, 7, false);
  const ladder = ladders.get(T0) ?? new Map();
  assert.deepEqual(footprintTradeVolumes(ladder), [
    { low: 100.5, high: 100.5, buy: 2, sell: 1 },
    { low: 101.25, high: 101.25, buy: 3, sell: 0 },
  ]);
  const bar = footprintBar(
    { timestamp: T0, open: 100.5, high: 101.25, low: 100.5, close: 101.25 },
    footprintTradeVolumes(ladder),
    0.25,
    STYLE,
    "ticks"
  );
  assert.equal(bar?.source, "ticks");
  assert.deepEqual(
    bar?.cells.map(({ low, buy, sell }) => [low, buy, sell]),
    [
      [100.5, 2, 1],
      [100.75, 0, 0],
      [101, 0, 0],
      [101.25, 3, 0],
    ]
  );
  assert.equal(ladders.get(T0 + HOUR_MS)?.get(101)?.sell, 7);
});

test("stacked levels and unfinished auctions extend until a later bar crosses them", () => {
  const first = footprint();
  const bars = [
    BAR,
    { timestamp: T0 + HOUR_MS, high: 108, low: 106 },
    { timestamp: T0 + 2 * HOUR_MS, high: 107, low: 103.5 },
    { timestamp: T0 + 3 * HOUR_MS, high: 99, low: 98 },
  ];
  const levels = footprintLevels(bars, new Map([[T0, first]]), STYLE);
  assert.deepEqual(
    levels.map(({ kind, to, low, high }) => ({ kind, to, low, high })),
    [
      { kind: "stacked_buy", to: T0 + 2 * HOUR_MS, low: 102, high: 105 },
      { kind: "unfinished_high", to: T0 + 2 * HOUR_MS, low: 104, high: 104 },
      { kind: "unfinished_low", to: null, low: 100, high: 100 },
    ]
  );
  assert.deepEqual(
    footprintLevels(bars, new Map([[T0, first]]), {
      stackedLevels: { visible: false, count: 3 },
      unfinishedAuction: false,
    }),
    []
  );
});

function frame(gapBar: number): IntrabarFrame {
  return {
    bars: [{ x: 100, index: 0, volume: 188, ...BAR }],
    gapBar,
    halfGapBar: gapBar / 2,
    width: 400,
    height: 400,
    toY: (price) => (110 - price) * 20,
    timeToX: () => 100,
    formatPrice: (price) => price.toFixed(2),
  };
}

test("the cells view prints each side's volume; the compact view draws a candle", () => {
  const bars = new Map([[T0, footprint()]]);
  const texts = footprintGeometry(
    frame(120),
    bars,
    [],
    STYLE,
    STYLE.pocColor
  ).flatMap((shape) => (shape.kind === "text" ? [shape.text] : []));
  for (const value of [
    "5",
    "20",
    "10",
    "8",
    "40",
    "12",
    "50",
    "9",
    "30",
    "4",
  ]) {
    assert.ok(texts.includes(value), `cell value ${value}`);
  }
  const compact = footprintGeometry(
    frame(FOOTPRINT_BAR_SPACE.cells - 1),
    bars,
    [],
    STYLE,
    STYLE.pocColor
  );
  assert.equal(
    compact.some((shape) => shape.kind === "text"),
    false
  );
  assert.ok(compact.some((shape) => shape.kind === "rect"));
});

test("the footprint loads the documented intrabars over the window", () => {
  const bars = Array.from({ length: 10 }, (_, index) => ({
    timestamp: T0 + index * HOUR_MS,
    open: 1,
    high: 1,
    low: 1,
    close: 1,
  }));
  assert.deepEqual(
    footprintIntrabarRequest(
      { timeframe: 3_600, bars, from: 6, to: 8, end: T0 + 10 * HOUR_MS },
      [60, 3_600]
    ),
    { timeframes: [60, 3_600], from: T0 + 4 * HOUR_MS, to: T0 + 10 * HOUR_MS }
  );
});
