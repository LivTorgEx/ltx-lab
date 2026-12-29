import test from "node:test";
import assert from "node:assert/strict";

import { Envelope } from "./envelope";

const round = (values: readonly (number | undefined)[]) =>
  values.map((value) =>
    value === undefined ? undefined : Number(value.toFixed(8))
  );
const closes = [10, 11, 13, 12, 15, 14, 16, 18, 17, 19];

test("envelope bands sit 10 % above and below the SMA basis", () => {
  const envelope = new Envelope(3, 10, false);
  const rows = closes.map((close) => envelope.next(close));
  assert.deepEqual(round(rows.map((row) => row.basis)), [
    undefined,
    undefined,
    11.33333333,
    12,
    13.33333333,
    13.66666667,
    15,
    16,
    17,
    18,
  ]);
  assert.deepEqual(
    round(rows.map((row) => row.upper)).slice(2, 4),
    [12.46666667, 13.2]
  );
  assert.deepEqual(round(rows.map((row) => row.lower)).slice(9), [16.2]);
});

test("the exponential envelope uses the EMA basis", () => {
  const envelope = new Envelope(3, 10, true);
  const rows = closes.map((close) => envelope.next(close));
  assert.deepEqual(
    round(rows.map((row) => row.basis)).slice(0, 4),
    [10, 10.5, 11.75, 11.875]
  );
});
