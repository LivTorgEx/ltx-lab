import { test } from "node:test";
import assert from "node:assert/strict";

import {
  compareBaseFromParams,
  compareBaseIndex,
  compareInRange,
  compareRange,
  compareSeries,
  joinComparePrices,
  sameCompareRange,
  type CompareBar,
  type CompareMainBar,
  type CompareSeriesOptions,
} from "./compareSeries";

const MINUTE = 60_000;

/** Same % scale on the close (today's compare). */
const SAME_CLOSE: CompareSeriesOptions = { source: "close", rebase: true };

/** Bars with only a close (open, high and low equal it). */
function bars(closes: readonly number[], start = 0): CompareBar[] {
  return closes.map((close, index) => ({
    timestamp: start + index * MINUTE,
    open: close,
    high: close,
    low: close,
    close,
  }));
}

function bar(timestamp: number, close: number): CompareBar {
  return { timestamp, open: close, high: close, low: close, close };
}

function joinCompareCloses(
  main: readonly CompareBar[],
  compare: readonly CompareBar[]
): (number | null)[] {
  return joinComparePrices(main, compare, "close");
}

test("compare closes join by exact time and forward-fill only after the first compare bar", () => {
  const main = bars([10, 11, 12, 13, 14, 15]);
  // Listed at bar 2, no bar at 4 (gap), a bar between main times is used at the next main bar.
  const compare: CompareBar[] = [
    bar(2 * MINUTE, 100),
    bar(3 * MINUTE, 110),
    bar(4.5 * MINUTE, 120),
  ];

  assert.deepEqual(joinCompareCloses(main, compare), [
    null,
    null,
    100,
    110,
    110,
    120,
  ]);
});

test("compare bars without a positive close are skipped", () => {
  const main = bars([10, 11, 12]);
  const compare = bars([0, Number.NaN, 50]);

  assert.deepEqual(joinCompareCloses(main, compare), [null, null, 50]);
});

test("the series is rebased at the visible base bar, so both read 0 % there", () => {
  const main = bars([100, 102, 104, 106]);
  const compare = bars([20, 21, 22, 23]);
  const base = { from: MINUTE, to: 3 * MINUTE };

  const series = compareSeries(main, compare, base, SAME_CLOSE);

  // k = 1: scale = 102 / 21.
  assert.equal(series[1]?.value, 102);
  assert.ok(Math.abs((series[3]?.value ?? 0) - (23 * 102) / 21) < 1e-9);
  assert.ok(Math.abs((series[0]?.value ?? 0) - (20 * 102) / 21) < 1e-9);
  // The compare's change from the base equals its own change.
  const change = ((series[3]?.value ?? 0) - 102) / 102;
  assert.ok(Math.abs(change - (23 / 21 - 1)) < 1e-12);
  assert.deepEqual(
    series.map((value) => value.price),
    [20, 21, 22, 23]
  );
  assert.equal(series[1]?.percent, 0);
  assert.ok(Math.abs((series[3]?.percent ?? 0) - (23 / 21 - 1) * 100) < 1e-9);
});

test("a symbol listed inside the visible bars starts on the main line at its first bar", () => {
  const main = bars([100, 101, 102, 103, 104]);
  const compare = bars([50, 55], 3 * MINUTE);

  const series = compareSeries(
    main,
    compare,
    { from: 0, to: 4 * MINUTE },
    SAME_CLOSE
  );

  assert.equal(
    compareBaseIndex(main, joinCompareCloses(main, compare), {
      from: 0,
      to: 4 * MINUTE,
    }),
    3
  );
  assert.deepEqual(
    series.map((value) => value.value),
    [null, null, null, 103, (55 * 103) / 50]
  );
});

test("the base moves with the visible range", () => {
  const main = bars([100, 110, 120]);
  const compare = bars([10, 20, 30]);

  const atFirst = compareSeries(
    main,
    compare,
    { from: 0, to: 2 * MINUTE },
    SAME_CLOSE
  );
  const atSecond = compareSeries(
    main,
    compare,
    { from: MINUTE, to: 2 * MINUTE },
    SAME_CLOSE
  );

  assert.equal(atFirst[0]?.value, 100);
  assert.equal(atFirst[2]?.value, 300);
  assert.equal(atSecond[1]?.value, 110);
  assert.equal(atSecond[2]?.value, 165);
});

test("without compare data on the visible bars every value is null", () => {
  const main = bars([100, 101, 102, 103]);
  // Listed after the last visible bar.
  const compare = bars([10, 11], 3 * MINUTE);
  const base = { from: 0, to: 2 * MINUTE };

  const series = compareSeries(main, compare, base, SAME_CLOSE);

  assert.ok(series.every((value) => value.value === null));
  assert.equal(series[3]?.price, 10);
  assert.equal(compareInRange(compare, base, "close"), false);
  assert.deepEqual(
    compareSeries(main, [], base, SAME_CLOSE).map((value) => value.value),
    [null, null, null, null]
  );
  assert.equal(compareInRange([], base, "close"), false);
});

test("compareInRange follows the same rule as the base bar", () => {
  const main = bars([100, 101, 102, 103, 104, 105]);
  const compares: CompareBar[][] = [
    [],
    bars([10]),
    bars([10, 11], 2 * MINUTE),
    bars([10], 4 * MINUTE),
    bars([10], 5 * MINUTE),
    [bar(3.5 * MINUTE, 10)],
    bars([0, 10], 3 * MINUTE),
  ];
  const bases = [
    { from: 0, to: 2 * MINUTE },
    { from: MINUTE, to: 4 * MINUTE },
    { from: 3 * MINUTE, to: 5 * MINUTE },
  ];

  for (const compare of compares) {
    for (const base of bases) {
      const closes = joinCompareCloses(main, compare);
      assert.equal(
        compareInRange(compare, base, "close"),
        compareBaseIndex(main, closes, base) !== null,
        JSON.stringify({ compare, base })
      );
    }
  }
});

test("the price source picks the bar value the series draws and rebases", () => {
  const main = bars([100, 100, 100]);
  const compare: CompareBar[] = [
    { timestamp: 0, open: 10, high: 14, low: 8, close: 12 },
    { timestamp: MINUTE, open: 12, high: 18, low: 11, close: 15 },
    { timestamp: 2 * MINUTE, open: 15, high: 16, low: 0, close: 13 },
  ];
  const base = { from: 0, to: 2 * MINUTE };

  assert.deepEqual(joinComparePrices(main, compare, "open"), [10, 12, 15]);
  assert.deepEqual(joinComparePrices(main, compare, "high"), [14, 18, 16]);
  // A low of 0 is no price: the last positive low is kept.
  assert.deepEqual(joinComparePrices(main, compare, "low"), [8, 11, 11]);
  const highs = compareSeries(main, compare, base, {
    source: "high",
    rebase: true,
  });
  assert.deepEqual(
    highs.map((value) => value.value),
    [100, (100 * 18) / 14, (100 * 16) / 14]
  );
  assert.equal(compareInRange(compare.slice(2), base, "low"), false);
  assert.equal(compareInRange(compare.slice(2), base, "open"), true);
});

test("on its own scale or pane the series draws the compare's prices, with or without a base", () => {
  const main = bars([100, 102, 104]);
  const compare = bars([20, 21, 22], MINUTE);
  const own: CompareSeriesOptions = { source: "close", rebase: false };

  const withBase = compareSeries(
    main,
    compare,
    { from: MINUTE, to: 2 * MINUTE },
    own
  );
  assert.deepEqual(
    withBase.map((value) => value.value),
    [null, 20, 21]
  );
  assert.deepEqual(
    withBase.map((value) =>
      value.percent === null ? null : Number(value.percent.toFixed(9))
    ),
    [null, 0, 5]
  );
  // Before the first calc params arrive there is no base: prices still draw, no change.
  const noBase = compareSeries(main, compare, null, own);
  assert.deepEqual(
    noBase.map((value) => value.value),
    [null, 20, 21]
  );
  assert.ok(noBase.every((value) => value.percent === null));
  assert.ok(
    compareSeries(main, compare, null, SAME_CLOSE).every(
      (value) => value.value === null
    )
  );
});

test("the base comes from two finite calc params", () => {
  assert.deepEqual(compareBaseFromParams([1, 2]), { from: 1, to: 2 });
  assert.equal(compareBaseFromParams([]), null);
  assert.equal(compareBaseFromParams([1]), null);
  assert.equal(compareBaseFromParams(["1", 2]), null);
  assert.equal(compareBaseFromParams([1, Number.POSITIVE_INFINITY]), null);
});

test("the compare range reads the percent base bar at the visible `from`", () => {
  const data = bars([1, 2, 3, 4, 5], 10 * MINUTE);

  assert.deepEqual(compareRange({ from: 1, to: 4 }, data), {
    first: 10 * MINUTE,
    last: 14 * MINUTE,
    from: 11 * MINUTE,
    to: 13 * MINUTE,
  });
  // Empty space after the last bar: `to` is clamped to the bar count.
  assert.deepEqual(compareRange({ from: 2, to: 5 }, data), {
    first: 10 * MINUTE,
    last: 14 * MINUTE,
    from: 12 * MINUTE,
    to: 14 * MINUTE,
  });
  assert.equal(compareRange({ from: 0, to: 0 }, []), null);
  assert.equal(compareRange({ from: 0, to: 0 }, data)?.to, 10 * MINUTE);
});

test("forecast candles have no compare price, so the line stops at the last real bar", () => {
  const main: (CompareBar & CompareMainBar)[] = [
    ...bars([10, 11, 12]),
    { ...bar(3 * MINUTE, 13), forecast: true },
    { ...bar(4 * MINUTE, 14), forecast: true },
  ];
  // The compare has real bars at the forecast times too; none of them is carried onto it.
  const compare = bars([100, 101, 102, 103, 104]);

  assert.deepEqual(joinCompareCloses(main, compare), [
    100,
    101,
    102,
    null,
    null,
  ]);
  const series = compareSeries(
    main,
    compare,
    { from: 0, to: 4 * MINUTE },
    SAME_CLOSE
  );
  assert.deepEqual(
    series.map(({ value }) => value),
    [10, 10.1, 10.2, null, null]
  );
});

test("the compare range reads only the real bars before forecast candles", () => {
  const data = bars([1, 2, 3, 4, 5], 10 * MINUTE);

  // Three real bars, two forecast candles; the view reaches the forecast end.
  assert.deepEqual(compareRange({ from: 1, to: 5 }, data, 3), {
    first: 10 * MINUTE,
    last: 12 * MINUTE,
    from: 11 * MINUTE,
    to: 12 * MINUTE,
  });
  // Only forecast candles on screen: the base is the last real bar.
  assert.deepEqual(compareRange({ from: 3, to: 5 }, data, 3), {
    first: 10 * MINUTE,
    last: 12 * MINUTE,
    from: 12 * MINUTE,
    to: 12 * MINUTE,
  });
  assert.equal(compareRange({ from: 0, to: 2 }, data, 0), null);
});

test("compare ranges are equal when every bar time is", () => {
  const range = { first: 1, last: 4, from: 2, to: 3 };

  assert.equal(sameCompareRange(range, { ...range }), true);
  assert.equal(sameCompareRange(range, { ...range, to: 4 }), false);
  assert.equal(sameCompareRange(null, null), true);
  assert.equal(sameCompareRange(range, null), false);
});
