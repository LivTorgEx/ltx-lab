import assert from "node:assert/strict";
import { test } from "node:test";

import type { KLineData } from "klinecharts";

import { toHeikinAshi } from "../display/heikinAshi";
import {
  forecastDataList,
  forecastStart,
  lastRealBar,
  realBarCount,
  restIndex,
  restoredBars,
  withHeldBar,
} from "./forecastData";

const MINUTE = 60_000;

function bar(timestamp: number, close: number): KLineData {
  return { timestamp, open: close - 1, high: close + 1, low: close - 2, close };
}

function forecastBar(timestamp: number, close: number): KLineData {
  return { ...bar(timestamp, close), forecast: true };
}

/** Real bars at minutes 0 … `count − 1`, closing at 10, 11, … */
function realBars(count: number, start = 0): KLineData[] {
  return Array.from({ length: count }, (_, index) =>
    bar((start + index) * MINUTE, 10 + start + index)
  );
}

test("the real part ends at the first forecast candle; without one it is every bar", () => {
  const real = realBars(5);
  const list = [
    ...real,
    forecastBar(5 * MINUTE, 30),
    forecastBar(6 * MINUTE, 31),
  ];

  assert.equal(realBarCount(list), 5);
  assert.equal(lastRealBar(list), real[4]);
  assert.equal(restIndex(list), 4);
  assert.equal(forecastStart(list), 5 * MINUTE);

  assert.equal(realBarCount(real), 5);
  assert.equal(lastRealBar(real), real[4]);
  assert.equal(restIndex(real), null, "the legend rests on the last bar");
  assert.equal(forecastStart(real), null);

  assert.equal(realBarCount([]), 0);
  assert.equal(lastRealBar([]), undefined);
  // Only forecast candles (the real part not loaded): nothing real.
  assert.equal(realBarCount([forecastBar(0, 1)]), 0);
});

test("an older page prepended before the real part keeps the forecast as the suffix", () => {
  const list = [...realBars(3, 2), forecastBar(5 * MINUTE, 30)];
  const paged = [...realBars(2), ...list];

  assert.equal(realBarCount(paged), 5);
  assert.equal(lastRealBar(paged)?.timestamp, 4 * MINUTE);
});

test("a held live bar replaces the last one at its time, adds a newer one and drops an older one", () => {
  const held = [bar(0, 10), bar(MINUTE, 11)];

  assert.deepEqual(withHeldBar(held, bar(MINUTE, 12)), [
    bar(0, 10),
    bar(MINUTE, 12),
  ]);
  assert.deepEqual(withHeldBar(held, bar(2 * MINUTE, 13)), [
    ...held,
    bar(2 * MINUTE, 13),
  ]);
  assert.deepEqual(withHeldBar(held, bar(0, 9)), held);
  assert.deepEqual(withHeldBar([], bar(0, 9)), [bar(0, 9)]);
});

test("after the forecast the held bars follow the real part; one at the last real time replaces it", () => {
  const prefix = realBars(3);

  // The live bar of minute 2 grew while held; minute 3 opened after it; an older one is dropped.
  const restored = restoredBars(
    prefix,
    [bar(MINUTE, 99), bar(2 * MINUTE, 20), bar(3 * MINUTE, 21)],
    false
  );
  assert.equal(restored.kept, 2, "the bar of minute 2 is replaced");
  assert.deepEqual(restored.list, [
    prefix[0],
    prefix[1],
    bar(2 * MINUTE, 20),
    bar(3 * MINUTE, 21),
  ]);

  const newer = restoredBars(prefix, [bar(3 * MINUTE, 21)], false);
  assert.equal(newer.kept, 3);
  assert.deepEqual(newer.list, [...prefix, bar(3 * MINUTE, 21)]);

  const none = restoredBars(prefix, [], false);
  assert.equal(none.kept, 3);
  assert.deepEqual(none.list, prefix);
});

test("with Heikin Ashi the held bars and the forecast candles continue the chain of the real part", () => {
  const prefix = toHeikinAshi(realBars(3));
  const last = prefix[2];

  const restored = restoredBars(
    prefix,
    [bar(2 * MINUTE, 20), bar(3 * MINUTE, 21)],
    true
  );
  assert.equal(restored.kept, 2);
  assert.deepEqual(
    restored.list,
    [
      prefix[0],
      prefix[1],
      ...toHeikinAshi([bar(2 * MINUTE, 20), bar(3 * MINUTE, 21)], prefix[1]),
    ],
    "the replaced bar chains from the bar before it"
  );
  assert.equal(restored.list[3]?.rawClose, 21);

  const candles = [forecastBar(3 * MINUTE, 30), forecastBar(4 * MINUTE, 31)];
  const drawn = forecastDataList(prefix, candles, true);
  assert.deepEqual(drawn, toHeikinAshi(candles, last));
  assert.equal(drawn[0]?.rawClose, 30);
  assert.ok(drawn.every(({ forecast }) => forecast === true));
  assert.deepEqual(forecastDataList(prefix, candles, false), candles);
});
