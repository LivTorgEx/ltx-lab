import assert from "node:assert/strict";
import { test } from "node:test";

import { CHART_PRICE_SOURCES } from "../types/client/chart";
import {
  PRICE_SOURCE_OPTIONS,
  isBarPriceSource,
  priceSourceValue,
} from "./priceSource";

const BAR = { open: 10, high: 16, low: 8, close: 13 };

test("hl2, hlc3, ohlc4 and hlcc4 are averages of the bar's prices", () => {
  assert.equal(priceSourceValue(BAR, "hl2"), (16 + 8) / 2);
  assert.equal(priceSourceValue(BAR, "hlc3"), (16 + 8 + 13) / 3);
  assert.equal(priceSourceValue(BAR, "ohlc4"), (10 + 16 + 8 + 13) / 4);
  assert.equal(priceSourceValue(BAR, "hlcc4"), (16 + 8 + 13 + 13) / 4);
});

test("open, high, low and close read the bar's own field", () => {
  assert.equal(priceSourceValue(BAR, "open"), 10);
  assert.equal(priceSourceValue(BAR, "high"), 16);
  assert.equal(priceSourceValue(BAR, "low"), 8);
  assert.equal(priceSourceValue(BAR, "close"), 13);
});

test("only the bar fields can be followed by the native line; the averages cannot", () => {
  assert.deepEqual(CHART_PRICE_SOURCES.filter(isBarPriceSource), [
    "open",
    "high",
    "low",
    "close",
  ]);
});

test("the Price source list offers every source once with a name", () => {
  assert.deepEqual(
    PRICE_SOURCE_OPTIONS.map((option) => option.value),
    [...CHART_PRICE_SOURCES]
  );
  for (const option of PRICE_SOURCE_OPTIONS) {
    assert.ok(option.label.length > 0, option.value);
  }
});
