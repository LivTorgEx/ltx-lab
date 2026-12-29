import assert from "node:assert/strict";
import { test } from "node:test";
import type { Indicator, IndicatorCreate, KLineData } from "klinecharts";

import {
  feedPerformance,
  performanceData,
  uniquePerformanceSymbolKeys,
  type PerformanceSymbol,
} from "./performanceFeed";

type IndicatorCalc = Indicator["calc"];

const A = "EXCHANGE#AAA-QUOTE#SWAP";
const B = "EXCHANGE#BBB-QUOTE#SWAP";
const LOWER_A = "exchange#aaa-quote#swap";
const DAY = 86_400_000;

function dailyBars(closes: readonly number[]): KLineData[] {
  return closes.map((close, index) => ({
    timestamp: index * DAY,
    open: close,
    high: close,
    low: close,
    close,
    volume: 1,
  }));
}

function row(symbol: string, closes: readonly number[]): PerformanceSymbol {
  return { symbol, bars: dailyBars(closes) };
}

function indicatorWith(calc: IndicatorCalc): Indicator {
  return {
    id: "performance",
    paneId: "pane_performance",
    yAxisId: "pane_performance_default",
    name: "Performance",
    shortName: "Performance",
    precision: 2,
    calcParams: [1, 10, 1, 1, 100, 95],
    shouldOhlc: false,
    shouldFormatBigNumber: false,
    visible: true,
    zLevel: 0,
    extendData: undefined,
    series: "normal",
    figures: [],
    minValue: null,
    maxValue: null,
    styles: null,
    shouldUpdate: null,
    calc,
    regenerateFigures: null,
    createTooltipDataSource: null,
    draw: null,
    result: [],
  };
}

/** A chart holding one indicator; an override replaces its calc, as klinecharts does. */
function chartWith(indicator: Indicator) {
  const overrides: IndicatorCreate[] = [];
  return {
    overrides,
    indicator,
    getIndicators: ({ id }: { id?: string } = {}) =>
      id === indicator.id ? [indicator] : [],
    overrideIndicator: (override: IndicatorCreate) => {
      overrides.push(override);
      if (override.calc !== undefined) {
        indicator.calc = override.calc;
      }
      return true;
    },
  };
}

/** A template calc that returns the data it was given. */
function givenData(): {
  calc: IndicatorCalc;
  calls: () => number;
} {
  let count = 0;
  const calc: IndicatorCalc = (_dataList, current) => {
    count += 1;
    return [current.extendData];
  };
  return { calc, calls: () => count };
}

test("the symbol list keeps its order and each exact key once", () => {
  assert.deepEqual(uniquePerformanceSymbolKeys([B, A, B, LOWER_A, A]), [
    B,
    A,
    LOWER_A,
  ]);
  assert.deepEqual(uniquePerformanceSymbolKeys([]), []);
});

test("the listed symbols reach the table in list order once every one has loaded", () => {
  const a = row("AAA", [100, 110]);
  const b = row("BBB", [50, 45]);
  const loaded = new Map([
    [A, a],
    [B, b],
  ]);

  assert.deepEqual(performanceData([B, A], loaded), { symbols: [b, a] });
  // A symbol still loading holds the table back, so it changes once.
  assert.equal(performanceData([A, B], new Map([[A, a]])), undefined);
  // A symbol without bars still gets its row ("No data").
  const empty = row(B, []);
  assert.deepEqual(
    performanceData(
      [A, B],
      new Map([
        [A, a],
        [B, empty],
      ])
    ),
    { symbols: [a, empty] }
  );
  // An empty list adds nothing to the chart symbol's row.
  assert.equal(performanceData([], loaded), undefined);
});

test("the Performance calc reads the listed symbols and drops a removed one", async () => {
  const template = givenData();
  const chart = chartWith(indicatorWith(template.calc));
  const a = row("AAA", [100, 110]);
  const b = row("BBB", [50, 45]);

  assert.notEqual(
    feedPerformance(chart, "performance", { symbols: [a, b] }),
    null
  );
  assert.deepEqual(await chart.indicator.calc([], chart.indicator), [
    { symbols: [a, b] },
  ]);

  // A shorter list replaces the rows (no stale row of the removed symbol), and the new
  // feed wraps the indicator's own calc, not the previous feed.
  feedPerformance(chart, "performance", { symbols: [a] });
  const before = template.calls();
  assert.deepEqual(await chart.indicator.calc([], chart.indicator), [
    { symbols: [a] },
  ]);
  assert.equal(template.calls() - before, 1);

  // Every feed is a new calc, so klinecharts calculates the table again.
  assert.equal(chart.overrides.length, 2);
  assert.notEqual(chart.overrides[0]?.calc, chart.overrides[1]?.calc);
  assert.deepEqual(
    chart.overrides.map(({ id, name }) => [id, name]),
    [
      ["performance", "Performance"],
      ["performance", "Performance"],
    ]
  );
});

test("ending the feed gives Performance its own calc back", async () => {
  const template = givenData();
  const chart = chartWith(indicatorWith(template.calc));
  feedPerformance(chart, "performance", { symbols: [row("AAA", [1, 2])] });

  assert.equal(feedPerformance(chart, "performance", undefined), template.calc);
  assert.equal(chart.indicator.calc, template.calc);
  assert.deepEqual(await chart.indicator.calc([], chart.indicator), [
    undefined,
  ]);
});

test("a Performance indicator the chart does not have is not fed", () => {
  const chart = chartWith(indicatorWith(() => []));
  assert.equal(
    feedPerformance(chart, "missing", { symbols: [row("AAA", [1, 2])] }),
    null
  );
  assert.deepEqual(chart.overrides, []);
});
