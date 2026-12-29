import test from "node:test";
import assert from "node:assert/strict";

import { linearRegressionChannel } from "./linearRegressionChannel";
import { BARS, round } from "./technicalsFixture.test";

test("the channel of the last ten closes at ± 2 standard deviations", () => {
  const newestFirst = [...BARS].reverse();
  const channel = linearRegressionChannel({
    source: newestFirst.map((bar) => bar.close),
    high: newestFirst.map((bar) => bar.high),
    low: newestFirst.map((bar) => bar.low),
    length: 10,
    upper: { useDeviation: true, multiplier: 2 },
    lower: { useDeviation: true, multiplier: 2 },
  });
  const values =
    channel === undefined
      ? []
      : [
          channel.startPrice,
          channel.endPrice,
          channel.upperStartPrice,
          channel.upperEndPrice,
          channel.lowerStartPrice,
          channel.lowerEndPrice,
          channel.pearsonR,
        ];
  assert.deepEqual(
    round(values),
    [
      15.92727273, 21.87272727, 19.25373028, 25.19918483, 12.60081517,
      18.54626972, 0.7688841,
    ]
  );
});

test("without the deviation the bands sit at the largest high and low excursion", () => {
  const newestFirst = [...BARS].reverse();
  const channel = linearRegressionChannel({
    source: newestFirst.map((bar) => bar.close),
    high: newestFirst.map((bar) => bar.high),
    low: newestFirst.map((bar) => bar.low),
    length: 10,
    upper: { useDeviation: false, multiplier: 2 },
    lower: { useDeviation: false, multiplier: 2 },
  });
  const values = [channel?.upperStartPrice, channel?.lowerStartPrice];
  assert.deepEqual(round(values), [19.75, 12.21515152]);
});
