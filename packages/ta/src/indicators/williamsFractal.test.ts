import test from "node:test";
import assert from "node:assert/strict";

import { WilliamsFractal } from "./williamsFractal";
import { BARS } from "./technicalsFixture.test";

test("fractals mark the bar two bars back", () => {
  const indicator = new WilliamsFractal(2);
  const rows = BARS.map((bar) => indicator.next(bar));
  assert.deepEqual(
    rows.map((row) => row.up),
    [
      false,
      false,
      false,
      false,
      false,
      false,
      false,
      false,
      false,
      false,
      false,
      false,
      true,
      false,
      false,
      false,
      false,
      false,
      false,
      false,
    ]
  );
  assert.deepEqual(
    rows.map((row) => row.down),
    [
      false,
      false,
      false,
      false,
      false,
      false,
      false,
      false,
      false,
      false,
      false,
      false,
      false,
      false,
      false,
      true,
      false,
      false,
      false,
      true,
    ]
  );
});

test("an equal high directly before the fractal is skipped", () => {
  const highs = [1, 2, 5, 5, 4, 3];
  const indicator = new WilliamsFractal(2);
  const rows = highs.map((high) => indicator.next({ high, low: high - 1 }));
  assert.deepEqual(
    rows.map((row) => row.up),
    [false, false, false, false, false, true]
  );
});
