import assert from "node:assert/strict";
import { test } from "node:test";
import type { KLineData } from "klinecharts";

import {
  DEFAULT_BOX_ATR_LENGTH,
  addVolume,
  atrValue,
  barVolume,
  boxSizeValue,
  ohlcPath,
  roundToTick,
  scaleVolume,
  tickDecimals,
  traditionalBoxSizePrefill,
} from "./boxSize";

function bar(close: number, range: number, index: number): KLineData {
  return {
    timestamp: index * 60_000,
    open: close,
    high: close + range / 2,
    low: close - range / 2,
    close,
  };
}

/** Bars whose true range is always `range` (equal closes). */
function flatBars(count: number, close: number, range: number): KLineData[] {
  return Array.from({ length: count }, (_, index) => bar(close, range, index));
}

test("ATR box size: the last ATR value, rounded to the tick size", () => {
  const bars = flatBars(20, 2_000, 2.3);
  assert.ok(Math.abs((atrValue(bars, 14) ?? 0) - 2.3) < 1e-9);
  assert.equal(boxSizeValue({ kind: "atr", length: 14 }, bars, 0.5), 2.5);
  assert.ok(
    Math.abs(
      (boxSizeValue({ kind: "atr", length: 14 }, bars, null) ?? 0) - 2.3
    ) < 1e-9
  );
  // The ATR follows the newer bars: wider bars at the end raise it.
  const wider = [
    ...bars,
    ...flatBars(30, 2_000, 6).map((item, index) => ({
      ...item,
      timestamp: (20 + index) * 60_000,
    })),
  ];
  assert.ok((boxSizeValue({ kind: "atr", length: 14 }, wider, 0.5) ?? 0) > 5);
});

test("Traditional box size: the typed size, ATR(14) until one is typed", () => {
  const bars = flatBars(20, 2_000, 4);
  assert.equal(boxSizeValue({ kind: "traditional", size: 7 }, bars, 0.5), 7);
  assert.equal(boxSizeValue({ kind: "traditional", size: null }, bars, 0.5), 4);
  assert.equal(DEFAULT_BOX_ATR_LENGTH, 14);
  assert.equal(traditionalBoxSizePrefill(bars, 0.5), 4);
});

test("Percentage box size: that percent of the last close, rounded to the tick", () => {
  const bars = [...flatBars(3, 2_000, 4), bar(2_510, 4, 3)];
  assert.equal(
    boxSizeValue({ kind: "percentage", percent: 1 }, bars, 0.25),
    25.0
  );
  assert.equal(boxSizeValue({ kind: "percentage", percent: 1 }, bars, 1), 25);
  assert.equal(
    boxSizeValue({ kind: "percentage", percent: 0.1 }, bars, 0.5),
    2.5
  );
});

test("no box size without bars or above zero", () => {
  assert.equal(boxSizeValue({ kind: "atr", length: 14 }, [], 0.5), null);
  assert.equal(boxSizeValue({ kind: "percentage", percent: 1 }, [], 0.5), null);
  assert.equal(
    boxSizeValue({ kind: "percentage", percent: 0 }, flatBars(3, 10, 1), null),
    null
  );
  assert.equal(
    boxSizeValue({ kind: "traditional", size: 0 }, flatBars(3, 10, 1), null),
    null
  );
});

test("tick rounding keeps at least one tick and prints without float noise", () => {
  assert.equal(roundToTick(0.1 + 0.2, 0.1), 0.3);
  assert.equal(roundToTick(0.0001, 0.01), 0.01);
  assert.equal(roundToTick(12.345, null), 12.345);
  assert.equal(tickDecimals(0.001), 3);
  assert.equal(tickDecimals(1e-7), 7);
  assert.equal(tickDecimals(5), 0);
});

test("the price path inside a bar: low first on an up bar, high first on a down bar", () => {
  assert.deepEqual(
    ohlcPath({ open: 10, high: 14, low: 8, close: 12 }),
    [10, 8, 14, 12]
  );
  assert.deepEqual(
    ohlcPath({ open: 12, high: 14, low: 8, close: 10 }),
    [12, 14, 8, 10]
  );
});

test("a bar's volume is shared without loss", () => {
  const volume = barVolume({
    timestamp: 0,
    open: 1,
    high: 1,
    low: 1,
    close: 1,
    volume: 9,
    buy: 6,
    sell: 3,
  });
  const total = { volume: 0, buy: 0, sell: 0 };
  [0, 1].forEach(() => addVolume(total, scaleVolume(volume, 1 / 2)));
  assert.deepEqual(total, { volume: 9, buy: 6, sell: 3 });
  assert.deepEqual(
    barVolume({ timestamp: 0, open: 1, high: 1, low: 1, close: 1 }),
    { volume: 0, buy: 0, sell: 0 }
  );
});
