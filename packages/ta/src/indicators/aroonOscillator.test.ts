import test from "node:test";
import assert from "node:assert/strict";

import { AroonOscillator } from "./aroonOscillator";
import { BARS, round, U } from "./technicalsFixture.test";

test("Aroon oscillator is Aroon up minus Aroon down", () => {
  const indicator = new AroonOscillator(5);
  const values = BARS.map((bar) => indicator.next(bar));
  assert.deepEqual(round(values), [
    U,
    U,
    U,
    U,
    U,
    100,
    100,
    100,
    100,
    100,
    100,
    80,
    -40,
    -60,
    20,
    40,
    60,
    60,
    100,
    100,
  ]);
});
