import assert from "node:assert/strict";
import { test } from "node:test";
import type { AxisRange, KLineData, YAxisOverride } from "klinecharts";

import { DEFAULT_CHART_TYPE_STYLES } from "./chartTypeSettings";
import {
  LOG_AXIS_NAME,
  linearAxisRange,
  logAxisRange,
  logAxisRangeFromReal,
  logAxisTicks,
  regularAxisTemplate,
} from "./priceScale";
import {
  AUTO_SCALE_UNDO_LABEL,
  NO_SCALE_AXIS_GAP,
  PRICE_AXIS_GAP,
  createPriceScaleAuto,
  endShownPricesOnViewMove,
  gapRates,
  lockRatioApplies,
  lockRatioOf,
  lockedAxisRange,
  mirrorPriceScaleAuto,
  noScaleAxisRange,
  priceAxisOverride,
  priceAxisRange,
  priceScaleAutoFollower,
  seriesPriceRange,
  unpaddedAxisRange,
  type GapRates,
  type PriceAxisSpec,
  type PriceScaleAutoChart,
} from "./priceScaleRange";

const PANE = "candle_pane";
const SUB_PANE = "pane_rsi";

function near(actual: number, expected: number, epsilon = 1e-9) {
  assert.ok(
    Math.abs(actual - expected) <= epsilon * Math.max(1, Math.abs(expected)),
    `${actual} is not ${expected}`
  );
}

/** klinecharts 10.1.0 `YAxisImp.createRangeImp` on a linear axis: the gaps around the data. */
function padded(range: AxisRange, rates: GapRates): AxisRange {
  const realFrom = range.realFrom - range.realRange * rates.bottom;
  const realTo = range.realTo + range.realRange * rates.top;
  return linearAxisRange({ from: realFrom, to: realTo });
}

function bar(
  timestamp: number,
  low: number,
  high: number,
  close: number
): KLineData {
  return { timestamp, open: close, high, low, close };
}

const BARS: readonly KLineData[] = [
  bar(0, 90, 100, 95),
  bar(60_000, 94, 110, 108),
  bar(120_000, 100, 120, 104),
  bar(180_000, 101, 106, 102),
];

function spec(fields: Partial<PriceAxisSpec> = {}): PriceAxisSpec {
  return {
    mode: "linear",
    pricePrecision: 2,
    invert: false,
    position: "right",
    lockRatio: null,
    mainSeriesOnly: false,
    chartType: "candles",
    chartStyles: DEFAULT_CHART_TYPE_STYLES,
    fixedRange: () => null,
    shownPrices: () => null,
    tickLabels: () => ({
      precision: 2,
      textSize: 12,
      format: (fixed) => fixed,
    }),
    ...fields,
  };
}

test("a gap of 1 or more is pixels of the axis, a smaller one a share of the data", () => {
  assert.deepEqual(gapRates({}, 400), { top: 0.2, bottom: 0.1 });
  assert.deepEqual(gapRates({ top: 40, bottom: 0.05 }, 400), {
    top: 0.1,
    bottom: 0.05,
  });
  assert.deepEqual(gapRates({ top: 40 }, 0), { top: 0, bottom: 0.1 });
});

test("Lock price to bar ratio keeps the shown ratio once klinecharts adds its gaps", () => {
  const rates = gapRates(PRICE_AXIS_GAP, 500);
  for (const [ratio, height, barSpace] of [
    [0.05, 500, 8],
    [0.05, 500, 20],
    [3.2, 731, 5.5],
  ] as const) {
    const data = lockedAxisRange(105, ratio, height, barSpace, rates);
    const shown = padded(data, rates);
    const shownRatio = lockRatioOf(shown, height, barSpace);
    assert.ok(shownRatio !== null);
    near(shownRatio, ratio);
    near((shown.from + shown.to) / 2, 105);
  }
});

test("the lock follows the middle of the visible prices and applies on Regular only", () => {
  const height = 400;
  const barSpace = 10;
  const range = priceAxisRange(spec({ lockRatio: 0.5 }), {
    defaultRange: linearAxisRange({ from: 90, to: 120 }),
    bars: BARS,
    visible: { from: 0, to: 4 },
    height,
    barSpace,
    gap: PRICE_AXIS_GAP,
  });
  const shown = padded(range, gapRates(PRICE_AXIS_GAP, height));
  const shownRatio = lockRatioOf(shown, height, barSpace);
  assert.ok(shownRatio !== null);
  near(shownRatio, 0.5);
  near((shown.from + shown.to) / 2, 105);

  assert.equal(lockRatioApplies("linear"), true);
  assert.equal(lockRatioApplies("log"), false);
  assert.equal(lockRatioApplies("percent"), false);
  assert.equal(lockRatioApplies("indexed"), false);
  const log = priceAxisRange(spec({ mode: "log", lockRatio: 0.5 }), {
    defaultRange: linearAxisRange({ from: 90, to: 120 }),
    bars: BARS,
    visible: { from: 0, to: 4 },
    height,
    barSpace,
    gap: PRICE_AXIS_GAP,
  });
  assert.deepEqual(
    log,
    logAxisRange(linearAxisRange({ from: 90, to: 120 }), () => 90)
  );
});

test("lockRatioOf is the price span of one bar width and needs a size", () => {
  const range = linearAxisRange({ from: 100, to: 140 });
  assert.equal(lockRatioOf(range, 400, 10), 1);
  assert.equal(lockRatioOf(range, 0, 10), null);
  assert.equal(lockRatioOf(linearAxisRange({ from: 5, to: 5 }), 400, 10), null);
});

test("Scale price chart only fits the main series and ignores the indicators", () => {
  // klinecharts' default range also holds an indicator from 10 to 500.
  const withIndicators = linearAxisRange({ from: 10, to: 500 });
  const input = {
    defaultRange: withIndicators,
    bars: BARS,
    visible: { from: 1, to: 4 },
    height: 400,
    barSpace: 8,
    gap: PRICE_AXIS_GAP,
  };
  const candles = priceAxisRange(spec({ mainSeriesOnly: true }), input);
  assert.equal(candles.from, 94);
  assert.equal(candles.to, 120);

  // A line series spans its price source (the close), not the highs and lows.
  const line = priceAxisRange(
    spec({ mainSeriesOnly: true, chartType: "line" }),
    input
  );
  assert.equal(line.from, 102);
  assert.equal(line.to, 108);

  const all = priceAxisRange(spec(), input);
  assert.equal(all.from, 10);
  assert.equal(all.to, 500);

  assert.equal(
    seriesPriceRange("candles", DEFAULT_CHART_TYPE_STYLES, []),
    null
  );
});

test("Percent and Indexed to 100 rebase on the first visible close", () => {
  const input = {
    defaultRange: linearAxisRange({ from: 94, to: 120 }),
    bars: BARS,
    visible: { from: 1, to: 4 },
    height: 400,
    barSpace: 8,
    gap: PRICE_AXIS_GAP,
  };
  const indexed = priceAxisRange(spec({ mode: "indexed" }), input);
  // The first visible bar closes at 108: it is 100.
  near(indexed.realFrom, (94 / 108) * 100);
  near(indexed.realTo, (120 / 108) * 100);
  assert.equal(indexed.from, 94);
  assert.equal(indexed.to, 120);

  const percent = priceAxisRange(spec({ mode: "percent" }), input);
  near(percent.realFrom, ((94 - 108) / 108) * 100);
  near(percent.realTo, ((120 - 108) / 108) * 100);
});

test("a range kept by Auto off is shown again after klinecharts adds its gaps", () => {
  const kept = linearAxisRange({ from: 80.5, to: 131 });
  const height = 360;
  const rates = gapRates(PRICE_AXIS_GAP, height);
  const data = priceAxisRange(spec({ fixedRange: () => kept }), {
    defaultRange: linearAxisRange({ from: 10, to: 20 }),
    bars: BARS,
    visible: { from: 0, to: 4 },
    height,
    barSpace: 8,
    gap: PRICE_AXIS_GAP,
  });
  const shown = padded(data, rates);
  near(shown.from, kept.from);
  near(shown.to, kept.to);
  // The same on a log range: values follow the real values inside the range.
  const log = logAxisRangeFromReal(1, 3);
  const unpadded = unpaddedAxisRange(log, rates);
  near(unpadded.realFrom - unpadded.realRange * rates.bottom, 1);
  near(unpadded.realTo + unpadded.realRange * rates.top, 3);
});

test("with other Canvas margins, a kept range and the lock still show as set", () => {
  // Settings → Canvas → Margins top 30 %, bottom 5 %: the axis' gaps klinecharts adds.
  const gap = { top: 0.3, bottom: 0.05 };
  const height = 360;
  const rates = gapRates(gap, height);
  const kept = linearAxisRange({ from: 80.5, to: 131 });
  const input = {
    defaultRange: linearAxisRange({ from: 10, to: 20 }),
    bars: BARS,
    visible: { from: 0, to: 4 },
    height,
    barSpace: 8,
    gap,
  };
  const shown = padded(
    priceAxisRange(spec({ fixedRange: () => kept }), input),
    rates
  );
  near(shown.from, kept.from);
  near(shown.to, kept.to);

  const locked = padded(priceAxisRange(spec({ lockRatio: 0.5 }), input), rates);
  const shownRatio = lockRatioOf(locked, height, 8);
  assert.ok(shownRatio !== null);
  near(shownRatio, 0.5);
});

/** The prices a data range shows once klinecharts adds the gaps, on a Regular axis. */
function shownPriceRange(range: AxisRange, rates: GapRates): AxisRange {
  return padded(range, rates);
}

test("Bring into view's prices above or below the bars in view widen the fit so they show, with the bars", () => {
  const height = 400;
  const rates = gapRates(PRICE_AXIS_GAP, height);
  const input = {
    defaultRange: linearAxisRange({ from: 90, to: 120 }),
    bars: BARS,
    visible: { from: 0, to: 4 },
    height,
    barSpace: 8,
    gap: PRICE_AXIS_GAP,
  };
  // A callout's anchor and label far below the bars, a level above them.
  for (const prices of [
    { from: 40, to: 52 },
    { from: 170, to: 170 },
  ]) {
    const shown = shownPriceRange(
      priceAxisRange(spec({ shownPrices: () => prices }), input),
      rates
    );
    assert.ok(shown.from < prices.from && shown.to > prices.to);
    assert.ok(shown.from < 90 && shown.to > 120, "the bars in view still show");
  }

  // The Logarithmic scale shows them too (its gaps are added to log10 of the prices).
  const log = priceAxisRange(
    spec({ mode: "log", shownPrices: () => ({ from: 40, to: 40 }) }),
    input
  );
  assert.ok(log.realFrom - log.realRange * rates.bottom < Math.log10(40));
  assert.ok(log.realTo + log.realRange * rates.top > Math.log10(120));
});

test("prices the fit shows already, gaps included, leave the price range as it is", () => {
  const input = {
    defaultRange: linearAxisRange({ from: 90, to: 120 }),
    bars: BARS,
    visible: { from: 0, to: 4 },
    height: 400,
    barSpace: 8,
    gap: PRICE_AXIS_GAP,
  };
  const bars = priceAxisRange(spec(), input);
  // The shown range is 87 to 126: 88 is in the bottom gap, 125 in the top gap.
  assert.deepEqual(
    priceAxisRange(spec({ shownPrices: () => ({ from: 88, to: 125 }) }), input),
    bars
  );
  assert.deepEqual(
    priceAxisRange(
      spec({ mode: "percent", shownPrices: () => ({ from: 100, to: 110 }) }),
      input
    ),
    priceAxisRange(spec({ mode: "percent" }), input)
  );
  // A range kept by Auto off wins: the axis stays where the user set it.
  const kept = linearAxisRange({ from: 80.5, to: 131 });
  assert.deepEqual(
    priceAxisRange(
      spec({
        fixedRange: () => kept,
        shownPrices: () => ({ from: 10, to: 10 }),
      }),
      input
    ),
    priceAxisRange(spec({ fixedRange: () => kept }), input)
  );
});

test("locked to a bar ratio, the range keeps its ratio and moves to prices it cannot show with the bars", () => {
  const height = 400;
  const rates = gapRates(PRICE_AXIS_GAP, height);
  const input = {
    defaultRange: linearAxisRange({ from: 90, to: 120 }),
    bars: BARS,
    visible: { from: 0, to: 4 },
    height,
    barSpace: 8,
    gap: PRICE_AXIS_GAP,
  };
  // 0.5 per 8 px bar: the pane shows 25 price units.
  const far = shownPriceRange(
    priceAxisRange(
      spec({ lockRatio: 0.5, shownPrices: () => ({ from: 40, to: 40 }) }),
      input
    ),
    rates
  );
  near(far.to - far.from, 25);
  assert.ok(far.from < 40 && far.to > 40);
  // Near the bars: the range takes in both.
  const near130 = shownPriceRange(
    priceAxisRange(
      spec({ lockRatio: 2, shownPrices: () => ({ from: 130, to: 130 }) }),
      input
    ),
    rates
  );
  assert.ok(near130.from < 90 && near130.to > 130);
});

test("a No-scale axis puts its data in the bottom fifth of the pane", () => {
  // Volume of the visible bars: 0 (VOL's minimum) to 2 400.
  const rates = gapRates(NO_SCALE_AXIS_GAP, 500);
  const shown = padded(noScaleAxisRange({ from: 0, to: 2_400 }), rates);
  const heightShare = (value: number) =>
    (value - shown.from) / (shown.to - shown.from);
  near(heightShare(0), 0);
  near(heightShare(2_400), 0.2);
  near(heightShare(1_200), 0.1);

  // A range that does not start at zero keeps its lowest value at the bottom edge.
  const raised = padded(noScaleAxisRange({ from: 50, to: 150 }), rates);
  near(raised.from, 50);
  near((150 - raised.from) / (raised.to - raised.from), 0.2);
});

test("an inverted log axis gets ticks placed where its prices are drawn", () => {
  const override = priceAxisOverride(
    spec({ mode: "log", invert: true }),
    PANE,
    "axis_1"
  );
  assert.equal(override.name, LOG_AXIS_NAME);
  assert.equal(override.reverse, true);
  assert.equal(override.position, "right");
  const range = logAxisRangeFromReal(0, 3);
  const bounding = {
    width: 60,
    height: 480,
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
  };
  const ticks =
    override.createTicks?.({ range, bounding, defaultTicks: [] }) ?? [];
  const upright = logAxisTicks(
    range,
    bounding.height,
    false,
    spec().tickLabels()
  );
  assert.ok(ticks.length >= 2);
  assert.deepEqual(
    ticks.map((tick) => tick.text),
    upright.map((tick) => tick.text)
  );
  assert.deepEqual(
    ticks.map((tick) => tick.value),
    upright.map((tick) => tick.value)
  );
  ticks.forEach((tick, index) => {
    const value = Number(tick.value);
    // Inverted: the lowest price is at the top.
    const rate = Math.log10(value) / 3;
    assert.equal(tick.coord, Math.round(rate * bounding.height));
    const other = upright[index];
    assert.ok(other !== undefined);
    assert.ok(Math.abs(tick.coord + other.coord - bounding.height) <= 1);
  });

  // Indexed to 100 and Percent keep the template's ticks, and each override names its template.
  const indexed = priceAxisOverride(spec({ mode: "indexed" }), PANE, "a");
  assert.equal(indexed.name, "ltx_indexed");
  assert.equal(indexed.createTicks, undefined);
  const percent = priceAxisOverride(spec({ mode: "percent" }), PANE, "a");
  assert.equal(percent.name, "percentage");
  assert.equal(percent.createTicks, undefined);
});

test("the Regular scale ticks whole price steps where an inverted axis draws them", () => {
  const linear = priceAxisOverride(
    spec({
      pricePrecision: 4,
      invert: true,
      tickLabels: () => ({
        precision: 4,
        textSize: 12,
        format: (fixed) => fixed,
      }),
    }),
    PANE,
    "axis_1"
  );
  assert.equal(linear.name, regularAxisTemplate(4).name);
  assert.equal(linear.reverse, true);
  const range = linearAxisRange({ from: 0.069, to: 0.0697 });
  const bounding = {
    width: 60,
    height: 400,
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
  };
  // klinecharts' step on this range of 7 price steps, nice(0.0007 ÷ 8) = 0.00008.
  const finer = [0.06904, 0.06912, 0.0692, 0.06928, 0.06936, 0.06944].map(
    (value) => ({
      coord: 0,
      value: value.toFixed(5),
      text: value.toFixed(4),
    })
  );
  const ticks =
    linear.createTicks?.({ range, bounding, defaultTicks: finer }) ?? [];
  // Inverted: the lowest price is at the top.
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
  // Ticks that are whole price steps already stay as klinecharts made them.
  const whole = [{ coord: 200, value: "0.0695", text: "0.0695" }];
  assert.equal(
    linear.createTicks?.({ range, bounding, defaultTicks: whole }),
    whole
  );
});

test("a coarser Precision keeps the symbol's own Regular template and labels whole steps of it", () => {
  // act/usdt (6 decimals) with Settings → Symbol → Precision 0.0001: the labels have 4 decimals.
  const linear = priceAxisOverride(
    spec({
      pricePrecision: 6,
      tickLabels: () => ({
        precision: 4,
        textSize: 12,
        format: (fixed) => fixed,
      }),
    }),
    PANE,
    "axis_1"
  );
  // Its smallest span is 0.000001, under the bars' 0.00007, so klinecharts does not widen them.
  assert.equal(linear.name, regularAxisTemplate(6).name);
  // The bars 0.007174 to 0.007244 with the 10 % and 20 % gaps, in a 400 px pane.
  const range = linearAxisRange({ from: 0.007167, to: 0.007265 });
  const bounding = {
    width: 60,
    height: 400,
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
  };
  // klinecharts' ticks of this range are 0.00001 apart and read the same with 4 decimals.
  const finer = [0.00718, 0.0072, 0.00722, 0.00724].map((value) => ({
    coord: 0,
    value: value.toFixed(5),
    text: value.toFixed(4),
  }));
  const ticks =
    linear.createTicks?.({ range, bounding, defaultTicks: finer }) ?? [];
  assert.deepEqual(
    ticks.map((tick) => [tick.text, tick.coord]),
    [["0.0072", 265]]
  );
});

test("the log price axis writes its ticks with the symbol's price precision", () => {
  let precision = 6;
  const log = priceAxisOverride(
    spec({
      mode: "log",
      tickLabels: () => ({
        precision,
        textSize: 12,
        format: (fixed) => fixed,
      }),
    }),
    PANE,
    "axis_1"
  );
  // act/usdt in a 300 px pane: the round step 0.00001 has 5 decimals of its own.
  const range = logAxisRangeFromReal(
    Math.log10(0.0071923),
    Math.log10(0.0072534)
  );
  const bounding = {
    width: 60,
    height: 300,
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
  };
  const texts = () =>
    (log.createTicks?.({ range, bounding, defaultTicks: [] }) ?? []).map(
      (tick) => tick.text
    );
  assert.deepEqual(texts(), [
    "0.007200",
    "0.007210",
    "0.007220",
    "0.007230",
    "0.007240",
    "0.007250",
  ]);
  // The labels are read on every tick build: a new precision applies at once.
  precision = 5;
  assert.deepEqual(texts(), [
    "0.00720",
    "0.00721",
    "0.00722",
    "0.00723",
    "0.00724",
    "0.00725",
  ]);
});

/** The last item of `items`. */
function lastOf<T>(items: readonly T[]): T | undefined {
  return items[items.length - 1];
}

/** One y axis per pane, as klinecharts keeps them; `overrideYAxis` records each override. */
function fakeChart() {
  const ranges = new Map<string, AxisRange>([
    [PANE, linearAxisRange({ from: 90, to: 130 })],
    [SUB_PANE, linearAxisRange({ from: 0, to: 100 })],
  ]);
  const names = new Map<string, string>([
    [PANE, "normal"],
    [SUB_PANE, "normal"],
  ]);
  const overrides: YAxisOverride[] = [];
  const chart: PriceScaleAutoChart = {
    getYAxes: ({ paneId }) => {
      const range = paneId === undefined ? undefined : ranges.get(paneId);
      const name = paneId === undefined ? undefined : names.get(paneId);
      return range === undefined || name === undefined || paneId === undefined
        ? []
        : [{ id: `${paneId}_axis`, name, getRange: () => range }];
    },
    overrideYAxis: (override) => {
      overrides.push(override);
      if (override.paneId !== undefined && override.name !== undefined) {
        names.set(override.paneId, override.name);
      }
    },
  };
  return {
    chart,
    overrides,
    setRange: (paneId: string, range: AxisRange) => ranges.set(paneId, range),
    setName: (paneId: string, name: string) => names.set(paneId, name),
  };
}

test("an axis drag turns Auto off and the Auto item turns it on with one undo entry", () => {
  const fake = fakeChart();
  const auto = createPriceScaleAuto(fake.chart, { pricePaneId: PANE });
  assert.equal(auto.isAuto(PANE), true);

  // The drag: klinecharts set a range and keeps it; nothing is overridden.
  fake.setRange(PANE, linearAxisRange({ from: 70, to: 150 }));
  auto.rangeSet(PANE);
  assert.equal(auto.isAuto(PANE), false);
  assert.equal(auto.fixedRange(PANE), null);
  assert.equal(fake.overrides.length, 0);

  const entry = auto.setAuto(PANE, true);
  assert.ok(entry !== null);
  assert.equal(entry.label, AUTO_SCALE_UNDO_LABEL);
  assert.equal(auto.isAuto(PANE), true);
  // On: an override with no fields, so klinecharts fits the data and keeps the rest.
  assert.deepEqual(lastOf(fake.overrides), {
    paneId: PANE,
    id: `${PANE}_axis`,
  });
  assert.equal(auto.setAuto(PANE, true), null);

  // Undo puts back the dragged range; Redo fits again.
  entry.undo();
  assert.equal(auto.isAuto(PANE), false);
  assert.deepEqual(
    auto.fixedRange(PANE),
    linearAxisRange({ from: 70, to: 150 })
  );
  entry.redo();
  assert.equal(auto.isAuto(PANE), true);
  assert.equal(auto.fixedRange(PANE), null);
});

test("Auto off from the menu keeps the range in view until the axis template changes", () => {
  const fake = fakeChart();
  const auto = createPriceScaleAuto(fake.chart, { pricePaneId: PANE });
  const entry = auto.setAuto(PANE, false);
  assert.ok(entry !== null);
  assert.equal(auto.isAuto(PANE), false);
  assert.deepEqual(
    auto.fixedRange(PANE),
    linearAxisRange({ from: 90, to: 130 })
  );

  // Invert keeps the template: the kept range stays and Auto stays off.
  auto.axisOverridden(PANE);
  assert.equal(auto.isAuto(PANE), false);

  // A scale mode change rebuilds the axis: klinecharts fits again and Auto is on.
  fake.setName(PANE, LOG_AXIS_NAME);
  assert.equal(auto.fixedRange(PANE), null);
  auto.axisOverridden(PANE);
  assert.equal(auto.isAuto(PANE), true);
});

test("a symbol or interval change turns Auto on again on every pane", () => {
  const fake = fakeChart();
  const auto = createPriceScaleAuto(fake.chart, { pricePaneId: PANE });
  auto.rangeSet(PANE);
  auto.setAuto(SUB_PANE, false);
  const revision = auto.revision();
  const before = fake.overrides.length;

  auto.reset();
  assert.equal(auto.isAuto(PANE), true);
  assert.equal(auto.isAuto(SUB_PANE), true);
  assert.equal(auto.fixedRange(SUB_PANE), null);
  assert.ok(auto.revision() > revision);
  // Both panes are fitted again.
  assert.deepEqual(
    fake.overrides
      .slice(before)
      .map((override) => override.paneId)
      .sort(),
    [PANE, SUB_PANE].sort()
  );
});

test("a double click on a dragged axis fits it again", () => {
  const fake = fakeChart();
  const auto = createPriceScaleAuto(fake.chart, { pricePaneId: PANE });
  auto.doubleClicked(PANE);
  assert.equal(fake.overrides.length, 0);
  auto.rangeSet(PANE);
  auto.doubleClicked(PANE);
  assert.equal(auto.isAuto(PANE), true);
  assert.equal(fake.overrides.length, 1);
});

test("a drag while the lock is on takes the new ratio and keeps Auto", () => {
  const fake = fakeChart();
  const taken: AxisRange[] = [];
  const auto = createPriceScaleAuto(fake.chart, {
    pricePaneId: PANE,
    onRangeSet: (paneId, range) => {
      taken.push(range);
      return paneId === PANE;
    },
  });
  fake.setRange(PANE, linearAxisRange({ from: 80, to: 160 }));
  auto.rangeSet(PANE);
  assert.equal(auto.isAuto(PANE), true);
  assert.deepEqual(taken, [linearAxisRange({ from: 80, to: 160 })]);
});

test("a sub-pane gets its kept-range override once, and its Invert is undone", () => {
  const fake = fakeChart();
  const auto = createPriceScaleAuto(fake.chart, { pricePaneId: PANE });
  auto.setAuto(SUB_PANE, false);
  const first = fake.overrides[0];
  assert.ok(first !== undefined);
  assert.equal(first.paneId, SUB_PANE);
  assert.equal(typeof first.createRange, "function");
  auto.setAuto(SUB_PANE, true);
  assert.deepEqual(lastOf(fake.overrides), {
    paneId: SUB_PANE,
    id: `${SUB_PANE}_axis`,
  });

  const entry = auto.setInverted(SUB_PANE, true);
  assert.ok(entry !== null);
  assert.equal(auto.isInverted(SUB_PANE), true);
  assert.equal(lastOf(fake.overrides)?.reverse, true);
  entry.undo();
  assert.equal(auto.isInverted(SUB_PANE), false);
  assert.equal(lastOf(fake.overrides)?.reverse, false);
  assert.equal(auto.setInverted(SUB_PANE, false), null);
});

/** The stored `scale.auto` of a chart's settings, counting its writes. */
function storedAuto(initial: boolean) {
  let value = initial;
  const writes: boolean[] = [];
  return {
    writes,
    value: () => value,
    store: {
      read: () => value,
      write: (next: boolean) => {
        value = next;
        writes.push(next);
      },
    },
  };
}

test("Settings → Scales shows the chart's Auto: a chart opens with Auto on, and a drag, the menu and a new interval are stored", () => {
  const fake = fakeChart();
  const auto = createPriceScaleAuto(fake.chart, { pricePaneId: PANE });
  // An earlier session stored Auto off; the chart opens with Auto on and stores that.
  const stored = storedAuto(false);
  const stop = mirrorPriceScaleAuto(auto, PANE, stored.store);
  assert.equal(stored.value(), true);

  fake.setRange(PANE, linearAxisRange({ from: 80, to: 140 }));
  auto.rangeSet(PANE);
  assert.equal(stored.value(), false);
  auto.setAuto(PANE, true);
  assert.equal(stored.value(), true);
  auto.setAuto(PANE, false);
  auto.reset();
  assert.equal(stored.value(), true);
  // A sub-pane's Auto is not the stored one.
  auto.rangeSet(SUB_PANE);
  assert.deepEqual(stored.writes, [true, false, true, false, true]);

  stop();
  auto.rangeSet(PANE);
  assert.equal(stored.value(), true, "a stopped mirror stores nothing");
});

test("the settings' Auto turns the chart's Auto off and on; the value the chart opens with changes nothing", () => {
  const fake = fakeChart();
  const auto = createPriceScaleAuto(fake.chart, { pricePaneId: PANE });
  const follow = priceScaleAutoFollower(auto, PANE);

  follow(false);
  assert.equal(auto.isAuto(PANE), true);

  // Ok with Auto off keeps the range in view; the undo of that Ok turns Auto on again.
  follow(true);
  follow(false);
  assert.equal(auto.isAuto(PANE), false);
  assert.deepEqual(
    auto.fixedRange(PANE),
    linearAxisRange({ from: 90, to: 130 })
  );
  follow(false);
  assert.equal(auto.isAuto(PANE), false);
  follow(true);
  assert.equal(auto.isAuto(PANE), true);
  assert.equal(auto.fixedRange(PANE), null);
});

test("with the mirror and the follower together, a drag stored as Auto off and its echo leave the chart as the drag left it", () => {
  const fake = fakeChart();
  const auto = createPriceScaleAuto(fake.chart, { pricePaneId: PANE });
  const stored = storedAuto(true);
  const follow = priceScaleAutoFollower(auto, PANE);
  follow(stored.value());
  mirrorPriceScaleAuto(auto, PANE, stored.store);

  fake.setRange(PANE, linearAxisRange({ from: 80, to: 140 }));
  auto.rangeSet(PANE);
  const overrides = fake.overrides.length;
  // The chart re-renders with the stored value the mirror wrote.
  follow(stored.value());
  assert.equal(auto.isAuto(PANE), false);
  assert.equal(fake.overrides.length, overrides, "the echo overrides nothing");
  assert.equal(
    auto.fixedRange(PANE),
    null,
    "klinecharts keeps the dragged range"
  );
});

test("Bring into view's prices stay in the fit until the time scale scrolls or zooms", () => {
  const fake = fakeChart();
  const auto = createPriceScaleAuto(fake.chart, { pricePaneId: PANE });
  const listeners = new Map<string, Set<() => void>>();
  const stop = endShownPricesOnViewMove(
    {
      subscribeAction: (type, callback) => {
        const set = listeners.get(type) ?? new Set<() => void>();
        set.add(() => callback());
        listeners.set(type, set);
      },
      unsubscribeAction: (type) => {
        listeners.delete(type);
      },
    },
    auto
  );
  const fire = (type: string) => listeners.get(type)?.forEach((run) => run());

  auto.showPrices({ from: 40, to: 52 });
  assert.deepEqual(auto.shownPrices(), { from: 40, to: 52 });
  // The axis fits again with them (a view that did not move lays nothing out); Auto stays on.
  assert.deepEqual(lastOf(fake.overrides), {
    paneId: PANE,
    id: `${PANE}_axis`,
  });
  assert.equal(auto.isAuto(PANE), true);
  // The next stop replaces them.
  auto.showPrices({ from: 170, to: 170 });
  assert.deepEqual(auto.shownPrices(), { from: 170, to: 170 });

  // The user pans: the axis fits the bars alone again.
  fire("onScroll");
  assert.equal(auto.shownPrices(), null);
  auto.showPrices({ from: 40, to: 40 });
  fire("onZoom");
  assert.equal(auto.shownPrices(), null);

  stop();
  auto.showPrices({ from: 40, to: 40 });
  fire("onScroll");
  assert.deepEqual(
    auto.shownPrices(),
    { from: 40, to: 40 },
    "a stopped subscription ends nothing"
  );
});

test("Bring into view's prices end when the price axis' Auto changes or fits again, and wait while Auto is off", () => {
  const fake = fakeChart();
  const auto = createPriceScaleAuto(fake.chart, { pricePaneId: PANE });
  const show = () => auto.showPrices({ from: 40, to: 40 });

  // Reset chart view with Auto on fits the bars alone again, with no undo entry.
  show();
  const before = fake.overrides.length;
  assert.equal(auto.setAuto(PANE, true), null);
  assert.equal(auto.shownPrices(), null);
  assert.equal(fake.overrides.length, before + 1);
  // A double click on the axis, a new symbol or interval, a drag.
  show();
  auto.doubleClicked(PANE);
  assert.equal(auto.shownPrices(), null);
  show();
  auto.reset();
  assert.equal(auto.shownPrices(), null);
  assert.equal(auto.isAuto(PANE), true);
  show();
  fake.setRange(PANE, linearAxisRange({ from: 30, to: 140 }));
  auto.rangeSet(PANE);
  assert.equal(auto.shownPrices(), null);
  assert.equal(auto.isAuto(PANE), false);

  // Auto off: the range the user set stays, nothing is shown besides it.
  const overrides = fake.overrides.length;
  show();
  assert.equal(auto.shownPrices(), null);
  assert.equal(fake.overrides.length, overrides);
  // Auto on from the menu: Bring into view shows prices again.
  auto.setAuto(PANE, true);
  show();
  assert.deepEqual(auto.shownPrices(), { from: 40, to: 40 });
  // Auto off from the menu keeps the range in view and ends them.
  auto.setAuto(PANE, false);
  assert.equal(auto.shownPrices(), null);
});
