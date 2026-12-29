import assert from "node:assert/strict";
import { test } from "node:test";
import type { Indicator, IndicatorCreate, KLineData } from "klinecharts";

import type { IntrabarIndicatorData } from "../indicators/volumeProfiles";
import { feedIndicator } from "./IntrabarDataLoader";

type IndicatorCalc = Indicator["calc"];

function indicatorWith(calc: IndicatorCalc): Indicator {
  return {
    id: "profile",
    paneId: "candle_pane",
    yAxisId: "price",
    name: "Visible range volume profile",
    shortName: "VRVP",
    precision: 2,
    calcParams: [0, 24],
    shouldOhlc: false,
    shouldFormatBigNumber: false,
    visible: true,
    zLevel: 0,
    extendData: undefined,
    series: "price",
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

const BARS: KLineData[] = [
  { timestamp: 0, open: 1, high: 2, low: 0.5, close: 1.5, volume: 3 },
];

test("a fed indicator's template calc reads the bars as extendData", async () => {
  let calls = 0;
  const template: IndicatorCalc = (dataList, current) => {
    calls += 1;
    return [current.extendData, current.calcParams, dataList.length];
  };
  const chart = chartWith(indicatorWith(template));
  const first: IntrabarIndicatorData = {
    bars: BARS,
    timeframe: 60,
    tickSize: 0.1,
  };
  const second: IntrabarIndicatorData = {
    bars: [],
    timeframe: 60,
    tickSize: 0.1,
  };

  assert.notEqual(feedIndicator(chart, "profile", first), null);
  assert.deepEqual(await chart.indicator.calc([...BARS], chart.indicator), [
    first,
    [0, 24],
    1,
  ]);
  // A new feed wraps the template again, not the previous feed.
  feedIndicator(chart, "profile", second);
  calls = 0;
  assert.deepEqual(await chart.indicator.calc([], chart.indicator), [
    second,
    [0, 24],
    0,
  ]);
  assert.equal(calls, 1);
  assert.deepEqual(
    chart.overrides.map(({ id, name }) => [id, name]),
    [
      ["profile", "Visible range volume profile"],
      ["profile", "Visible range volume profile"],
    ]
  );
});

test("ending the feed gives the indicator its template calc back", () => {
  const template: IndicatorCalc = () => [];
  const chart = chartWith(indicatorWith(template));
  feedIndicator(chart, "profile", {
    bars: BARS,
    timeframe: 60,
    tickSize: null,
  });
  assert.notEqual(chart.indicator.calc, template);
  assert.equal(feedIndicator(chart, "profile", undefined), template);
  assert.equal(chart.indicator.calc, template);
});

test("an indicator the chart does not have is not fed", () => {
  const chart = chartWith(indicatorWith(() => []));
  assert.equal(
    feedIndicator(chart, "missing", {
      bars: BARS,
      timeframe: 60,
      tickSize: null,
    }),
    null
  );
  assert.deepEqual(chart.overrides, []);
});
