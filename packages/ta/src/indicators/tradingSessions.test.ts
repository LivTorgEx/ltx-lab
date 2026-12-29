import test from "node:test";
import assert from "node:assert/strict";

import {
  TRADING_SESSIONS,
  minutesInTimeZone,
  tradingSessionBoxes,
} from "./tradingSessions";

const HOUR = 3_600_000;

function hourlyBars(start: number, count: number) {
  return Array.from({ length: count }, (_, index) => {
    const close = 100 + index;
    return {
      timestamp: start + index * HOUR,
      open: close - 0.5,
      high: close + 1,
      low: close - 1,
      close,
    };
  });
}

test("local session times follow each time zone and its daylight saving", () => {
  const winter = Date.UTC(2024, 0, 2, 14, 30);
  assert.equal(minutesInTimeZone(winter, "America/New_York"), 9 * 60 + 30);
  assert.equal(minutesInTimeZone(winter, "Europe/London"), 14 * 60 + 30);
  assert.equal(minutesInTimeZone(winter, "Asia/Tokyo"), 23 * 60 + 30);
  const summer = Date.UTC(2024, 6, 2, 13, 30);
  assert.equal(minutesInTimeZone(summer, "America/New_York"), 9 * 60 + 30);
  assert.equal(minutesInTimeZone(summer, "Europe/London"), 14 * 60 + 30);
});

test("the default sessions box their hourly bars of a January day", () => {
  const boxes = tradingSessionBoxes(
    hourlyBars(Date.UTC(2024, 0, 2), 24),
    TRADING_SESSIONS
  );
  assert.deepEqual(
    boxes.map((box) => [box.session, box.left, box.right]),
    [
      // Tokyo 09:00–15:00 JST = 00:00–06:00 UTC.
      [0, 0, 5],
      // London 08:30–16:30 GMT: bars opening 09:00 to 16:00.
      [1, 9, 16],
      // New York 09:30–16:00 EST = 14:30–21:00 UTC.
      [2, 15, 20],
    ]
  );
  assert.deepEqual(boxes[1], {
    session: 1,
    left: 9,
    right: 16,
    high: 117,
    low: 108,
    open: 108.5,
    close: 116,
    average: 112.5,
  });
});

test("summer time moves the London and New York sessions an hour earlier", () => {
  const boxes = tradingSessionBoxes(
    hourlyBars(Date.UTC(2024, 6, 2), 24),
    TRADING_SESSIONS
  );
  assert.deepEqual(
    boxes.map((box) => [box.session, box.left, box.right]),
    [
      [0, 0, 5],
      [1, 8, 15],
      [2, 14, 19],
    ]
  );
});

test("a session across midnight restarts on the new chart day", () => {
  const boxes = tradingSessionBoxes(hourlyBars(Date.UTC(2024, 0, 2, 20), 8), [
    { name: "Night", start: 22 * 60, end: 2 * 60, timeZone: "UTC" },
  ]);
  // 22:00 and 23:00, then 00:00 and 01:00 of the next day.
  assert.deepEqual(
    boxes.map((box) => [box.left, box.right]),
    [
      [2, 3],
      [4, 5],
    ]
  );
});
