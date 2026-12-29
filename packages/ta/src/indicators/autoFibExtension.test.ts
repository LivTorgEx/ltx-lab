import test from "node:test";
import assert from "node:assert/strict";

import { AutoFibExtension, autoFibExtensionPrice } from "./autoFibExtension";
import { WAVE_BARS } from "./technicalsFixture.test";

function extension(depth: number) {
  const indicator = new AutoFibExtension(depth);
  for (const bar of WAVE_BARS) {
    indicator.next(bar);
  }
  return indicator.result();
}

test("a last leg beyond 100 % of the one before falls back to older swings", () => {
  // Depth 10: low 33 retraces the 28 high, but high 40 extends past it; the
  // low–high–low swings 21, 28, 33 qualify instead.
  const result = extension(10);
  assert.deepEqual(result, {
    firstLeg: {
      start: { index: 21, price: 95.25 },
      end: { index: 28, price: 119.25 },
    },
    secondLeg: {
      start: { index: 28, price: 119.25 },
      end: { index: 33, price: 98.75 },
    },
    base: 98.75,
    height: 24,
  });
  if (result === undefined) {
    return;
  }
  assert.equal(
    Number(autoFibExtensionPrice(result, 1.618, false).toFixed(8)),
    137.582
  );
  assert.equal(
    Number(autoFibExtensionPrice(result, 1.618, true).toFixed(8)),
    59.918
  );
});

test("a shorter depth uses the newest high–low–high swings", () => {
  assert.deepEqual(extension(4), {
    firstLeg: {
      start: { index: 33, price: 98.75 },
      end: { index: 40, price: 122.75 },
    },
    secondLeg: {
      start: { index: 40, price: 122.75 },
      end: { index: 45, price: 102.25 },
    },
    base: 102.25,
    height: 24,
  });
});

test("without both a high and a low there is no extension", () => {
  const indicator = new AutoFibExtension(10);
  for (const bar of WAVE_BARS.slice(0, 8)) {
    indicator.next(bar);
  }
  assert.equal(indicator.result(), undefined);
});
