import test from "node:test";
import assert from "node:assert/strict";

import { MovingAverageRibbon } from "./movingAverageRibbon";

const round = (values: readonly (number | undefined)[]) =>
  values.map((value) =>
    value === undefined ? undefined : Number(value.toFixed(8))
  );
const closes = [10, 11, 13, 12, 15, 14, 16, 18, 17, 19];

test("each ribbon line is its own moving average type", () => {
  const ribbon = new MovingAverageRibbon([
    { type: "SMA", length: 3 },
    { type: "EMA", length: 3 },
    { type: "WMA", length: 3 },
    { type: "SMMA (RMA)", length: 3 },
  ]);
  const rows = closes.map((close) =>
    ribbon.next([close, close, close, close], 1)
  );
  const last = rows[rows.length - 1] ?? [];
  assert.deepEqual(round(last), [18, 17.85742188, 18.16666667, 16.95275111]);
  assert.deepEqual(round(rows[1] ?? []), [
    undefined,
    10.5,
    undefined,
    undefined,
  ]);
});
