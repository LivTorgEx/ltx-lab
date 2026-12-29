import assert from "node:assert/strict";
import { test } from "node:test";

import type { FormatDateType } from "klinecharts";

import { DEFAULT_TIME_SCALE } from "../display/scaleSettings";
import type { ChartSettingsTimeScale } from "../types/client/chart";
import { chartDateFormatter, type ChartLabelFormat } from "./dateFormats";

/** Wednesday 2026-12-23 14:05:09 UTC. */
const AFTERNOON = Date.UTC(2026, 11, 23, 14, 5, 9);
/** Thursday 2026-12-24 00:30 UTC. */
const AFTER_MIDNIGHT = Date.UTC(2026, 11, 24, 0, 30);

/** klinecharts' own date format for a chart in `zone` (`StoreImp.setTimezone`). */
function libraryFormat(zone: string): Intl.DateTimeFormat {
  return new Intl.DateTimeFormat("en", {
    hour12: false,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    timeZone: zone,
  });
}

function label(
  settings: Partial<ChartSettingsTimeScale>,
  timestamp: number,
  template: string,
  type: FormatDateType,
  zone = "UTC"
): string {
  const format: ChartLabelFormat = { ...DEFAULT_TIME_SCALE, ...settings };
  return chartDateFormatter(format)({
    dateTimeFormat: libraryFormat(zone),
    timestamp,
    template,
    type,
  });
}

test("the crosshair label shows the weekday, the default date format and the 24-hour time", () => {
  assert.equal(
    label({}, AFTERNOON, "YYYY-MM-DD HH:mm", "crosshair"),
    "Wed 23 Dec '26  14:05"
  );
});

test("12 hours shows PM and AM; 24 hours shows neither", () => {
  const twelve = label(
    { hours: "12" },
    AFTERNOON,
    "YYYY-MM-DD HH:mm",
    "crosshair"
  );
  assert.equal(twelve, "Wed 23 Dec '26  2:05 PM");
  assert.match(twelve, /PM/);

  const twentyFour = label(
    { hours: "24" },
    AFTERNOON,
    "YYYY-MM-DD HH:mm",
    "crosshair"
  );
  assert.doesNotMatch(twentyFour, /AM|PM/);

  assert.equal(
    label({ hours: "12" }, AFTER_MIDNIGHT, "HH:mm", "xAxis"),
    "12:30 AM"
  );
  assert.equal(
    label({ hours: "24" }, AFTER_MIDNIGHT, "HH:mm", "xAxis"),
    "00:30"
  );
});

test("Day of week on labels adds the weekday; off leaves only the date", () => {
  assert.equal(
    label({ dayOfWeek: true }, AFTERNOON, "YYYY-MM-DD", "crosshair"),
    "Wed 23 Dec '26"
  );
  assert.equal(
    label({ dayOfWeek: false }, AFTERNOON, "YYYY-MM-DD", "crosshair"),
    "23 Dec '26"
  );
  assert.equal(
    label({ dayOfWeek: true }, AFTERNOON, "YYYY-MM-DD", "tooltip"),
    "Wed 23 Dec '26"
  );
});

test("the date format setting writes the date of the label", () => {
  const dated = (dateFormat: ChartSettingsTimeScale["dateFormat"]) =>
    label(
      { dateFormat, dayOfWeek: false },
      AFTERNOON,
      "YYYY-MM-DD",
      "crosshair"
    );
  assert.equal(dated("MMM dd, yyyy"), "Dec 23, 2026");
  assert.equal(dated("yyyy-MM-dd"), "2026-12-23");
  assert.equal(dated("dd/MM/yy"), "23/12/26");
  assert.equal(dated("MM/dd/yyyy"), "12/23/2026");
});

test("time axis ticks show the year, the month, the day number or the time", () => {
  assert.equal(label({}, AFTERNOON, "YYYY", "xAxis"), "2026");
  assert.equal(label({}, AFTERNOON, "YYYY-MM", "xAxis"), "Dec");
  assert.equal(label({}, AFTERNOON, "MM-DD", "xAxis"), "23");
  assert.equal(label({}, AFTERNOON, "HH:mm", "xAxis"), "14:05");
  assert.equal(label({}, AFTERNOON, "HH:mm:ss", "xAxis"), "14:05:09");
});

test("labels follow the chart's time zone", () => {
  assert.equal(
    label({}, AFTERNOON, "YYYY-MM-DD HH:mm", "crosshair", "Asia/Tokyo"),
    "Wed 23 Dec '26  23:05"
  );
  assert.equal(
    label(
      {},
      AFTERNOON + 2 * 3_600_000,
      "YYYY-MM-DD HH:mm",
      "crosshair",
      "Asia/Tokyo"
    ),
    "Thu 24 Dec '26  01:05"
  );
});
