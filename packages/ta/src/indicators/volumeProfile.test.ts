import test from "node:test";
import assert from "node:assert/strict";

import {
  VolumeProfile,
  volumeProfileFromBars,
  volumeProfileGrid,
} from "./volumeProfile";
import type { VolumeProfileBar, VolumeProfileGrid } from "./volumeProfile";

function near(actual: number, expected: number, tolerance = 1e-9): void {
  assert.ok(
    Math.abs(actual - expected) <= tolerance * Math.max(1, Math.abs(expected)),
    `expected ${expected}, got ${actual}`
  );
}

function grid(
  bottom: number,
  top: number,
  rows: number,
  tickSize?: number
): VolumeProfileGrid {
  const result = volumeProfileGrid(
    bottom,
    top,
    { kind: "numberOfRows", rows },
    tickSize
  );
  assert.ok(result !== undefined);
  return result;
}

/** A zero-range bar at `price`: its whole volume lands in one row. */
function print(price: number, volume: number): VolumeProfileBar {
  return { open: price, high: price, low: price, close: price, volume };
}

/** A profile over 0..rows with one-price rows and the given row totals. */
function profileWithTotals(totals: number[]): VolumeProfile {
  const profile = new VolumeProfile(
    grid(0, totals.length, totals.length),
    "closeAtOrAboveOpen"
  );
  totals.forEach((volume, index) => profile.next(print(index + 0.5, volume)));
  return profile;
}

test("number of rows with a tick size: whole ticks per row, rounded to the closer row count", () => {
  // 10 → 11 at tick 0.01 spans 100 ticks.
  const exact = grid(10, 11, 25, 0.01);
  assert.equal(exact.rowCount, 25);
  near(exact.rowHeight, 0.04);

  // 100 / 30 = 3.33 ticks: 3 ticks give 34 rows, 4 ticks give 25 rows; 34 is
  // closer to 30, so rows are 3 ticks and the top row keeps the last tick.
  const rounded = grid(10, 11, 30, 0.01);
  assert.equal(rounded.rowCount, 34);
  near(rounded.rowHeight, 0.03);
  const rows = new VolumeProfile(rounded, "closeAtOrAboveOpen").rows();
  near(rows[0]?.low ?? Number.NaN, 10);
  near(rows[0]?.high ?? Number.NaN, 10.03);
  near(rows[33]?.low ?? Number.NaN, 10.99);
  assert.equal(rows[33]?.high, 11);

  // 100 / 28 = 3.57 ticks: 3 ticks give 34 rows (6 off), 4 ticks 25 (3 off).
  near(grid(10, 11, 28, 0.01).rowHeight, 0.04);
});

test("ticks per row needs the tick size; number of rows without it divides the range evenly", () => {
  const ticks = volumeProfileGrid(
    200,
    300,
    { kind: "ticksPerRow", ticks: 25 },
    0.01
  );
  assert.equal(ticks?.rowCount, 400);
  near(ticks?.rowHeight ?? Number.NaN, 0.25);

  assert.equal(
    volumeProfileGrid(200, 300, { kind: "ticksPerRow", ticks: 25 }, undefined),
    undefined
  );

  const even = grid(100, 108, 4);
  assert.equal(even.rowCount, 4);
  assert.equal(even.rowHeight, 2);
  assert.deepEqual(
    new VolumeProfile(even, "closeAtOrAboveOpen")
      .rows()
      .map((row) => [row.low, row.high]),
    [
      [100, 102],
      [102, 104],
      [104, 106],
      [106, 108],
    ]
  );

  assert.equal(
    volumeProfileGrid(108, 100, { kind: "numberOfRows", rows: 4 }, undefined),
    undefined
  );
  assert.equal(
    volumeProfileGrid(100, 108, { kind: "numberOfRows", rows: 0 }, undefined),
    undefined
  );
});

test("a bar's volume is spread over the rows its range covers, by overlap", () => {
  const profile = new VolumeProfile(grid(100, 108, 4), "closeAtOrAboveOpen");
  // 101 → 105 covers 1 of row 0, 2 of row 1 and 1 of row 2 (of 4).
  profile.next({ open: 101, high: 105, low: 101, close: 104, volume: 8 });
  // A bar without range: its row only; a border price belongs to the upper row.
  profile.next({ open: 103, high: 103, low: 103, close: 102.5, volume: 5 });
  profile.next(print(104, 3));
  profile.next(print(108, 1));

  assert.deepEqual(
    profile.rows().map((row) => [row.up, row.down]),
    [
      [2, 0],
      [4, 5],
      [2 + 3, 0],
      [1, 0],
    ]
  );
  assert.equal(profile.totalVolume(), 8 + 5 + 3 + 1);
});

test("a price on a row border of a tick grid lands in the upper row", () => {
  // Rows of 3 ticks (0.03) from 10; 10.03 and 10.99 start rows 1 and 33.
  const profile = new VolumeProfile(grid(10, 11, 30, 0.01), "closeAboveOpen");
  profile.next(print(10.03, 2));
  profile.next(print(10.99, 5));
  profile.next(print(10.02, 1));
  const rows = profile.rows();
  assert.equal(rows[0]?.down, 1);
  assert.equal(rows[1]?.down, 2);
  assert.equal(rows[32]?.down, 0);
  assert.equal(rows[33]?.down, 5);
});

test("the part of a bar outside the rows is not counted", () => {
  const profile = new VolumeProfile(grid(100, 108, 4), "closeAtOrAboveOpen");
  profile.next({ open: 106, high: 110, low: 106, close: 109, volume: 4 });
  profile.next({ open: 90, high: 95, low: 90, close: 94, volume: 7 });
  assert.deepEqual(
    profile.rows().map((row) => row.up),
    [0, 0, 0, 2]
  );
});

test("up and down volume by close against open, for both documented rules", () => {
  const rising: VolumeProfileBar = {
    open: 1,
    high: 2,
    low: 1,
    close: 2,
    volume: 10,
  };
  const falling: VolumeProfileBar = {
    open: 2,
    high: 2,
    low: 1,
    close: 1,
    volume: 20,
  };
  const flat: VolumeProfileBar = {
    open: 1.5,
    high: 2,
    low: 1,
    close: 1.5,
    volume: 40,
  };

  const atOrAbove = new VolumeProfile(grid(1, 2, 1), "closeAtOrAboveOpen");
  const above = new VolumeProfile(grid(1, 2, 1), "closeAboveOpen");
  for (const bar of [rising, falling, flat]) {
    atOrAbove.next(bar);
    above.next(bar);
  }

  // close ≥ open is up: the flat bar is up.
  assert.deepEqual(
    atOrAbove.rows().map((row) => [row.up, row.down]),
    [[50, 20]]
  );
  // close > open is up: the flat bar is down.
  assert.deepEqual(
    above.rows().map((row) => [row.up, row.down]),
    [[10, 60]]
  );
});

test("split volumes keep their sides, as given", () => {
  const profile = new VolumeProfile(grid(0, 4, 2), "closeAtOrAboveOpen");
  // Buys 6 and sells 3 traded over 1 → 4: a third in row 0, two thirds in row 1.
  profile.addVolume(1, 4, 6, 3);
  const rows = profile.rows();
  near(rows[0]?.up ?? Number.NaN, 2);
  near(rows[0]?.down ?? Number.NaN, 1);
  near(rows[1]?.up ?? Number.NaN, 4);
  near(rows[1]?.down ?? Number.NaN, 2);
});

test("the point of control is the row with the highest total; the upper one of equal rows", () => {
  assert.equal(profileWithTotals([1, 4, 9, 4, 1]).pointOfControl(), 2);
  assert.equal(profileWithTotals([10, 3, 10]).pointOfControl(), 2);
  assert.equal(profileWithTotals([0, 0, 0]).pointOfControl(), undefined);
  assert.equal(profileWithTotals([0, 0, 0]).valueArea(70), undefined);
});

test("the 70 % value area grows from the POC to the larger neighbour and stops at the first row that does not fit", () => {
  // Total 67, target 46.9. POC row 5 (20); row 4 (12) beats row 6 (8): 32;
  // row 3 (9) beats row 6: 41; row 6 (8) beats row 2 (5) and gives 49 > 46.9,
  // so the area is complete, although row 2 alone would still fit.
  const profile = profileWithTotals([1, 2, 5, 9, 12, 20, 8, 6, 3, 1]);
  assert.deepEqual(profile.valueArea(70), {
    poc: 5,
    low: 3,
    high: 5,
    volume: 41,
  });
});

test("value area ties: the row closer to the POC, then the row above", () => {
  // Equal neighbours at equal distance: the row above. Target 15 of 20 is
  // reached exactly, so the row is included ("does not exceed").
  assert.deepEqual(profileWithTotals([0, 0, 5, 10, 5, 0, 0]).valueArea(75), {
    poc: 3,
    low: 3,
    high: 4,
    volume: 15,
  });

  // Target 15 of 20. Row 4 (4) first: 14. Then row 5 (1, two rows away) and
  // row 2 (1, one row away) tie on volume: the closer row 2 gives 15. Rows 5
  // and 1 then tie on volume and distance: row 5 is chosen and exceeds.
  assert.deepEqual(profileWithTotals([0, 1, 1, 10, 4, 1, 3]).valueArea(75), {
    poc: 3,
    low: 2,
    high: 4,
    volume: 15,
  });
});

test("a POC above the target is the whole value area; 100 % takes every row", () => {
  const profile = profileWithTotals([1, 2, 30, 2, 1]);
  assert.deepEqual(profile.valueArea(70), {
    poc: 2,
    low: 2,
    high: 2,
    volume: 30,
  });
  assert.deepEqual(profile.valueArea(100), {
    poc: 2,
    low: 0,
    high: 4,
    volume: 36,
  });
});

test("a profile of bars spans their lowest low to their highest high", () => {
  const bars: VolumeProfileBar[] = [
    { open: 10, high: 12, low: 10, close: 12, volume: 6 },
    { open: 12, high: 13, low: 11, close: 11, volume: 4 },
    { open: 11, high: 14, low: 11, close: 13, volume: 3 },
  ];
  const profile = volumeProfileFromBars(bars, {
    layout: { kind: "numberOfRows", rows: 4 },
    tickSize: 0.5,
    upBarRule: "closeAtOrAboveOpen",
  });
  assert.ok(profile !== undefined);
  assert.equal(profile.grid.bottom, 10);
  assert.equal(profile.grid.top, 14);
  // 8 ticks of 0.5 over 4 rows: 2 ticks (1.0) per row.
  assert.equal(profile.grid.rowCount, 4);
  assert.equal(profile.grid.rowHeight, 1);
  // Row 10-11: half of bar 1 (3 up). Row 11-12: half of bar 1 (3 up), half of
  // bar 2 (2 down), a third of bar 3 (1 up). Row 12-13: half of bar 2
  // (2 down), a third of bar 3 (1 up). Row 13-14: a third of bar 3 (1 up).
  assert.deepEqual(
    profile.rows().map((row) => [row.up, row.down]),
    [
      [3, 0],
      [4, 2],
      [1, 2],
      [1, 0],
    ]
  );
  assert.equal(profile.pointOfControl(), 1);
  assert.equal(
    volumeProfileFromBars([], {
      layout: { kind: "numberOfRows", rows: 24 },
      upBarRule: "closeAtOrAboveOpen",
    }),
    undefined
  );
});
