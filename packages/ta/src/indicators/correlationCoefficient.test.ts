import test from "node:test";
import assert from "node:assert/strict";

import { CorrelationCoefficient } from "./correlationCoefficient";
import { BARS, round, U } from "./technicalsFixture.test";

test("the Pearson correlation of the close with another series", () => {
  const indicator = new CorrelationCoefficient(5);
  const values = BARS.map((bar, index) =>
    indicator.next(bar.close, bar.close * (1 + 0.1 * ((index * 7) % 5)))
  );
  assert.deepEqual(round(values), [
    U,
    U,
    U,
    U,
    0.94825675,
    0.70577165,
    0.70284832,
    0.94855366,
    0.85846868,
    0.94184991,
    0.62316476,
    0.62316476,
    0.36465541,
    0.36465541,
    0.57275866,
    0.53771674,
    0.47032426,
    0.28447858,
    -0.30238833,
    0.43369507,
  ]);
});
