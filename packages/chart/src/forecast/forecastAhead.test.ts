import assert from "node:assert/strict";
import { test } from "node:test";

import type { KLineData } from "klinecharts";

import {
  createChartRangeCache,
  forecastAhead,
  readChartRange,
  registerForecastAhead,
  type ForecastAhead,
} from "./forecastAhead";

const MINUTE = 60_000;
const T0 = Date.UTC(2026, 2, 2, 10);

function bar(minute: number): KLineData {
  return {
    timestamp: T0 + minute * MINUTE,
    open: 50 + minute,
    high: 51 + minute,
    low: 49 + minute,
    close: 50 + minute,
    volume: 1 + minute,
  };
}

/** A chart whose data is `data`. */
function chartOf(data: KLineData[]) {
  return { getDataList: () => data };
}

/** Candles ahead from minute `start`, built on request; `requests` lists the requests. */
function aheadFrom(start: number) {
  const requests: [number, number][] = [];
  const ahead: ForecastAhead = {
    start: T0 + start * MINUTE,
    endClose: 99,
    candles: (from, to) => {
      requests.push([from, to]);
      return Array.from({ length: 100 }, (_, index) =>
        bar(start + index)
      ).filter(({ timestamp }) => timestamp >= from && timestamp <= to);
    },
  };
  return { ahead, requests };
}

/** The bars of minutes 0 to 9. */
const DATA = Array.from({ length: 10 }, (_, index) => bar(index));

test("without candles ahead a drawing reads the chart data itself", () => {
  const chart = chartOf(DATA);
  const cache = createChartRangeCache<readonly KLineData[]>();
  const read = readChartRange(
    cache,
    chart,
    {},
    { from: T0 + 2 * MINUTE, to: T0 + 30 * MINUTE, inputs: "" },
    (bars) => bars
  );
  assert.equal(forecastAhead(chart), null);
  assert.equal(read, DATA);
});

test("a range that reaches past the data reads its data bars and the candles ahead in it", () => {
  const chart = chartOf(DATA);
  const { ahead, requests } = aheadFrom(10);
  const unregister = registerForecastAhead(chart, () => ahead);
  const cache = createChartRangeCache<readonly KLineData[]>();
  const owner = {};
  const range = { from: T0 + 30 * MINUTE, to: T0 + 4 * MINUTE, inputs: "" };

  const read = readChartRange(cache, chart, owner, range, (bars) => bars);
  assert.deepEqual(
    read.map(({ timestamp }) => (timestamp - T0) / MINUTE),
    Array.from({ length: 27 }, (_, index) => 4 + index),
    "minutes 4 to 30, in either order of the points"
  );
  assert.deepEqual(requests, [[T0 + 4 * MINUTE, T0 + 30 * MINUTE]]);

  assert.equal(
    readChartRange(
      cache,
      chart,
      owner,
      { from: T0 + 2 * MINUTE, to: T0 + 9 * MINUTE, inputs: "" },
      (bars) => bars
    ),
    DATA,
    "a range inside the data reads the data itself"
  );
  unregister();
  assert.equal(forecastAhead(chart), null);
});

test("a drawing reads again only when its range, its inputs, the data or the candles ahead change", () => {
  let data = DATA;
  const chart = { getDataList: () => data };
  let state = aheadFrom(10);
  const unregister = registerForecastAhead(chart, () => state.ahead);
  const cache = createChartRangeCache<number>();
  const owner = {};
  let reads = 0;
  const volume = (range: { from: number; to: number; inputs: string }) =>
    readChartRange(cache, chart, owner, range, (bars) => {
      reads += 1;
      return bars.reduce((sum, { volume: v }) => sum + (v ?? 0), 0);
    });
  const range = { from: T0 + 5 * MINUTE, to: T0 + 20 * MINUTE, inputs: "a" };

  const first = volume(range);
  assert.equal(volume(range), first, "the kept value");
  assert.equal(reads, 1, "nothing changed: no read");

  volume({ ...range, to: T0 + 21 * MINUTE });
  volume({ ...range, to: T0 + 21 * MINUTE, inputs: "b" });
  assert.equal(reads, 3, "a moved point and other inputs read again");

  data = [...DATA];
  volume({ ...range, to: T0 + 21 * MINUTE, inputs: "b" });
  state = aheadFrom(10);
  volume({ ...range, to: T0 + 21 * MINUTE, inputs: "b" });
  assert.equal(reads, 5, "new data and new candles ahead read again");

  assert.equal(
    readChartRange(cache, chart, {}, range, () => 0),
    0,
    "each drawing keeps its own value"
  );
  unregister();
});
