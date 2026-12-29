import assert from "node:assert/strict";
import { test } from "node:test";

import {
  barIndexOf,
  circleThirdPoint,
  constrainedPoint,
  nudgedPoints,
  shiftConstraintOf,
  shiftTimestampByBars,
  snapToAngle,
  squareCorner,
  straightMove,
  timestampAtBarIndex,
} from "./constraints";

const MINUTE = 60_000;

/** Rounds away floating point noise of the trigonometry. */
function rounded({ x, y }: { x: number; y: number }) {
  return { x: Math.round(x * 1e6) / 1e6, y: Math.round(y * 1e6) / 1e6 };
}

test("Shift draws trend lines at an angle, rectangles square and ellipses round", () => {
  assert.equal(shiftConstraintOf("trendLine"), "angle");
  assert.equal(shiftConstraintOf("ray"), "angle");
  assert.equal(shiftConstraintOf("parallelChannel"), "angle");
  assert.equal(shiftConstraintOf("rectangle"), "square");
  assert.equal(shiftConstraintOf("ellipse"), "circle");
  assert.equal(shiftConstraintOf("horizontalLine"), null);
  assert.equal(shiftConstraintOf("brush"), null);
});

test("a point snaps to the nearest 45 degree direction, keeping its projection", () => {
  const anchor = { x: 100, y: 100 };
  // Nearly flat: horizontal, same x.
  assert.deepEqual(rounded(snapToAngle(anchor, { x: 200, y: 110 })), {
    x: 200,
    y: 100,
  });
  // Nearly steep: vertical, same y.
  assert.deepEqual(rounded(snapToAngle(anchor, { x: 105, y: 20 })), {
    x: 100,
    y: 20,
  });
  // Near the diagonal: on the diagonal, at the projection's length.
  assert.deepEqual(rounded(snapToAngle(anchor, { x: 150, y: 40 })), {
    x: 155,
    y: 45,
  });
  // The anchor itself stays.
  assert.deepEqual(snapToAngle(anchor, { x: 100, y: 100 }), { x: 100, y: 100 });
});

test("a square corner takes the longer side and keeps the drag direction", () => {
  const anchor = { x: 100, y: 100 };
  assert.deepEqual(squareCorner(anchor, { x: 140, y: 120 }), {
    x: 140,
    y: 140,
  });
  assert.deepEqual(squareCorner(anchor, { x: 90, y: 40 }), { x: 40, y: 40 });
  assert.deepEqual(squareCorner(anchor, { x: 130, y: 50 }), { x: 150, y: 50 });
});

test("a circle's third point is half the axis away on the side of the pointer", () => {
  const first = { x: 0, y: 100 };
  const second = { x: 100, y: 100 };
  assert.deepEqual(rounded(circleThirdPoint(first, second, { x: 70, y: 60 })), {
    x: 50,
    y: 50,
  });
  assert.deepEqual(
    rounded(circleThirdPoint(first, second, { x: 20, y: 130 })),
    {
      x: 50,
      y: 150,
    }
  );
  // A zero-length axis keeps the pointer.
  assert.deepEqual(circleThirdPoint(first, first, { x: 3, y: 4 }), {
    x: 3,
    y: 4,
  });
});

test("a constraint applies to the points it is defined for only", () => {
  const points = [
    { x: 0, y: 0 },
    { x: 100, y: 10 },
    { x: 30, y: 70 },
  ];
  assert.deepEqual(
    rounded(constrainedPoint("angle", points, 1) ?? { x: -1, y: -1 }),
    {
      x: 100,
      y: 0,
    }
  );
  // The first point snaps around the second.
  assert.deepEqual(
    rounded(constrainedPoint("angle", points, 0) ?? { x: -1, y: -1 }),
    {
      x: 0,
      y: 10,
    }
  );
  assert.equal(constrainedPoint("angle", points, 2), null);
  assert.deepEqual(constrainedPoint("square", points, 1), { x: 100, y: 100 });
  assert.equal(constrainedPoint("circle", points, 1), null);
  const ellipse = [
    { x: 0, y: 100 },
    { x: 100, y: 100 },
    { x: 70, y: 60 },
  ];
  assert.deepEqual(
    rounded(constrainedPoint("circle", ellipse, 2) ?? { x: -1, y: -1 }),
    {
      x: 50,
      y: 50,
    }
  );
  assert.equal(constrainedPoint("angle", points, 5), null);
});

test("Shift+drag keeps a move along its longer axis", () => {
  const snapshot = [
    { x: 10, y: 10 },
    { x: 50, y: 30 },
  ];
  assert.deepEqual(
    straightMove(snapshot, [
      { x: 40, y: 15 },
      { x: 80, y: 35 },
    ]),
    [
      { x: 40, y: 10 },
      { x: 80, y: 30 },
    ]
  );
  assert.deepEqual(
    straightMove(snapshot, [
      { x: 12, y: 60 },
      { x: 52, y: 80 },
    ]),
    [
      { x: 10, y: 60 },
      { x: 50, y: 80 },
    ]
  );
});

test("bar positions follow the bars, with gaps, and extend past both ends", () => {
  // Bars at minutes 0, 1, 2 and 5 (a gap of three minutes).
  const bars = [0, MINUTE, 2 * MINUTE, 5 * MINUTE];
  assert.equal(barIndexOf(2 * MINUTE, bars, MINUTE), 2);
  assert.equal(barIndexOf(3.5 * MINUTE, bars, MINUTE), 2.5);
  assert.equal(barIndexOf(-2 * MINUTE, bars, MINUTE), -2);
  assert.equal(barIndexOf(7 * MINUTE, bars, MINUTE), 5);
  assert.equal(timestampAtBarIndex(2.5, bars, MINUTE), 3.5 * MINUTE);
  assert.equal(timestampAtBarIndex(5, bars, MINUTE), 7 * MINUTE);
  assert.equal(timestampAtBarIndex(-1, bars, MINUTE), -MINUTE);
  // One bar to the right of minute 2 is minute 5, across the gap.
  assert.equal(shiftTimestampByBars(2 * MINUTE, 1, bars, MINUTE), 5 * MINUTE);
  // Without bars, time is counted in whole intervals.
  assert.equal(shiftTimestampByBars(3 * MINUTE, -2, [], MINUTE), MINUTE);
});

test("arrow keys move points one bar or one tick", () => {
  const step = { barTimes: [0, MINUTE, 2 * MINUTE], barMs: MINUTE, tick: 0.25 };
  const points = [
    { timestamp: 0, value: 10 },
    { timestamp: MINUTE, value: 11 },
  ];
  assert.deepEqual(nudgedPoints(points, "right", step), [
    { timestamp: MINUTE, value: 10 },
    { timestamp: 2 * MINUTE, value: 11 },
  ]);
  assert.deepEqual(nudgedPoints(points, "left", step), [
    { timestamp: -MINUTE, value: 10 },
    { timestamp: 0, value: 11 },
  ]);
  assert.deepEqual(nudgedPoints(points, "up", step), [
    { timestamp: 0, value: 10.25 },
    { timestamp: MINUTE, value: 11.25 },
  ]);
  assert.deepEqual(nudgedPoints(points, "down", step), [
    { timestamp: 0, value: 9.75 },
    { timestamp: MINUTE, value: 10.75 },
  ]);
});
