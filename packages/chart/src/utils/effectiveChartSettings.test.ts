import assert from "node:assert/strict";
import { test } from "node:test";

import type { ChartSettings } from "../types/client/chart";
import {
  CHART_FEATURES_FULL,
  CHART_FEATURES_MINIMAL,
} from "../types/client/features";
import { CHART_SETTINGS_DF } from "./chart";
import { effectiveChartSettings } from "./effectiveChartSettings";

const HOUR = 3_600;
const MINUTE = 60;

function stored(update: Partial<ChartSettings> = {}): ChartSettings {
  return {
    ...CHART_SETTINGS_DF,
    schemaVersion: 1,
    timeframe: HOUR,
    favoriteTimeframes: [MINUTE, HOUR],
    indicators: [],
    orderBook: { show: true },
    orderHistory: { show: true },
    position: { showFinished: false },
    klinechart: { mode: "normal" },
    chartType: "heikin_ashi",
    priceScale: "log",
    compare: [
      {
        symbolKey: "EXCHANGE#BASE-QUOTE#SWAP",
        mode: "same_percent",
        visible: true,
        priceSource: "close",
      },
    ],
    drawings: { ...CHART_SETTINGS_DF.drawings, visible: true },
    ...update,
  };
}

test("a chart with every tool draws the stored settings as they are", () => {
  const settings = stored();

  assert.equal(
    effectiveChartSettings(settings, HOUR, CHART_FEATURES_FULL),
    settings
  );
});

test("a turned-off tool draws its default and keeps the stored value", () => {
  const settings = stored();
  const drawn = effectiveChartSettings(settings, HOUR, {
    chartType: false,
    priceScale: false,
    compare: false,
  });

  assert.equal(drawn.chartType, "candles");
  assert.equal(drawn.priceScale, "linear");
  assert.deepEqual(drawn.compare, []);
  assert.equal(drawn.timeframe, HOUR);
  assert.deepEqual(drawn.drawings, settings.drawings);
  assert.equal(settings.chartType, "heikin_ashi");
  assert.equal(settings.priceScale, "log");
  assert.deepEqual(settings.compare, [
    {
      symbolKey: "EXCHANGE#BASE-QUOTE#SWAP",
      mode: "same_percent",
      visible: true,
      priceSource: "close",
    },
  ]);
});

test("the minimal preset keeps chart type and scale but drops compares", () => {
  const drawn = effectiveChartSettings(stored(), HOUR, CHART_FEATURES_MINIMAL);

  assert.equal(drawn.chartType, "heikin_ashi");
  assert.equal(drawn.priceScale, "log");
  assert.deepEqual(drawn.compare, []);
});

test("the timeframe in effect replaces an unsupported stored one", () => {
  const settings = stored({ chartType: "candles", compare: [] });
  const drawn = effectiveChartSettings(settings, MINUTE, CHART_FEATURES_FULL);

  assert.equal(drawn.timeframe, MINUTE);
  assert.equal(settings.timeframe, HOUR);
  assert.notEqual(drawn, settings);
});

test("defaults that equal the stored values keep the stored object", () => {
  const settings = stored({
    chartType: "candles",
    priceScale: "linear",
    compare: [],
  });

  assert.equal(
    effectiveChartSettings(settings, HOUR, {
      chartType: false,
      priceScale: false,
      compare: true,
    }),
    settings
  );
});
