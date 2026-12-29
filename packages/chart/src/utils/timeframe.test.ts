import assert from "node:assert/strict";
import { test } from "node:test";

import { MONTH_SECONDS } from "../components/intervalMenuOptions";
import { resolveTimeframeSpan, timeframePickerOptions } from "./timeframe";

const label = (seconds: number) => {
  const { unit, span } = resolveTimeframeSpan(seconds);
  return `${span}${unit.shortSuffix}`;
};

test("a monthly chart reads in months, not in seconds", () => {
  const month = resolveTimeframeSpan(MONTH_SECONDS);
  assert.equal(month.unit.periodType, "month");
  assert.equal(month.span, 1);
  assert.equal(label(3 * MONTH_SECONDS), "3M");
  assert.equal(label(12 * MONTH_SECONDS), "12M");
});

test("minute, hour, day and week charts keep their units", () => {
  assert.equal(label(60), "1m");
  assert.equal(label(15 * 60), "15m");
  assert.equal(label(3_600), "1H");
  assert.equal(label(86_400), "1D");
  assert.equal(label(604_800), "1W");
  assert.equal(resolveTimeframeSpan(4 * 3_600).unit.periodType, "hour");
});

test("no timeframe gets a seconds label", () => {
  const options = timeframePickerOptions([60, 3_600, MONTH_SECONDS]);
  assert.deepEqual(
    options.map((option) => [option.label, option.group]),
    [
      ["1m", "Minutes"],
      ["1H", "Hours"],
      ["1M", "Months"],
    ]
  );
  assert.equal(
    options.some((option) => option.label.endsWith("s")),
    false
  );
});
