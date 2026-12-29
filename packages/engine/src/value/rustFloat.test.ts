import test from "node:test";
import assert from "node:assert/strict";

import { formatF64, powi, roundHalfAwayFromZero } from "./rustFloat";

test("formatF64 is Rust f64 Display: shortest digits, never an exponent", () => {
  const cases: ReadonlyArray<readonly [number, string]> = [
    [1e21, "1000000000000000000000"],
    [1e-7, "0.0000001"],
    [1.5e-7, "0.00000015"],
    [0.1, "0.1"],
    [0.30000000000000004, "0.30000000000000004"],
    [1.5, "1.5"],
    [5, "5"],
    [-2.5, "-2.5"],
    [100, "100"],
    [123456789.125, "123456789.125"],
    [1e15, "1000000000000000"],
    [123e18, "123000000000000000000"],
    [0.000001, "0.000001"],
    [-1e-7, "-0.0000001"],
    [5e-324, `0.${"0".repeat(323)}5`],
    [Number.MAX_VALUE, `17976931348623157${"0".repeat(292)}`],
  ];
  for (const [input, expected] of cases) {
    assert.equal(formatF64(input), expected, String(input));
  }
});

test("formatF64 special values", () => {
  assert.equal(formatF64(0), "0");
  assert.equal(formatF64(-0), "-0");
  assert.equal(formatF64(Number.NaN), "NaN");
  assert.equal(formatF64(Infinity), "inf");
  assert.equal(formatF64(-Infinity), "-inf");
});

test("roundHalfAwayFromZero is Rust f64::round", () => {
  assert.equal(roundHalfAwayFromZero(0.5), 1);
  assert.equal(roundHalfAwayFromZero(-0.5), -1);
  assert.equal(roundHalfAwayFromZero(2.5), 3);
  assert.equal(roundHalfAwayFromZero(-2.5), -3);
  assert.equal(roundHalfAwayFromZero(1.4), 1);
  assert.equal(roundHalfAwayFromZero(0.49999999999999994), 0);
  assert.ok(Object.is(roundHalfAwayFromZero(-0.4), -0));
  assert.equal(roundHalfAwayFromZero(2 ** 60), 2 ** 60);
  assert.ok(Number.isNaN(roundHalfAwayFromZero(Number.NaN)));
  // JavaScript Math.round differs on negative halves.
  assert.equal(Math.round(-2.5), -2);
});

test("powi is square-and-multiply", () => {
  assert.equal(powi(10, 0), 1);
  assert.equal(powi(2, 10), 1024);
  assert.equal(powi(2, -2), 0.25);
  assert.equal(powi(-3, 3), -27);
  for (let exponent = 0; exponent <= 28; exponent += 1) {
    assert.equal(powi(10, exponent), Number(`1e${exponent}`), `10^${exponent}`);
  }
  assert.throws(() => powi(10, 1.5), RangeError);
});
