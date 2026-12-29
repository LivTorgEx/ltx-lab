import assert from "node:assert/strict";
import { test } from "node:test";

import {
  DEFAULT_SCALE,
  DEFAULT_TIME_SCALE,
  decodeScale,
  decodeTimeScale,
} from "./scaleSettings";

test("a stored price axis keeps its fields and defaults the missing ones", () => {
  const scale = decodeScale({
    invert: true,
    position: "left",
    lockRatio: 0.25,
    labels: { highLow: true, countdown: false },
    lines: { price: false },
  });

  assert.equal(scale.invert, true);
  assert.equal(scale.position, "left");
  assert.equal(scale.lockRatio, 0.25);
  assert.equal(scale.labels.highLow, true);
  assert.equal(scale.labels.countdown, false);
  assert.equal(scale.labels.lastPrice, DEFAULT_SCALE.labels.lastPrice);
  assert.equal(scale.lines.price, false);
  assert.equal(scale.lines.highLow, DEFAULT_SCALE.lines.highLow);
});

test("invalid price-axis values take their defaults", () => {
  assert.deepEqual(
    decodeScale({
      auto: "yes",
      position: "top",
      lockRatio: 0,
      labels: [],
      lines: { bidAsk: 1 },
    }),
    DEFAULT_SCALE
  );
  assert.equal(decodeScale({ lockRatio: -3 }).lockRatio, null);
});

test("the time zone is kept only when the runtime knows it", () => {
  assert.equal(
    decodeTimeScale({ timezone: "Europe/Kyiv" }).timezone,
    "Europe/Kyiv"
  );
  assert.equal(decodeTimeScale({ timezone: "UTC" }).timezone, "UTC");
  assert.equal(decodeTimeScale({ timezone: "" }).timezone, "");
  assert.equal(decodeTimeScale({ timezone: "Moon/Base" }).timezone, "");
  assert.equal(decodeTimeScale({ timezone: 3 }).timezone, "");
});

test("time-axis formats accept the listed values only", () => {
  const timeScale = decodeTimeScale({
    dateFormat: "MM/dd/yyyy",
    hours: "12",
    dayOfWeek: false,
    sessionBreaks: true,
  });

  assert.deepEqual(timeScale, {
    timezone: "",
    dateFormat: "MM/dd/yyyy",
    hours: "12",
    dayOfWeek: false,
    sessionBreaks: true,
  });
  assert.deepEqual(
    decodeTimeScale({ dateFormat: "dd.MM.yy", hours: 12 }),
    DEFAULT_TIME_SCALE
  );
});
