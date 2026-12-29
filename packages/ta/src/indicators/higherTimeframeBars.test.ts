import test from "node:test";
import assert from "node:assert/strict";

import { higherTimeframeBars } from "./higherTimeframeBars";

const HOUR = 3_600_000;
const T0 = Date.UTC(2024, 0, 1);

test("hourly bars group into 4-hour bars: first open, extremes, last close, summed volume", () => {
  const bars = [
    { timestamp: T0, open: 10, high: 12, low: 9, close: 11, volume: 1 },
    { timestamp: T0 + HOUR, open: 11, high: 13, low: 10, close: 12, volume: 2 },
    {
      timestamp: T0 + 2 * HOUR,
      open: 12,
      high: 12.5,
      low: 8,
      close: 9,
      volume: 3,
    },
    { timestamp: T0 + 3 * HOUR, open: 9, high: 10, low: 8.5, close: 10 },
    {
      timestamp: T0 + 4 * HOUR,
      open: 10,
      high: 11,
      low: 9.5,
      close: 10.5,
      volume: 5,
    },
    {
      timestamp: T0 + 5 * HOUR,
      open: 10.5,
      high: 14,
      low: 10,
      close: 13,
      volume: 1,
    },
  ];
  assert.deepEqual(
    higherTimeframeBars(bars, { kind: "minutes", minutes: 240 }),
    [
      { timestamp: T0, open: 10, high: 13, low: 8, close: 10, volume: 6 },
      {
        timestamp: T0 + 4 * HOUR,
        open: 10,
        high: 14,
        low: 9.5,
        close: 13,
        volume: 6,
      },
    ]
  );
});

test("a calendar week starts on Monday (UTC)", () => {
  const saturday = Date.UTC(2024, 0, 6);
  const day = 24 * HOUR;
  const bars = [
    { timestamp: saturday, open: 5, high: 6, low: 4, close: 5.5, volume: 1 },
    {
      timestamp: saturday + day,
      open: 5.5,
      high: 7,
      low: 5,
      close: 6,
      volume: 1,
    },
    {
      timestamp: saturday + 2 * day,
      open: 6,
      high: 6.5,
      low: 3,
      close: 4,
      volume: 2,
    },
  ];
  assert.deepEqual(
    higherTimeframeBars(bars, { kind: "calendar", period: "week" }),
    [
      { timestamp: T0, open: 5, high: 7, low: 4, close: 6, volume: 2 },
      {
        timestamp: Date.UTC(2024, 0, 8),
        open: 6,
        high: 6.5,
        low: 3,
        close: 4,
        volume: 2,
      },
    ]
  );
});
