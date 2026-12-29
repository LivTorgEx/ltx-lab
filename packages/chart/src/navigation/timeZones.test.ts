import assert from "node:assert/strict";
import { test } from "node:test";

import { isKnownTimeZone } from "../display/scaleSettings";
import {
  TIME_ZONE_UTC,
  clockZoneLabel,
  formatUtcOffset,
  selectedTimeZone,
  startOfZonedDay,
  timeZoneOffsetMinutes,
  timeZoneOptions,
  zonedDateTime,
  zonedTimeToUtc,
} from "./timeZones";

const WINTER = Date.UTC(2026, 0, 15, 12);
const SUMMER = Date.UTC(2026, 6, 15, 12);
/** New York moves to daylight time at 2026-03-08 07:00 UTC (02:00 local). */
const NEW_YORK_SPRING = Date.UTC(2026, 2, 8, 7);

function labelOf(time: number, zone: string): string | undefined {
  return timeZoneOptions(time).find((option) => option.zone === zone)?.label;
}

test("offsets on fixed dates follow daylight saving, with half-hour and 45-minute zones", () => {
  assert.equal(timeZoneOffsetMinutes("America/New_York", WINTER), -300);
  assert.equal(timeZoneOffsetMinutes("America/New_York", SUMMER), -240);
  assert.equal(timeZoneOffsetMinutes("Europe/Berlin", WINTER), 60);
  assert.equal(timeZoneOffsetMinutes("Europe/Berlin", SUMMER), 120);
  assert.equal(timeZoneOffsetMinutes("Asia/Kolkata", SUMMER), 330);
  assert.equal(timeZoneOffsetMinutes("Asia/Kathmandu", WINTER), 345);
  assert.equal(timeZoneOffsetMinutes(TIME_ZONE_UTC, SUMMER), 0);
});

test("the offset changes at the exact daylight-saving instant", () => {
  assert.equal(
    timeZoneOffsetMinutes("America/New_York", NEW_YORK_SPRING - 1_000),
    -300
  );
  assert.equal(
    timeZoneOffsetMinutes("America/New_York", NEW_YORK_SPRING),
    -240
  );
});

test("menu labels are UTC, then (UTC±h) City with the offset of the date", () => {
  assert.deepEqual(timeZoneOptions(WINTER)[0], {
    zone: TIME_ZONE_UTC,
    label: "UTC",
    offsetMinutes: 0,
  });
  assert.equal(labelOf(WINTER, "America/New_York"), "(UTC-5) New York");
  assert.equal(labelOf(SUMMER, "America/New_York"), "(UTC-4) New York");
  assert.equal(labelOf(WINTER, "Europe/London"), "(UTC) London");
  assert.equal(labelOf(SUMMER, "Europe/London"), "(UTC+1) London");
  assert.equal(labelOf(SUMMER, "Asia/Kolkata"), "(UTC+5:30) Kolkata");
  assert.equal(labelOf(WINTER, "US/Mountain"), "(UTC-7) Denver");
  assert.equal(
    labelOf(WINTER, "Pacific/Chatham"),
    "(UTC+13:45) Chatham Islands"
  );
});

test("cities are sorted by their offset on the date, then by name", () => {
  const winter = timeZoneOptions(WINTER).slice(1);
  winter.slice(1).forEach((option, index) => {
    const previous = winter[index];
    assert.ok(previous !== undefined);
    assert.ok(previous.offsetMinutes <= option.offsetMinutes);
  });
  const fiveWest = winter
    .filter((option) => option.offsetMinutes === -300)
    .map((option) => option.label);
  assert.deepEqual(fiveWest, [
    "(UTC-5) Bogota",
    "(UTC-5) Lima",
    "(UTC-5) New York",
    "(UTC-5) Toronto",
  ]);
});

test("a zone the runtime does not know is left out of the menu", () => {
  // A runtime without Paris in its time zone data.
  const zones = timeZoneOptions(
    WINTER,
    (zone) => zone !== "Europe/Paris" && isKnownTimeZone(zone)
  ).map((option) => option.zone);
  assert.ok(!zones.includes("Europe/Paris"));
  assert.ok(zones.includes("Europe/Berlin"));
});

test("wall-clock times convert to timestamps across a daylight-saving change", () => {
  assert.equal(
    zonedTimeToUtc(
      { year: 2026, month: 3, day: 8, hour: 1, minute: 30 },
      "America/New_York"
    ),
    Date.UTC(2026, 2, 8, 6, 30)
  );
  // 02:30 does not exist that night: the instant after the gap (03:30 daylight time).
  assert.equal(
    zonedTimeToUtc(
      { year: 2026, month: 3, day: 8, hour: 2, minute: 30 },
      "America/New_York"
    ),
    Date.UTC(2026, 2, 8, 7, 30)
  );
  // 01:30 happens twice when New York leaves daylight time: the first one.
  assert.equal(
    zonedTimeToUtc(
      { year: 2026, month: 11, day: 1, hour: 1, minute: 30 },
      "America/New_York"
    ),
    Date.UTC(2026, 10, 1, 5, 30)
  );
  // 02:30 happens twice when Berlin leaves summer time: the first one.
  assert.equal(
    zonedTimeToUtc(
      { year: 2026, month: 10, day: 25, hour: 2, minute: 30 },
      "Europe/Berlin"
    ),
    Date.UTC(2026, 9, 25, 0, 30)
  );
});

test("a day starts at local midnight on both sides of a daylight-saving change", () => {
  assert.equal(
    startOfZonedDay(Date.UTC(2026, 2, 8, 20), "America/New_York"),
    Date.UTC(2026, 2, 8, 5)
  );
  assert.equal(
    startOfZonedDay(Date.UTC(2026, 2, 9, 20), "America/New_York"),
    Date.UTC(2026, 2, 9, 4)
  );
  const local = zonedDateTime(Date.UTC(2026, 2, 9, 4), "America/New_York");
  assert.deepEqual(
    [local.year, local.month, local.day, local.hour, local.weekday],
    [2026, 3, 9, 0, 1]
  );
});

test("offsets are written as TradingView writes them", () => {
  assert.equal(formatUtcOffset(0), "UTC");
  assert.equal(formatUtcOffset(60), "UTC+1");
  assert.equal(formatUtcOffset(-600), "UTC-10");
  assert.equal(formatUtcOffset(330), "UTC+5:30");
  assert.equal(formatUtcOffset(-210), "UTC-3:30");
});

test("the clock names UTC, or the offset of a city zone on the date", () => {
  assert.equal(clockZoneLabel(TIME_ZONE_UTC, WINTER), "UTC");
  assert.equal(clockZoneLabel("Europe/Berlin", WINTER), "(UTC+1)");
  assert.equal(clockZoneLabel("Europe/Berlin", SUMMER), "(UTC+2)");
  assert.equal(clockZoneLabel("Europe/London", WINTER), "(UTC)");
});

test("the checked menu entry matches the zone under any of its names", () => {
  const options = timeZoneOptions(WINTER);
  assert.equal(selectedTimeZone("America/Denver", options), "US/Mountain");
  assert.equal(selectedTimeZone("Europe/Berlin", options), "Europe/Berlin");
  assert.equal(selectedTimeZone("UTC", options), TIME_ZONE_UTC);
  assert.equal(selectedTimeZone("America/Adak", options), null);
});
