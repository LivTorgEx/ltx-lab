import assert from "node:assert/strict";
import { test } from "node:test";

import {
  COUNTDOWN_MONTH_REASON,
  COUNTDOWN_PRICE_BASED_REASON,
  countdownShown,
  countdownText,
  countdownUnavailableReason,
} from "./countdown";

const OPEN = Date.UTC(2026, 11, 23, 14, 0, 0);
const SECOND = 1_000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

test("1m counts the seconds left as mm:ss", () => {
  assert.equal(countdownText(OPEN, 60, OPEN, false), "01:00");
  assert.equal(countdownText(OPEN, 60, OPEN + 13 * SECOND, false), "00:47");
  // A part of a second left still shows that second.
  assert.equal(countdownText(OPEN, 60, OPEN + 59_400, false), "00:01");
  assert.equal(countdownText(OPEN, 60, OPEN + MINUTE, false), "");
});

test("1h counts under an hour as mm:ss and a whole hour as hh:mm:ss", () => {
  assert.equal(countdownText(OPEN, 3_600, OPEN, false), "01:00:00");
  assert.equal(countdownText(OPEN, 3_600, OPEN + SECOND, false), "59:59");
  assert.equal(
    countdownText(OPEN, 3_600, OPEN + 25 * MINUTE + 5 * SECOND, false),
    "34:55"
  );
  assert.equal(
    countdownText(OPEN, 4 * 3_600, OPEN + 30 * MINUTE, false),
    "03:30:00"
  );
});

test("1D counts hours and minutes, a week days and hours", () => {
  assert.equal(countdownText(OPEN, 86_400, OPEN + 2 * HOUR, false), "22:00:00");
  assert.equal(countdownText(OPEN, 86_400, OPEN, false), "1d 00h");
  assert.equal(
    countdownText(OPEN, 7 * 86_400, OPEN + DAY + 5 * HOUR, false),
    "5d 19h"
  );
});

test("the countdown is hidden on 1M and, without a live feed, once the bar has closed", () => {
  assert.equal(countdownShown(60), true);
  assert.equal(countdownShown(7 * 86_400), true);
  assert.equal(countdownShown(30 * 86_400), false);
  assert.equal(countdownShown(0), false);
  assert.equal(countdownText(OPEN, 30 * 86_400, OPEN + HOUR, false), "");
  assert.equal(countdownText(OPEN, 60, OPEN + 5 * MINUTE, false), "");
});

test("a live chart counts down the bar now forming once the last bar has closed", () => {
  // Inside the last bar the live feed changes nothing.
  assert.equal(countdownText(OPEN, 60, OPEN + 13 * SECOND, true), "00:47");
  // A quiet 1m market: no trade since the last bar, so no newer bar; the minute now forming
  // counts down on the last bar's grid (00096).
  assert.equal(countdownText(OPEN, 60, OPEN + MINUTE, true), "01:00");
  assert.equal(countdownText(OPEN, 60, OPEN + MINUTE + SECOND, true), "00:59");
  assert.equal(
    countdownText(OPEN, 60, OPEN + 2 * MINUTE + 11 * SECOND, true),
    "00:49"
  );
  assert.equal(
    countdownText(OPEN, 3_600, OPEN + 3 * HOUR + 25 * MINUTE, true),
    "35:00"
  );
  // The grid is the last bar's: a week that opened on Monday 2026-12-21 is followed by the
  // week from Monday 2026-12-28 (weeks counted from the epoch would open on a Thursday).
  const mondayWeek = Date.UTC(2026, 11, 21);
  assert.equal(
    countdownText(
      mondayWeek,
      7 * 86_400,
      mondayWeek + 8 * DAY + 5 * HOUR,
      true
    ),
    "5d 19h"
  );
  // Months have no countdown, live or not.
  assert.equal(countdownText(OPEN, 30 * 86_400, OPEN + HOUR, true), "");
});

test("the Countdown row says why it cannot be shown", () => {
  assert.equal(countdownUnavailableReason(60, true), null);
  assert.equal(countdownUnavailableReason(86_400, true), null);
  assert.equal(
    countdownUnavailableReason(30 * 86_400, true),
    COUNTDOWN_MONTH_REASON
  );
  assert.equal(
    countdownUnavailableReason(60, false),
    COUNTDOWN_PRICE_BASED_REASON
  );
});
