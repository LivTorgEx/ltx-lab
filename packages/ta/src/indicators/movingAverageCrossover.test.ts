import test from "node:test";
import assert from "node:assert/strict";

import { MovingAverageCrossover } from "./movingAverageCrossover";

const round = (values: readonly (number | undefined)[]) =>
  values.map((value) =>
    value === undefined ? undefined : Number(value.toFixed(8))
  );

test("the cross mark sits at the short average on the bars where the averages cross", () => {
  const closes2 = [10, 12, 14, 13, 11, 9, 10, 13, 15, 16];
  const crossover = new MovingAverageCrossover(2, 4);
  const output = closes2.map((close) => crossover.next(close));
  assert.deepEqual(round(output.map((row) => row.short)), [
    undefined,
    11,
    13,
    13.5,
    12,
    10,
    9.5,
    11.5,
    14,
    15.5,
  ]);
  assert.deepEqual(round(output.map((row) => row.long)), [
    undefined,
    undefined,
    undefined,
    12.25,
    12.5,
    11.75,
    10.75,
    10.75,
    11.75,
    13.5,
  ]);
  assert.deepEqual(round(output.map((row) => row.cross)), [
    undefined,
    undefined,
    undefined,
    undefined,
    12,
    undefined,
    undefined,
    11.5,
    undefined,
    undefined,
  ]);
});
