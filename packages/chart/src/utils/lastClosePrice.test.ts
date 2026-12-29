import assert from "node:assert/strict";
import { test } from "node:test";
import type { KLineData } from "klinecharts";

import { lastClosePrice } from "./lastClosePrice";

const T0 = Date.UTC(2026, 11, 24);

function bar(minute: number, close: number, rawClose?: number): KLineData {
  return {
    timestamp: T0 + minute * 60_000,
    open: close,
    high: close,
    low: close,
    close,
    ...(rawClose === undefined ? {} : { rawClose }),
  };
}

test("the last price is the close of the chart's last bar", () => {
  const chart = { getDataList: () => [bar(0, 90), bar(1, 101.5)] };
  assert.equal(lastClosePrice(chart), 101.5);
});

test("a Heikin Ashi bar gives its real close, not the averaged one", () => {
  const chart = { getDataList: () => [bar(0, 90, 92), bar(1, 100.25, 104)] };
  assert.equal(lastClosePrice(chart), 104);
});

test("there is no last price before the bars load or without a chart", () => {
  assert.equal(lastClosePrice({ getDataList: () => [] }), null);
  assert.equal(lastClosePrice(null), null);
});
