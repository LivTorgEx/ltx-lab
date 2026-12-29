import test from "node:test";
import assert from "node:assert/strict";

import { VolumeWeightedMovingAverage } from "./volumeWeightedMovingAverage";

const round = (values: readonly (number | undefined)[]) =>
  values.map((value) =>
    value === undefined ? undefined : Number(value.toFixed(8))
  );
const closes = [10, 11, 13, 12, 15, 14, 16, 18, 17, 19];

const volumes = [100, 200, 150, 300, 250, 100, 400, 350, 200, 300];

test("VWMA divides the summed close × volume by the summed volume", () => {
  // Bar 2: (1000 + 2200 + 1950) / 450.
  const vwma = new VolumeWeightedMovingAverage(3);
  assert.deepEqual(
    round(closes.map((close, i) => vwma.next(close, volumes[i] ?? 0))),
    [
      undefined,
      undefined,
      11.44444444,
      11.92307692,
      13.28571429,
      13.46153846,
      15.4,
      16.58823529,
      16.94736842,
      18.11764706,
    ]
  );
});
