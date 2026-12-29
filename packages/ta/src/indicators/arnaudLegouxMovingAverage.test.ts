import test from "node:test";
import assert from "node:assert/strict";

import { ArnaudLegouxMovingAverage } from "./arnaudLegouxMovingAverage";

const round = (values: readonly (number | undefined)[]) =>
  values.map((value) =>
    value === undefined ? undefined : Number(value.toFixed(8))
  );
const closes = [10, 11, 13, 12, 15, 14, 16, 18, 17, 19];

test("ALMA(4, 0.85, 6) weighs the window with a Gaussian peaked near the newest bar", () => {
  const alma = new ArnaudLegouxMovingAverage(4, 0.85, 6);
  assert.deepEqual(round(closes.map((close) => alma.next(close))), [
    undefined,
    undefined,
    undefined,
    12.40825083,
    13.55834126,
    14.36613637,
    15.05251007,
    16.92532215,
    17.40782857,
    18.05293233,
  ]);
});
