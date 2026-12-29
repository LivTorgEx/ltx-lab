import assert from "node:assert/strict";
import { test } from "node:test";
import type { AxisRange, AxisTick, KLineData } from "klinecharts";

import {
  INDEXED_AXIS,
  INDEXED_AXIS_NAME,
  LOG_AXIS,
  LOG_MIN_SPAN,
  LOG_TICK_EDGE,
  LOG_TICK_SPACING,
  barsOnScreen,
  effectivePriceScale,
  firstVisibleClose,
  formatIndexedTick,
  indexedAxisRange,
  indexedPrice,
  indexedValue,
  linearAxisRange,
  logAxisFloor,
  logAxisRange,
  logAxisRangeFromReal,
  logAxisTicks,
  logValueToPixel,
  minPositivePrice,
  priceScaleAxisName,
  priceStepTicks,
  regularAxisTemplate,
  togglePriceScale,
  visibleBars,
  type PriceTickLabels,
} from "./priceScale";

const toReal = LOG_AXIS.valueToRealValue;
const toValue = LOG_AXIS.realValueToValue;
const toDisplay = LOG_AXIS.realValueToDisplayValue;
const displayToReal = LOG_AXIS.displayValueToRealValue;

function near(actual: number, expected: number, relative = 1e-12) {
  assert.ok(
    Math.abs(actual - expected) <= Math.abs(expected) * relative,
    `${actual} is not ${expected}`
  );
}

/** klinecharts 10.1.0 `YAxisImp.createRangeImp` after `createRange`: min span, then gaps. */
function axisRange(dataFrom: number, dataTo: number): AxisRange {
  const range = logAxisRange({ from: dataFrom, to: dataTo }, () => null);
  let { realFrom, realTo } = range;
  const minSpan = LOG_AXIS.minSpan();
  if (realFrom === realTo || range.realRange < minSpan) {
    realFrom -= 4 * minSpan;
    realTo += 4 * minSpan;
  }
  const realRange = realTo - realFrom;
  realFrom -= realRange * 0.1;
  realTo += realRange * 0.2;
  const from = toValue(realFrom, { range });
  const to = toValue(realTo, { range });
  const displayFrom = toDisplay(realFrom, { range });
  const displayTo = toDisplay(realTo, { range });
  return {
    from,
    to,
    range: to - from,
    realFrom,
    realTo,
    realRange: realTo - realFrom,
    displayFrom,
    displayTo,
    displayRange: displayTo - displayFrom,
  };
}

/** klinecharts 10.1.0 `Event._zoomYAxis`: a y-axis drag scales the linear value range. */
function zoomYAxis(previous: AxisRange, scaleFactor: number): AxisRange {
  const newRange = previous.range * scaleFactor;
  const difRange = (newRange - previous.range) / 2;
  return rangeFromValues(
    previous,
    previous.from - difRange,
    previous.to + difRange
  );
}

/** klinecharts 10.1.0 `Event._processMainScrollingEvent`: a pan shifts the value range. */
function panYAxis(previous: AxisRange, heights: number): AxisRange {
  const difRange = previous.range * heights;
  return rangeFromValues(
    previous,
    previous.from + difRange,
    previous.to + difRange
  );
}

function rangeFromValues(
  previous: AxisRange,
  from: number,
  to: number
): AxisRange {
  const realFrom = toReal(from, { range: previous });
  const realTo = toReal(to, { range: previous });
  const displayFrom = toDisplay(realFrom, { range: previous });
  const displayTo = toDisplay(realTo, { range: previous });
  return {
    from,
    to,
    range: to - from,
    realFrom,
    realTo,
    realRange: realTo - realFrom,
    displayFrom,
    displayTo,
    displayRange: displayTo - displayFrom,
  };
}

/** klinecharts 10.1.0 `YAxisImp.convertFromPixel` (not reversed). */
function priceAtPixel(range: AxisRange, pixel: number, height: number) {
  const real = (1 - pixel / height) * range.realRange + range.realFrom;
  return toValue(real, { range });
}

function texts(ticks: readonly AxisTick[]): string[] {
  return ticks.map((tick) => tick.text);
}

function assertTickLayout(
  ticks: readonly AxisTick[],
  range: AxisRange,
  height: number
) {
  assert.ok(ticks.length >= 2, "at least two ticks");
  ticks.forEach((tick, index) => {
    assert.equal(typeof tick.value, "number");
    const value = Number(tick.value);
    assert.ok(value > 0 && Number.isFinite(value));
    assert.equal(tick.coord, logValueToPixel(value, range, height));
    assert.ok(tick.coord >= LOG_TICK_EDGE - 1, "clear of the top edge");
    assert.ok(tick.coord <= height - LOG_TICK_EDGE + 1, "clear of the bottom");
    const previous = ticks[index - 1];
    if (previous !== undefined) {
      assert.ok(value > Number(previous.value), "ascending values");
      assert.ok(
        previous.coord - tick.coord >= LOG_TICK_SPACING - 1,
        `${previous.text} and ${tick.text} are ${previous.coord - tick.coord}px apart`
      );
    }
  });
}

test("each price scale uses its y-axis template and a compare forces percent", () => {
  assert.equal(priceScaleAxisName("linear", 6), regularAxisTemplate(6).name);
  assert.notEqual(
    priceScaleAxisName("linear", 2),
    priceScaleAxisName("linear", 6)
  );
  assert.equal(priceScaleAxisName("log", 6), "ltx_log");
  assert.equal(priceScaleAxisName("percent", 6), "percentage");
  assert.equal(priceScaleAxisName("indexed", 6), INDEXED_AXIS_NAME);
  assert.equal(effectivePriceScale("indexed", true), "percent");

  assert.equal(effectivePriceScale("log", false), "log");
  assert.equal(effectivePriceScale("linear", false), "linear");
  assert.equal(effectivePriceScale("log", true), "percent");
  assert.equal(effectivePriceScale("linear", true), "percent");
});

test("a coarser label precision keeps the Regular scale's smallest span at the symbol's price step", () => {
  // act/usdt (6 decimals) with Settings → Symbol → Precision 0.0001: klinecharts asks for the
  // smallest span with the label precision 4, and widens a visible range smaller than it.
  const minSpan = regularAxisTemplate(6).minSpan;
  assert.ok(minSpan);
  const barsSpan = 0.007244 - 0.007174;
  assert.equal(minSpan(4), 0.000001);
  assert.ok(minSpan(4) < barsSpan);
  // A finer label precision does not shrink it either.
  assert.equal(minSpan(10), 0.000001);
  assert.equal(regularAxisTemplate(2).minSpan?.(4), 0.01);
});

test("prices map to log10 and back across every magnitude", () => {
  const range = logAxisRangeFromReal(-9, 7);
  for (const price of [1e-8, 0.00001234, 0.5, 1, 42000.5, 9_999_999]) {
    near(toReal(price, { range }), Math.log10(price));
    near(toValue(toReal(price, { range }), { range }), price);
    near(toDisplay(displayToReal(price, { range }), { range }), price);
  }
});

test("a doubling below 1 is as tall as a doubling above 1", () => {
  const range = logAxisRangeFromReal(-4, 4);
  const height = 800;
  const small =
    logValueToPixel(0.001, range, height) -
    logValueToPixel(0.002, range, height);
  const large =
    logValueToPixel(1000, range, height) - logValueToPixel(2000, range, height);
  assert.equal(small, large);
  assert.equal(small, Math.round((Math.log10(2) / 8) * height));
});

test("non-positive prices go to the floor one range below the axis", () => {
  const range = logAxisRangeFromReal(4, 4.5);
  assert.equal(logAxisFloor(range), 3.5);
  for (const price of [0, -10, Number.NaN]) {
    assert.equal(toReal(price, { range }), 3.5);
    assert.equal(displayToReal(price, { range }), 3.5);
  }
  assert.equal(toValue(Number.NaN, { range }), 10 ** 3.5);
  // Real values stay in the band of positive normal numbers.
  for (const real of [Number.NEGATIVE_INFINITY, -500]) {
    assert.equal(toValue(real, { range }), 1e-300);
  }
  assert.ok(Number.isFinite(toValue(Number.POSITIVE_INFINITY, { range })));
  assert.ok(Number.isFinite(toReal(Number.POSITIVE_INFINITY, { range })));
  assert.equal(toReal(Number.MIN_VALUE, { range }), -300);
  // A zero price is drawn a full axis height below the bottom, off the pane.
  assert.equal(logValueToPixel(0, range, 400), 800);

  const empty = logAxisRangeFromReal(2, 2);
  assert.equal(logAxisFloor(empty), 1);
  assert.equal(toReal(0, { range: empty }), 1);
  assert.equal(logAxisFloor({ realFrom: -1e9, realRange: 1 }), -300);
});

test("a positive price far outside the range keeps its exact logarithm", () => {
  const range = logAxisRangeFromReal(2, Math.log10(110));
  const height = 500;
  for (const price of [50, 1, 1e-6, 10 ** 3.4, 1e9]) {
    near(toReal(price, { range }), Math.log10(price));
    near(displayToReal(price, { range }), Math.log10(price));
    near(toValue(Math.log10(price), { range }), price);
    near(toDisplay(Math.log10(price), { range }), price);
  }
  // A line from 105 on screen to 50 far below keeps its slope: 50 sits at its own
  // log pixel, not at the floor one range height below the bottom.
  assert.equal(
    logValueToPixel(50, range, height),
    Math.round(
      (1 - (Math.log10(50) - range.realFrom) / range.realRange) * height
    )
  );
  assert.equal(logValueToPixel(50, range, height), 4136);
  assert.equal(logValueToPixel(0, range, height), 2 * height);
});

test("the axis range comes from the visible prices and its floor is positive", () => {
  let lowestCalls = 0;
  const lowest = (price: number | null) => () => {
    lowestCalls += 1;
    return price;
  };

  const plain = logAxisRange({ from: 100, to: 1000 }, lowest(5));
  assert.equal(plain.realFrom, 2);
  assert.equal(plain.realTo, 3);
  assert.equal(plain.displayFrom, 100);
  assert.equal(plain.displayTo, 1000);
  assert.equal(lowestCalls, 0, "positive data needs no bar scan");

  // An indicator at zero on the candle pane: the lowest positive price is the bottom.
  const atZero = logAxisRange({ from: 0, to: 1000 }, lowest(50));
  near(atZero.realFrom, Math.log10(50));
  assert.equal(lowestCalls, 1);
  assert.deepEqual(
    logAxisRange({ from: -5, to: 1000 }, lowest(null)),
    logAxisRangeFromReal(2, 3)
  );
  assert.deepEqual(
    logAxisRange({ from: 0, to: 10 }, lowest(null)),
    logAxisRangeFromReal(0, 1)
  );
  assert.deepEqual(
    logAxisRange({ from: -3, to: 0 }, lowest(2)),
    logAxisRangeFromReal(0, 1)
  );
});

test("the lowest positive visible price skips empty and broken bars", () => {
  const bar = (low: number, close: number): KLineData => ({
    timestamp: 0,
    open: close,
    high: Math.max(low, close),
    low,
    close,
  });
  const bars = [
    bar(0, 3),
    bar(-1, 0),
    bar(Number.NaN, 4),
    bar(2.5, 2.6),
    bar(1, 1.2),
  ];
  assert.equal(minPositivePrice(bars), 1);
  assert.equal(minPositivePrice(visibleBars(bars, { from: 0, to: 4 })), 2.5);
  assert.equal(minPositivePrice([bar(0, 0), bar(-2, -1)]), null);
  assert.deepEqual(visibleBars(bars, { from: -3, to: 1 }), [bar(0, 3)]);
});

test("the bars on screen leave out the bars left of the view that the right space adds to from", () => {
  const bar = (index: number): KLineData => ({
    timestamp: index,
    open: 1,
    high: 2,
    low: 1,
    close: 1,
  });
  const bars = Array.from({ length: 10 }, (_, index) => bar(index));
  // Ten bars, six bars wide, the last bar two bars left of the right edge: klinecharts' `from`
  // is 3, `realFrom` 5 (the bar partly in view) and `realTo` 13, past the last bar.
  const onScreen = barsOnScreen(bars, { realFrom: 5, realTo: 13 });
  assert.deepEqual(
    onScreen.map((item) => item.timestamp),
    [5, 6, 7, 8, 9]
  );
  assert.deepEqual(
    barsOnScreen(bars, { realFrom: -2, realTo: 1 }).map(
      (item) => item.timestamp
    ),
    [0]
  );
});

test("the chart's range build keeps a flat price positive around its value", () => {
  const range = axisRange(100, 100);
  assert.ok(range.from > 0 && range.from < 100);
  assert.ok(range.to > 100);
  near(range.realRange, 8 * LOG_MIN_SPAN * 1.3, 1e-9);
  assert.equal(range.displayFrom, range.from);
  assert.ok(logAxisTicks(range, 400).length >= 2);
});

test("ticks on wide ranges are 1-2-5 style decades, at least the spacing apart", () => {
  const cases: [number, number, number, string[]][] = [
    [1, 1000, 300, ["3", "10", "30", "100", "300"]],
    [3, 300, 800, ["5", "7", "10", "20", "30", "50", "70", "100", "200"]],
    [1e-8, 1e5, 300, ["0.000001", "0.0001", "0.01", "1", "100", "10,000"]],
  ];
  for (const [low, high, height, expected] of cases) {
    const range = logAxisRangeFromReal(Math.log10(low), Math.log10(high));
    const ticks = logAxisTicks(range, height);
    assert.deepEqual(texts(ticks), expected);
    assertTickLayout(ticks, range, height);
  }
});

test("ticks on narrow ranges step evenly in price with fixed decimals", () => {
  const range = logAxisRangeFromReal(Math.log10(40_000), Math.log10(42_000));
  const ticks = logAxisTicks(range, 400);
  assertTickLayout(ticks, range, 400);
  assert.deepEqual(texts(ticks), [
    "40,200",
    "40,400",
    "40,600",
    "40,800",
    "41,000",
    "41,200",
    "41,400",
    "41,600",
    "41,800",
  ]);

  const nearOne = logAxisRangeFromReal(Math.log10(0.9), Math.log10(1.1));
  const nearOneTicks = logAxisTicks(nearOne, 300);
  assertTickLayout(nearOneTicks, nearOne, 300);
  assert.deepEqual(texts(nearOneTicks), [
    "0.925",
    "0.950",
    "0.975",
    "1.000",
    "1.025",
    "1.050",
    "1.075",
  ]);

  // Below a decade bound the step is finer than above it.
  const across = logAxisRangeFromReal(Math.log10(0.5), Math.log10(2));
  const acrossTicks = logAxisTicks(across, 500);
  assertTickLayout(acrossTicks, across, 500);
  assert.deepEqual(texts(acrossTicks), [
    "0.6",
    "0.7",
    "0.8",
    "0.9",
    "1.0",
    "1.2",
    "1.4",
    "1.6",
    "1.8",
  ]);
});

test("no ticks without room or without a range", () => {
  assert.deepEqual(logAxisTicks(logAxisRangeFromReal(1, 2), 20), []);
  assert.deepEqual(logAxisTicks(logAxisRangeFromReal(1, 1), 400), []);
  assert.deepEqual(
    logAxisTicks({ realFrom: Number.NaN, realTo: 2, realRange: 1 }, 400),
    []
  );
});

test("dragging the axis past zero keeps every range finite and positive", () => {
  const height = 400;
  let range = axisRange(90, 110);

  // Zoom out so far that the linear bottom goes below zero.
  const zoomed = zoomYAxis(range, 40);
  assert.ok(zoomed.from < 0);
  assert.equal(zoomed.realFrom, logAxisFloor(range));
  near(zoomed.realTo, Math.log10(zoomed.to));
  assert.ok(zoomed.displayFrom > 0 && Number.isFinite(zoomed.displayFrom));
  assert.ok(zoomed.realRange > range.realRange);
  assert.ok(priceAtPixel(zoomed, height, height) > 0);
  assertTickLayout(logAxisTicks(zoomed, height), zoomed, height);

  // Repeated drags push the floor down, never to zero or a non-finite value.
  for (let drag = 0; drag < 60; drag += 1) {
    range = zoomYAxis(range, 50);
    for (const value of [
      range.realFrom,
      range.realTo,
      range.displayFrom,
      range.displayTo,
    ]) {
      assert.ok(Number.isFinite(value));
    }
    assert.ok(range.realFrom >= -300);
    assert.ok(range.displayFrom > 0);
    assert.ok(range.realTo > range.realFrom);
    assert.ok(priceAtPixel(range, height, height) > 0);
  }

  // A pan moves the linear range: a bottom below zero is drawn at the floor...
  const wide = axisRange(1, 1000);
  const halfway = panYAxis(wide, (-2 * wide.from) / wide.range);
  assert.ok(halfway.from < 0 && halfway.to > 0);
  assert.equal(halfway.realFrom, logAxisFloor(wide));
  near(halfway.realTo, Math.log10(halfway.to));
  assertTickLayout(logAxisTicks(halfway, height), halfway, height);
  // ...and a range wholly below zero collapses onto it, without ticks.
  const start = axisRange(90, 110);
  const below = panYAxis(start, -5);
  assert.ok(below.from < 0 && below.to < 0);
  assert.equal(below.realFrom, logAxisFloor(start));
  assert.equal(below.realTo, logAxisFloor(start));
  assert.ok(priceAtPixel(below, 0, height) > 0);
  assert.deepEqual(logAxisTicks(below, height), []);
});

test("Indexed to 100: the first visible close is 100 and prices map there and back", () => {
  const bars = [
    { close: 50 },
    { close: 80 },
    { close: 120 },
    { close: Number.NaN },
  ];
  const base = firstVisibleClose(bars, { from: 1 });
  assert.equal(base, 80);
  assert.equal(firstVisibleClose(bars, { from: -3 }), 50);
  assert.equal(firstVisibleClose(bars, { from: 3 }), null);
  assert.equal(firstVisibleClose([], { from: 0 }), null);
  assert.ok(base !== null);

  assert.equal(indexedValue(80, base), 100);
  assert.equal(indexedValue(120, base), 150);
  assert.equal(indexedValue(10, 0), 0);
  near(indexedPrice(indexedValue(97.3, base), base), 97.3);

  const range = indexedAxisRange({ from: 60, to: 120 }, base);
  assert.equal(range.from, 60);
  assert.equal(range.to, 120);
  near(range.realFrom, 75);
  near(range.realTo, 150);
  assert.equal(range.displayFrom, range.realFrom);
  for (const price of [60, 80, 99.5, 120, 131]) {
    const real = INDEXED_AXIS.valueToRealValue(price, { range });
    near(real, indexedValue(price, base));
    near(INDEXED_AXIS.realValueToValue(real, { range }), price);
  }
  assert.equal(INDEXED_AXIS.displayValueToText(1234.5), "1,234.50");
  assert.equal(formatIndexedTick(100), "100.00");

  // Without a base (no bars) the prices stay.
  const plain = indexedAxisRange({ from: 60, to: 120 }, null);
  assert.equal(plain.realFrom, 60);
  assert.equal(plain.realTo, 120);
});

test("Alt+P, Alt+L and the corner's L toggle their mode with Regular", () => {
  assert.equal(togglePriceScale("linear", "percent"), "percent");
  assert.equal(togglePriceScale("percent", "percent"), "linear");
  assert.equal(togglePriceScale("log", "percent"), "percent");
  assert.equal(togglePriceScale("indexed", "log"), "log");
  assert.equal(togglePriceScale("log", "log"), "linear");
});

test("an inverted log axis draws the lowest price at the top", () => {
  const range = logAxisRangeFromReal(0, 4);
  const height = 400;
  assert.equal(logValueToPixel(1, range, height), 400);
  assert.equal(logValueToPixel(1, range, height, true), 0);
  assert.equal(logValueToPixel(10_000, range, height, true), 400);
  assert.equal(logValueToPixel(100, range, height, true), 200);
  const upright = logAxisTicks(range, height);
  const inverted = logAxisTicks(range, height, true);
  assert.deepEqual(
    inverted.map((tick) => tick.value),
    upright.map((tick) => tick.value)
  );
  inverted.forEach((tick, index) => {
    assert.equal(
      tick.coord,
      logValueToPixel(Number(tick.value), range, height, true)
    );
    assert.ok(
      Math.abs(tick.coord + (upright[index]?.coord ?? 0) - height) <= 1
    );
  });
});

/** Labels with 4 decimals (a 0.0001 price step) and 12 px tick texts, written as they are. */
const FOUR_DECIMALS: PriceTickLabels = {
  precision: 4,
  textSize: 12,
  format: (fixed) => fixed,
};

/**
 * klinecharts 10.1.0 `YAxisImp.createTicksImp` before its spacing filter: every multiple of
 * `interval` (its `nice(range ÷ 8)`) in the range, valued with the interval's decimals and
 * written with the label `precision`. The coordinates are not read here.
 */
function klineTicks(
  from: number,
  to: number,
  interval: number,
  precision: number
): AxisTick[] {
  const decimals = String(interval).split(".")[1]?.length ?? 0;
  const ticks: AxisTick[] = [];
  for (
    let index = Math.ceil(from / interval);
    index <= Math.floor(to / interval);
    index += 1
  ) {
    const value = (index * interval).toFixed(decimals);
    ticks.push({ coord: 0, value, text: Number(value).toFixed(precision) });
  }
  return ticks;
}

test("a range under 8 price steps gets one tick per step, so no label repeats", () => {
  // 0.0690 to 0.0697 is 7 steps: klinecharts steps by nice(0.0007 ÷ 8) = 0.00008.
  const range = linearAxisRange({ from: 0.069, to: 0.0697 });
  const finer = klineTicks(0.069, 0.0697, 0.00008, 4);
  assert.equal(
    finer.filter((tick) => tick.text === "0.0694").length,
    2,
    "klinecharts writes 0.06936 and 0.06944 both as 0.0694"
  );
  const ticks = priceStepTicks(finer, range, 400, false, FOUR_DECIMALS);
  assert.deepEqual(
    ticks.map((tick) => tick.text),
    ["0.0691", "0.0692", "0.0693", "0.0694", "0.0695", "0.0696"]
  );
  // Each label stands at its own price; 0.0690 and 0.0697 sit on the edges and are left out.
  assert.deepEqual(
    ticks.map((tick) => tick.value),
    ticks.map((tick) => tick.text)
  );
  assert.deepEqual(
    ticks.map((tick) => tick.coord),
    [343, 286, 229, 171, 114, 57]
  );
});

test("klinecharts' ticks stay when each one is a whole price step", () => {
  // 0.0690 to 0.0730 is 40 steps: klinecharts steps by nice(0.004 ÷ 8) = 0.0005.
  const range = linearAxisRange({ from: 0.069, to: 0.073 });
  const whole = klineTicks(0.069, 0.073, 0.0005, 4);
  assert.equal(priceStepTicks(whole, range, 400, false, FOUR_DECIMALS), whole);
  // A coarser step than the labels' (0.002 with 4 decimals) is whole price steps too.
  const coarse = klineTicks(0.06, 0.08, 0.002, 4);
  assert.equal(
    priceStepTicks(
      coarse,
      linearAxisRange({ from: 0.06, to: 0.08 }),
      400,
      false,
      FOUR_DECIMALS
    ),
    coarse
  );
});

test("price-step ticks keep klinecharts' spacing in a short pane", () => {
  const range = linearAxisRange({ from: 0.069, to: 0.0697 });
  const finer = klineTicks(0.069, 0.0697, 0.00008, 4);
  // 14 px a step: a tick more than two text sizes (24 px) after the last one kept.
  const ticks = priceStepTicks(finer, range, 100, false, FOUR_DECIMALS);
  assert.deepEqual(
    ticks.map((tick) => [tick.text, tick.coord]),
    [
      ["0.0691", 86],
      ["0.0693", 57],
      ["0.0695", 29],
    ]
  );
});

test("an inverted Regular scale puts the lowest price step at the top", () => {
  const range = linearAxisRange({ from: 0.069, to: 0.0697 });
  const finer = klineTicks(0.069, 0.0697, 0.00008, 4);
  const ticks = priceStepTicks(finer, range, 400, true, FOUR_DECIMALS);
  assert.deepEqual(
    ticks.map((tick) => [tick.text, tick.coord]),
    [
      ["0.0691", 57],
      ["0.0692", 114],
      ["0.0693", 171],
      ["0.0694", 229],
      ["0.0695", 286],
      ["0.0696", 343],
    ]
  );
});

test("price-step labels are the chart's text of the price", () => {
  // 1234.0 to 1234.5 is 5 steps of 0.1: klinecharts steps by nice(0.5 ÷ 8) = 0.06.
  const range = linearAxisRange({ from: 1234, to: 1234.5 });
  const finer = klineTicks(1234, 1234.5, 0.06, 1);
  const ticks = priceStepTicks(finer, range, 300, false, {
    precision: 1,
    textSize: 12,
    format: (fixed) => fixed.replace(/^(\d)(\d{3})/, "$1,$2"),
  });
  assert.deepEqual(
    ticks.map((tick) => [tick.value, tick.text, tick.coord]),
    [
      ["1234.1", "1,234.1", 240],
      ["1234.2", "1,234.2", 180],
      ["1234.3", "1,234.3", 120],
      ["1234.4", "1,234.4", 60],
    ]
  );
});

/** Labels with 6 decimals (a 0.000001 price step, as act/usdt), written as they are. */
const SIX_DECIMALS: PriceTickLabels = {
  precision: 6,
  textSize: 12,
  format: (fixed) => fixed,
};

test("log ticks with the chart's labels carry the symbol's price precision", () => {
  // act/usdt in a 300 px pane: the round step is 0.00001, which has 5 decimals of its own.
  const range = axisRange(0.007197, 0.007244);
  const height = 300;
  assert.deepEqual(texts(logAxisTicks(range, height)), [
    "0.00720",
    "0.00721",
    "0.00722",
    "0.00723",
    "0.00724",
    "0.00725",
  ]);
  const ticks = logAxisTicks(range, height, false, SIX_DECIMALS);
  assertTickLayout(ticks, range, height);
  assert.deepEqual(texts(ticks), [
    "0.007200",
    "0.007210",
    "0.007220",
    "0.007230",
    "0.007240",
    "0.007250",
  ]);
});

test("log ticks with the chart's labels are never finer than one price step", () => {
  const height = 600;
  // 0.0720 to 0.0725 with 4 decimals: the round step alone would be 0.00005.
  const range = axisRange(0.072, 0.0725);
  const own = logAxisTicks(range, height);
  assert.ok(own.some((tick) => tick.text === "0.07205"));
  const ticks = logAxisTicks(range, height, false, FOUR_DECIMALS);
  assertTickLayout(ticks, range, height);
  assert.deepEqual(texts(ticks), [
    "0.0720",
    "0.0721",
    "0.0722",
    "0.0723",
    "0.0724",
    "0.0725",
  ]);
  // Every label is the price it stands at.
  ticks.forEach((tick) => assert.equal(Number(tick.value), Number(tick.text)));

  // A 0.025 step has a third decimal: with 2 decimals the step is 0.05.
  const nearOne = logAxisRangeFromReal(Math.log10(0.9), Math.log10(1.1));
  const twoDecimals = logAxisTicks(nearOne, 300, false, {
    ...FOUR_DECIMALS,
    precision: 2,
  });
  assertTickLayout(twoDecimals, nearOne, 300);
  assert.deepEqual(texts(twoDecimals), ["0.95", "1.00", "1.05"]);
});

test("log decade ticks below one price step are left out, the rest use the chart's text", () => {
  const range = logAxisRangeFromReal(Math.log10(1e-8), Math.log10(1e5));
  const ticks = logAxisTicks(range, 300, false, {
    precision: 2,
    textSize: 12,
    format: (fixed) => fixed.replace(/\B(?=(\d{3})+(?!\d))/g, ","),
  });
  assertTickLayout(ticks, range, 300);
  assert.deepEqual(texts(ticks), ["0.01", "1.00", "100.00", "10,000.00"]);
});

test("an inverted log axis with the chart's labels keeps the same ticks", () => {
  const range = axisRange(0.007197, 0.007244);
  const upright = logAxisTicks(range, 300, false, SIX_DECIMALS);
  const inverted = logAxisTicks(range, 300, true, SIX_DECIMALS);
  assert.deepEqual(texts(inverted), texts(upright));
  inverted.forEach((tick) =>
    assert.equal(
      tick.coord,
      logValueToPixel(Number(tick.value), range, 300, true)
    )
  );
});
