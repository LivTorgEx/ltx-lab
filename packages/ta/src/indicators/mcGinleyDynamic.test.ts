import test from "node:test";
import assert from "node:assert/strict";

import { McGinleyDynamic } from "./mcGinleyDynamic";

const round = (values: readonly (number | undefined)[]) =>
  values.map((value) =>
    value === undefined ? undefined : Number(value.toFixed(8))
  );
const closes = [10, 11, 13, 12, 15, 14, 16, 18, 17, 19];

test("McGinley dynamic follows md + (x − md) / (n · (x / md)^4)", () => {
  const md = new McGinleyDynamic(3);
  assert.deepEqual(
    round(closes.map((close) => md.next(close))),
    [
      10, 10.22767115, 10.58171504, 10.86756722, 11.24709961, 11.62932477,
      12.03592287, 12.43334272, 12.86888779, 13.29898603,
    ]
  );
});
