import assert from "node:assert/strict";
import { test } from "node:test";

import { irwinHallNormal, mulberry32 } from "./random";

test("mulberry32 gives the reference numbers for seeds 0 and 1", () => {
  const zero = mulberry32(0);
  assert.deepEqual(
    [zero(), zero(), zero(), zero()],
    [
      0.26642920868471265, 0.0003297457005828619, 0.2232720274478197,
      0.1462021479383111,
    ]
  );
  const one = mulberry32(1);
  assert.deepEqual(
    [one(), one(), one(), one()],
    [
      0.6270739405881613, 0.002735721180215478, 0.5274470399599522,
      0.9810509674716741,
    ]
  );
});

test("mulberry32 repeats a seed and stays in [0, 1) across the uint32 range", () => {
  for (const seed of [0, 1, 7, 0x9e3779b9, 4_294_967_295]) {
    const first = mulberry32(seed);
    const second = mulberry32(seed);
    for (let draw = 0; draw < 1000; draw += 1) {
      const value = first();
      assert.equal(second(), value);
      assert.ok(value >= 0 && value < 1, `seed ${seed}: ${value}`);
    }
  }
  assert.notEqual(mulberry32(1)(), mulberry32(2)());
});

test("Irwin–Hall normals lie within ±6 with a mean near 0 and a variance near 1", () => {
  const next = mulberry32(42);
  const draws = 10_000;
  let sum = 0;
  let squares = 0;
  for (let draw = 0; draw < draws; draw += 1) {
    const value = irwinHallNormal(next);
    assert.ok(value >= -6 && value <= 6, `${value}`);
    sum += value;
    squares += value * value;
  }
  const mean = sum / draws;
  const variance = squares / draws - mean * mean;
  assert.ok(Math.abs(mean) < 0.05, `mean ${mean}`);
  assert.ok(Math.abs(variance - 1) < 0.05, `variance ${variance}`);
});
