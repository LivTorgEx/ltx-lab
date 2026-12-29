import test from "node:test";
import assert from "node:assert/strict";

import { MoonPhases, julianDayToTime } from "./moonPhases";

const DAY = 86_400_000;

test("a Julian day converts to its UTC time", () => {
  assert.equal(julianDayToTime(2451545.0), Date.UTC(2000, 0, 1, 12));
  assert.equal(julianDayToTime(2460321.0), Date.UTC(2024, 0, 11, 12));
});

test("daily bars of January and February 2024 mark the new and full moons", () => {
  const moon = new MoonPhases();
  const rows = Array.from({ length: 62 }, (_, index) =>
    moon.next(Date.UTC(2024, 0, 1) + (index + 1) * DAY)
  );
  const events = rows.flatMap((row, index) =>
    row.event === undefined ? [] : [[index, row.event]]
  );
  // New moon 11 Jan 11:58, full moon 25 Jan 17:54, new moon 9 Feb 23:00,
  // full moon 24 Feb 12:31 (UTC, as the formula estimates them).
  assert.deepEqual(events, [
    [10, 1],
    [24, -1],
    [39, 1],
    [54, -1],
  ]);
  const phases = rows.map((row) => row.phase);
  assert.deepEqual(
    phases.slice(0, 10),
    Array.from({ length: 10 }, () => -1)
  );
  assert.deepEqual(
    phases.slice(10, 24),
    Array.from({ length: 14 }, () => 1)
  );
  assert.deepEqual(
    phases.slice(24, 39),
    Array.from({ length: 15 }, () => -1)
  );
});
