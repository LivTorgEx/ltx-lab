import test from "node:test";
import assert from "node:assert/strict";

import { Gaps, type GapsOptions } from "./gaps";

const OPTIONS: GapsOptions = {
  closePartially: false,
  maxGaps: 15,
  minimalDeviation: 30,
  maxTrailLength: undefined,
};

// A gap up between bars 0 and 1 that bar 3 enters and bar 4 crosses.
const BARS = [
  { high: 10, low: 9 },
  { high: 12, low: 11 },
  { high: 12.5, low: 11.5 },
  { high: 11.6, low: 10.5 },
  { high: 10.8, low: 9.5 },
];

function run(options: GapsOptions, bars = BARS) {
  const gaps = new Gaps(options);
  for (const bar of bars) {
    gaps.next(bar);
  }
  return gaps.gaps();
}

test("a gap up is boxed from the previous bar and closes when a bar enters it", () => {
  assert.deepEqual(run(OPTIONS), [
    {
      down: false,
      active: false,
      boxes: [
        {
          left: 0,
          right: 3,
          top: 11,
          bottom: 10,
          extendRight: false,
          deleted: false,
        },
      ],
    },
  ]);
});

test("an open gap extends right and follows every bar", () => {
  const [gap] = run(OPTIONS, BARS.slice(0, 3));
  assert.equal(gap?.active, true);
  assert.deepEqual(gap?.boxes[0], {
    left: 0,
    right: 2,
    top: 11,
    bottom: 10,
    extendRight: true,
    deleted: false,
  });
});

test("closing partially leaves the untouched part and removes a crossed box", () => {
  const [gap] = run({ ...OPTIONS, closePartially: true });
  assert.equal(gap?.active, false);
  assert.deepEqual(gap?.boxes, [
    {
      left: 0,
      right: 3,
      top: 11,
      bottom: 10,
      extendRight: false,
      deleted: false,
    },
    {
      left: 3,
      right: 4,
      top: 10.5,
      bottom: 10,
      extendRight: false,
      deleted: false,
    },
    {
      left: 4,
      right: 4,
      top: 9.5,
      bottom: 10,
      extendRight: false,
      deleted: true,
    },
  ]);
});

test("a gap down closes when a later high rises into it", () => {
  const [gap] = run(OPTIONS, [
    { high: 20, low: 19 },
    { high: 18, low: 17 },
    { high: 17.8, low: 16.5 },
    { high: 18.4, low: 17.5 },
  ]);
  assert.deepEqual(gap, {
    down: true,
    active: false,
    boxes: [
      {
        left: 0,
        right: 3,
        top: 19,
        bottom: 18,
        extendRight: false,
        deleted: false,
      },
    ],
  });
});

test("the trail limit closes a gap and the count limit drops the oldest", () => {
  const limited = run({ ...OPTIONS, maxTrailLength: 2 }, BARS.slice(0, 3));
  assert.equal(limited[0]?.active, false);
  assert.equal(limited[0]?.boxes[0]?.right, 2);
  const steps = [
    { high: 10, low: 9 },
    { high: 12, low: 11 },
    { high: 14, low: 13 },
    { high: 16, low: 15 },
  ];
  const kept = run({ ...OPTIONS, maxGaps: 2 }, steps);
  assert.deepEqual(
    kept.map((gap) => gap.boxes[0]?.left),
    [1, 2]
  );
});

test("a gap smaller than the minimal deviation of the average range is ignored", () => {
  // 14 bars of range 10 make the minimal gap 3; a 1-point gap does not count.
  const wide = Array.from({ length: 14 }, () => ({ high: 110, low: 100 }));
  const gaps = run(OPTIONS, [...wide, { high: 122, low: 111 }]);
  assert.equal(gaps.length, 0);
  const large = run(OPTIONS, [...wide, { high: 125, low: 114 }]);
  assert.equal(large.length, 1);
});
