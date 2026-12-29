import test from "node:test";
import assert from "node:assert/strict";

import { RsiDivergence, type RsiDivergenceOptions } from "./rsiDivergence";
import { WAVE_BARS } from "./technicalsFixture.test";

function pivots(options: RsiDivergenceOptions) {
  const indicator = new RsiDivergence(options);
  return WAVE_BARS.flatMap((bar, index) => {
    const row = indicator.next(bar.close, bar.high, bar.low);
    return (["low", "high"] as const).flatMap((kind) => {
      const pivot = row[kind];
      return pivot === undefined
        ? []
        : [
            [
              index,
              kind,
              index - pivot.barsBack,
              Number(pivot.value.toFixed(8)),
              pivot.regular,
              pivot.hidden,
              pivot.previous === undefined
                ? undefined
                : index - pivot.previous.barsBack,
            ],
          ];
    });
  });
}

test("short lookbacks find hidden bullish lows and bearish highs on the wave", () => {
  assert.deepEqual(
    pivots({
      rsiLength: 5,
      lookbackLeft: 2,
      lookbackRight: 2,
      rangeLower: 2,
      rangeUpper: 30,
    }),
    [
      [11, "low", 9, 28.78462639, false, false, undefined],
      [17, "high", 15, 82.98792863, false, false, undefined],
      [23, "low", 21, 24.63604782, false, true, 9],
      [29, "high", 27, 82.25381131, true, false, 15],
      [35, "low", 33, 23.99867357, false, true, 21],
      [41, "high", 39, 82.03225372, true, false, 27],
      [47, "low", 45, 23.79033015, false, true, 33],
    ]
  );
});

test("the default inputs find the pivots but no divergence", () => {
  const rows = pivots({
    rsiLength: 14,
    lookbackLeft: 5,
    lookbackRight: 5,
    rangeLower: 5,
    rangeUpper: 60,
  });
  assert.deepEqual(
    rows.map((row) => row.slice(0, 6)),
    [
      [26, "low", 21, 43.11807348, false, false],
      [32, "high", 27, 64.73845662, false, false],
      [38, "low", 33, 43.28050799, false, false],
      [44, "high", 39, 64.92933589, false, false],
    ]
  );
});

test("a previous pivot outside the lookback range gives no divergence", () => {
  const rows = pivots({
    rsiLength: 5,
    lookbackLeft: 2,
    lookbackRight: 2,
    rangeLower: 2,
    rangeUpper: 10,
  });
  // Pivots are 12 bars apart: 11 bars since the bar after the last one.
  assert.ok(rows.every((row) => row[4] === false && row[5] === false));
});
