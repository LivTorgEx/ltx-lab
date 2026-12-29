import assert from "node:assert/strict";
import { test } from "node:test";

import type {
  ChartSettings,
  ChartSettingsCompare,
} from "../types/client/chart";
import { CHART_SETTINGS_DF } from "./chart";
import { retainEqualSettings } from "./retainEqualSettings";

/** The settings as a reload from storage gives them: equal content, every object new. */
function reloaded(settings: ChartSettings): ChartSettings {
  return structuredClone(settings);
}

const COMPARE: ChartSettingsCompare = {
  symbolKey: "EXCHANGE#BASE-QUOTE#SWAP",
  mode: "same_percent",
  visible: true,
  priceSource: "close",
};

const STORED: ChartSettings = {
  ...CHART_SETTINGS_DF,
  compare: [COMPARE],
  orderHistory: { show: true },
  position: { showFinished: true },
};

test("an equal reload keeps the previous settings object", () => {
  assert.equal(retainEqualSettings(STORED, reloaded(STORED)), STORED);
});

test("a Historical orders toggle changes only that field's object", () => {
  const next = reloaded({ ...STORED, orderHistory: { show: false } });
  const result = retainEqualSettings(STORED, next);

  assert.notEqual(result, STORED);
  assert.deepEqual(result, next);
  assert.equal(result.orderHistory, next.orderHistory);
  assert.equal(result.compare, STORED.compare);
  assert.equal(result.indicators, STORED.indicators);
  assert.equal(result.drawings, STORED.drawings);
  assert.equal(result.display, STORED.display);
  assert.equal(result.position, STORED.position);
});

test("a changed value inside a nested field takes the reloaded field", () => {
  const next = reloaded({
    ...STORED,
    compare: [{ ...COMPARE, visible: false }],
  });
  const result = retainEqualSettings(STORED, next);

  assert.equal(result.compare, next.compare);
  assert.deepEqual(result.compare, [{ ...COMPARE, visible: false }]);
  assert.equal(result.orderHistory, STORED.orderHistory);
});

test("a changed timeframe is taken", () => {
  const next = reloaded({ ...STORED, timeframe: STORED.timeframe * 60 });
  const result = retainEqualSettings(STORED, next);

  assert.equal(result.timeframe, STORED.timeframe * 60);
  assert.equal(result.favoriteTimeframes, STORED.favoriteTimeframes);
});
