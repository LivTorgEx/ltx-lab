import assert from "node:assert/strict";
import { test } from "node:test";

import {
  CHART_FEATURES_BACKTEST,
  CHART_FEATURES_FULL,
  CHART_FEATURES_MINIMAL,
  resolveChartFeatures,
} from "./features";

test("a surface without features gets drawings, chart type, scale, screenshot and the name", () => {
  assert.deepEqual(resolveChartFeatures(undefined, true), {
    drawings: true,
    chartType: true,
    priceScale: true,
    screenshot: true,
    compare: false,
    replay: false,
    typeToSearch: false,
    symbolName: true,
  });
  assert.deepEqual(resolveChartFeatures({}, true), CHART_FEATURES_MINIMAL);
});

test("the backtest preset replays only data with a replay source", () => {
  const withSource = resolveChartFeatures(CHART_FEATURES_BACKTEST, true);
  const withoutSource = resolveChartFeatures(CHART_FEATURES_BACKTEST, false);

  assert.equal(withSource.replay, true);
  assert.equal(withoutSource.replay, false);
  assert.deepEqual(
    { ...withoutSource, replay: true },
    { ...CHART_FEATURES_BACKTEST }
  );
  assert.equal(withSource.compare, false);
});

test("the full preset turns every tool on, and a flag can switch one off", () => {
  assert.deepEqual(
    resolveChartFeatures(CHART_FEATURES_FULL, true),
    CHART_FEATURES_FULL
  );
  assert.deepEqual(
    resolveChartFeatures({ ...CHART_FEATURES_FULL, replay: false }, true),
    { ...CHART_FEATURES_FULL, replay: false }
  );
});

test("single flags change only themselves", () => {
  assert.deepEqual(resolveChartFeatures({ compare: true }, true), {
    ...CHART_FEATURES_MINIMAL,
    compare: true,
  });
  assert.deepEqual(resolveChartFeatures({ drawings: false }, false), {
    ...CHART_FEATURES_MINIMAL,
    drawings: false,
  });
  assert.equal(resolveChartFeatures({ replay: true }, false).replay, false);
});

test("type-to-search is on for the trade page preset only", () => {
  assert.equal(
    resolveChartFeatures(CHART_FEATURES_FULL, true).typeToSearch,
    true
  );
  assert.equal(
    resolveChartFeatures(CHART_FEATURES_BACKTEST, true).typeToSearch,
    false
  );
  assert.equal(
    resolveChartFeatures(CHART_FEATURES_MINIMAL, true).typeToSearch,
    false
  );
});

test("a surface that omits type-to-search gets the minimal default", () => {
  const { typeToSearch: _omitted, ...withoutFlag } = CHART_FEATURES_FULL;
  assert.equal(resolveChartFeatures(withoutFlag, true).typeToSearch, false);
  assert.equal(resolveChartFeatures(undefined, true).typeToSearch, false);
  assert.equal(
    resolveChartFeatures({ typeToSearch: true }, false).typeToSearch,
    true
  );
});

test("every preset shows the symbol name, and a surface can hide it", () => {
  assert.equal(
    resolveChartFeatures(CHART_FEATURES_FULL, true).symbolName,
    true
  );
  assert.equal(
    resolveChartFeatures(CHART_FEATURES_BACKTEST, true).symbolName,
    true
  );
  assert.equal(resolveChartFeatures(undefined, true).symbolName, true);
  assert.deepEqual(
    resolveChartFeatures(
      { ...CHART_FEATURES_FULL, typeToSearch: false, symbolName: false },
      true
    ),
    { ...CHART_FEATURES_FULL, typeToSearch: false, symbolName: false }
  );
});
